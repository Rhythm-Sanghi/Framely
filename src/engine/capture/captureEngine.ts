import {
  appendRecordingChunk,
  assembleSessionChunks,
  clearSessionChunks,
  deleteMediaBlob,
  saveMediaBlob,
  saveProject,
} from '../../db/database';
import {
  acquireRecordingSessionLock,
  isRecordingSessionActive,
  type RecordingSessionLock,
} from '../../db/recordingSessionLocks';
import {
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_CANVAS_STYLE,
  DEFAULT_WEBCAM_CONFIG,
  ensureProjectDefaults,
  type Project,
} from '../../types/project';
import type { TelemetryTrack } from '../../types/telemetry';
import { fixWebmDuration, probeVideoMetadata } from './webmDurationFix';

export interface CaptureConfig {
  captureWebcam: boolean;
  webcamDeviceId?: string;
  captureMic: boolean;
  micDeviceId?: string;
  captureSystemAudio: boolean;
  echoCancellation: boolean;
  noiseSuppression: boolean;
}

export interface MediaDeviceOption {
  deviceId: string;
  label: string;
}

export async function listInputDevices(): Promise<{
  cameras: MediaDeviceOption[];
  microphones: MediaDeviceOption[];
}> {
  if (!navigator.mediaDevices?.enumerateDevices) {
    return { cameras: [], microphones: [] };
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  const cameras = devices
    .filter((d) => d.kind === 'videoinput')
    .map((d, idx) => ({
      deviceId: d.deviceId,
      label: d.label || `Camera ${idx + 1}`,
    }));
  const microphones = devices
    .filter((d) => d.kind === 'audioinput')
    .map((d, idx) => ({
      deviceId: d.deviceId,
      label: d.label || `Microphone ${idx + 1}`,
    }));
  return { cameras, microphones };
}

export function pickSupportedMimeType(hasAudio: boolean): string {
  const candidates = hasAudio
    ? [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=h264,opus',
        'video/webm',
      ]
    : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];

  for (const mime of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return 'video/webm';
}

export class StudioRecorderSession {
  readonly sessionId = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  private screenStream: MediaStream | null = null;
  private webcamStream: MediaStream | null = null;
  private micStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private mixedStream: MediaStream | null = null;

  private screenRecorder: MediaRecorder | null = null;
  private webcamRecorder: MediaRecorder | null = null;

  private screenMime = 'video/webm';
  private webcamMime = 'video/webm';
  private screenChunkIdx = 0;
  private webcamChunkIdx = 0;
  private pendingChunkWrites: Promise<void>[] = [];
  private sessionLock: RecordingSessionLock | null = null;

  private startTimestamp = 0;
  private accumulatedMs = 0;
  private isPaused = false;
  private onEndedExternally?: () => void;

  getScreenStream(): MediaStream | null {
    return this.screenStream;
  }

  getWebcamStream(): MediaStream | null {
    return this.webcamStream;
  }

  getElapsedMs(): number {
    if (this.startTimestamp === 0) return this.accumulatedMs;
    if (this.isPaused) return this.accumulatedMs;
    return this.accumulatedMs + (performance.now() - this.startTimestamp);
  }

  async prepareStreams(config: CaptureConfig, onExternalStop?: () => void): Promise<void> {
    this.onEndedExternally = onExternalStop;

    this.screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        frameRate: { ideal: 60, max: 60 },
        width: { ideal: 2560 },
        height: { ideal: 1440 },
      },
      audio: config.captureSystemAudio
        ? {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          }
        : false,
    });

    const screenVideoTrack = this.screenStream.getVideoTracks()[0];
    if (screenVideoTrack) {
      screenVideoTrack.addEventListener('ended', () => {
        this.onEndedExternally?.();
      });
    }

    if (config.captureWebcam) {
      try {
        this.webcamStream = await navigator.mediaDevices.getUserMedia({
          video: {
            deviceId: config.webcamDeviceId ? { exact: config.webcamDeviceId } : undefined,
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 },
          },
          audio: false,
        });
      } catch {
        this.webcamStream = null;
      }
    }

    if (config.captureMic) {
      try {
        this.micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: config.micDeviceId ? { exact: config.micDeviceId } : undefined,
            echoCancellation: config.echoCancellation,
            noiseSuppression: config.noiseSuppression,
            autoGainControl: true,
          },
          video: false,
        });
      } catch {
        this.micStream = null;
      }
    }

    // Build mixed audio track safely across all 4 combinations:
    // 1) mic + system, 2) mic-only, 3) system-only, 4) silent screen-only
    const sysAudioTracks = this.screenStream
      .getAudioTracks()
      .filter((t) => t.readyState === 'live');
    const micAudioTracks = (this.micStream?.getAudioTracks() ?? []).filter(
      (t) => t.readyState === 'live'
    );
    const tracksToRecord: MediaStreamTrack[] = [...this.screenStream.getVideoTracks()];

    if (sysAudioTracks.length > 0 || micAudioTracks.length > 0) {
      this.audioCtx = new AudioContext();
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume().catch(() => {});
      }
      const dest = this.audioCtx.createMediaStreamDestination();

      if (sysAudioTracks.length > 0) {
        const sysAudioStream = new MediaStream(sysAudioTracks);
        if (sysAudioStream.getAudioTracks().length > 0) {
          const sysSource = this.audioCtx.createMediaStreamSource(sysAudioStream);
          const sysGain = this.audioCtx.createGain();
          sysGain.gain.value = 0.85;
          sysSource.connect(sysGain).connect(dest);
        }
      }

      if (micAudioTracks.length > 0) {
        const micAudioStream = new MediaStream(micAudioTracks);
        if (micAudioStream.getAudioTracks().length > 0) {
          const micSource = this.audioCtx.createMediaStreamSource(micAudioStream);
          const micGain = this.audioCtx.createGain();
          micGain.gain.value = 1.0;
          micSource.connect(micGain).connect(dest);
        }
      }

      const mixedAudioTracks = dest.stream.getAudioTracks();
      if (mixedAudioTracks.length > 0) {
        tracksToRecord.push(...mixedAudioTracks);
      }
    }

    this.mixedStream = new MediaStream(tracksToRecord);
  }

  startRecording(): void {
    if (!this.mixedStream) throw new Error('Streams are not prepared');

    if (!this.sessionLock) {
      this.sessionLock = acquireRecordingSessionLock(this.sessionId);
    }

    const hasAudio = this.mixedStream.getAudioTracks().length > 0;
    this.screenMime = pickSupportedMimeType(hasAudio);
    this.screenChunkIdx = 0;
    this.webcamChunkIdx = 0;

    this.screenRecorder = new MediaRecorder(this.mixedStream, {
      mimeType: this.screenMime,
      videoBitsPerSecond: 10_000_000,
      audioBitsPerSecond: hasAudio ? 192_000 : undefined,
    });

    this.screenRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        const idx = this.screenChunkIdx++;
        const write = appendRecordingChunk(this.sessionId, 'screen', idx, e.data);
        this.pendingChunkWrites.push(write);
      }
    };

    this.screenRecorder.start(1000);

    if (this.webcamStream && this.webcamStream.getVideoTracks().length > 0) {
      this.webcamMime = pickSupportedMimeType(false);
      this.webcamRecorder = new MediaRecorder(this.webcamStream, {
        mimeType: this.webcamMime,
        videoBitsPerSecond: 3_500_000,
      });
      this.webcamRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          const idx = this.webcamChunkIdx++;
          const write = appendRecordingChunk(this.sessionId, 'webcam', idx, e.data);
          this.pendingChunkWrites.push(write);
        }
      };
      this.webcamRecorder.start(1000);
    }

    this.accumulatedMs = 0;
    this.startTimestamp = performance.now();
    this.isPaused = false;
  }

  pause(): void {
    if (this.isPaused) return;
    this.accumulatedMs += performance.now() - this.startTimestamp;
    this.isPaused = true;
    if (this.screenRecorder?.state === 'recording') this.screenRecorder.pause();
    if (this.webcamRecorder?.state === 'recording') this.webcamRecorder.pause();
  }

  resume(): void {
    if (!this.isPaused) return;
    this.startTimestamp = performance.now();
    this.isPaused = false;
    if (this.screenRecorder?.state === 'paused') this.screenRecorder.resume();
    if (this.webcamRecorder?.state === 'paused') this.webcamRecorder.resume();
  }

  async discardAndCleanup(): Promise<void> {
    this.stopMediaRecordersQuietly();
    await Promise.allSettled(this.pendingChunkWrites);
    this.pendingChunkWrites = [];
    this.releaseStreams();
    try {
      await clearSessionChunks(this.sessionId, { force: true });
    } finally {
      this.sessionLock?.release();
      this.sessionLock = null;
    }
  }

  async stopAndBuildProject(
    customTitle?: string,
    telemetry?: TelemetryTrack
  ): Promise<Project> {
    const finalElapsedMs = Math.max(500, Math.round(this.getElapsedMs()));

    const stopPromises: Promise<void>[] = [];
    if (this.screenRecorder && this.screenRecorder.state !== 'inactive') {
      stopPromises.push(
        new Promise<void>((resolve) => {
          this.screenRecorder!.onstop = () => resolve();
          this.screenRecorder!.stop();
        })
      );
    }
    if (this.webcamRecorder && this.webcamRecorder.state !== 'inactive') {
      stopPromises.push(
        new Promise<void>((resolve) => {
          this.webcamRecorder!.onstop = () => resolve();
          this.webcamRecorder!.stop();
        })
      );
    }

    const hadMixedAudio = (this.mixedStream?.getAudioTracks().length ?? 0) > 0;
    let screenBlobId: string | undefined;
    let webcamBlobId: string | undefined;

    try {
      await Promise.all(stopPromises);
      await Promise.all(this.pendingChunkWrites);
      this.pendingChunkWrites = [];
      this.releaseStreams();

      const assembledScreen = await assembleSessionChunks(this.sessionId, 'screen', this.screenMime);
      if (!assembledScreen) {
        throw new Error('No screen recording data was captured.');
      }

      const { blob: fixedScreenBlob } = await fixWebmDuration(assembledScreen.blob, finalElapsedMs);
      const meta = await probeVideoMetadata(fixedScreenBlob);
      const durationMs = meta.durationMs > 200 ? meta.durationMs : finalElapsedMs;

      screenBlobId = `media_screen_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await saveMediaBlob(screenBlobId, fixedScreenBlob, assembledScreen.mimeType);

      const assembledWebcam = await assembleSessionChunks(this.sessionId, 'webcam', this.webcamMime);
      if (assembledWebcam) {
        const { blob: fixedCamBlob } = await fixWebmDuration(assembledWebcam.blob, finalElapsedMs);
        webcamBlobId = `media_cam_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        await saveMediaBlob(webcamBlobId, fixedCamBlob, assembledWebcam.mimeType);
      }

      const now = Date.now();
      const rawProject: Project = {
        id: `proj_${now}_${Math.random().toString(36).slice(2, 7)}`,
        title: customTitle || `Demo Recording ${new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
        createdAt: now,
        updatedAt: now,
        media: {
          screenBlobId,
          webcamBlobId,
          width: meta.width,
          height: meta.height,
          durationMs,
          hasAudio: meta.hasAudio || hadMixedAudio,
          mimeType: assembledScreen.mimeType,
        },
        clips: [
          {
            id: `clip_${Math.random().toString(36).slice(2, 9)}`,
            sourceStartMs: 0,
            sourceEndMs: durationMs,
            speed: 1,
          },
        ],
        zoomSegments: [],
        canvasStyle: { ...DEFAULT_CANVAS_STYLE },
        webcamConfig: {
          ...DEFAULT_WEBCAM_CONFIG,
          enabled: Boolean(webcamBlobId),
        },
        audioConfig: { ...DEFAULT_AUDIO_CONFIG },
        telemetry:
          telemetry && (telemetry.cursorEvents.length > 0 || telemetry.keyEvents.length > 0)
            ? telemetry
            : undefined,
      };

      const project = ensureProjectDefaults(rawProject);
      await saveProject(project);
      await clearSessionChunks(this.sessionId, { force: true });
      return project;
    } catch (err) {
      // Preserve recordingChunks so crash recovery can still rescue the capture,
      // while rolling back any uncommitted media blobs created during failed finalization.
      if (screenBlobId) await deleteMediaBlob(screenBlobId).catch(() => {});
      if (webcamBlobId) await deleteMediaBlob(webcamBlobId).catch(() => {});
      throw err;
    } finally {
      this.sessionLock?.release();
      this.sessionLock = null;
    }
  }

  private stopMediaRecordersQuietly(): void {
    try {
      if (this.screenRecorder && this.screenRecorder.state !== 'inactive') {
        this.screenRecorder.stop();
      }
      if (this.webcamRecorder && this.webcamRecorder.state !== 'inactive') {
        this.webcamRecorder.stop();
      }
    } catch {
      // Ignore already stopped recorder
    }
  }

  private releaseStreams(): void {
    for (const stream of [this.screenStream, this.webcamStream, this.micStream, this.mixedStream]) {
      stream?.getTracks().forEach((t) => t.stop());
    }
    this.screenStream = null;
    this.webcamStream = null;
    this.micStream = null;
    this.mixedStream = null;
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}

/**
 * Reassembles persisted chunks from an interrupted recording tab/crash into a playable Project.
 */
export async function recoverOrphanedRecordingSession(sessionId: string): Promise<Project | null> {
  if (await isRecordingSessionActive(sessionId)) {
    throw new Error('This recording session is still active in another tab.');
  }

  const assembledScreen = await assembleSessionChunks(sessionId, 'screen', 'video/webm');
  if (!assembledScreen || assembledScreen.blob.size === 0) {
    await clearSessionChunks(sessionId);
    return null;
  }

  let screenBlobId: string | undefined;
  let webcamBlobId: string | undefined;

  try {
    const probe = await probeVideoMetadata(assembledScreen.blob);
    const estDurationMs = probe.durationMs > 200 ? probe.durationMs : 4000;
    const { blob: fixedScreen } = await fixWebmDuration(assembledScreen.blob, estDurationMs);
    const finalMeta = await probeVideoMetadata(fixedScreen);
    const durationMs = finalMeta.durationMs > 200 ? finalMeta.durationMs : estDurationMs;

    screenBlobId = `media_recovered_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await saveMediaBlob(screenBlobId, fixedScreen, assembledScreen.mimeType);

    const assembledWebcam = await assembleSessionChunks(sessionId, 'webcam', 'video/webm');
    if (assembledWebcam && assembledWebcam.blob.size > 0) {
      const { blob: fixedCam } = await fixWebmDuration(assembledWebcam.blob, durationMs);
      webcamBlobId = `media_cam_recovered_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await saveMediaBlob(webcamBlobId, fixedCam, assembledWebcam.mimeType);
    }

    const now = Date.now();
    const project = ensureProjectDefaults({
      id: `proj_rec_${now}_${Math.random().toString(36).slice(2, 7)}`,
      title: `Recovered Recording ${new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
      createdAt: now,
      updatedAt: now,
      media: {
        screenBlobId,
        webcamBlobId,
        width: finalMeta.width || 1920,
        height: finalMeta.height || 1080,
        durationMs,
        hasAudio: finalMeta.hasAudio,
        mimeType: assembledScreen.mimeType,
      },
      clips: [
        {
          id: `clip_${Math.random().toString(36).slice(2, 9)}`,
          sourceStartMs: 0,
          sourceEndMs: durationMs,
          speed: 1,
        },
      ],
      zoomSegments: [],
      canvasStyle: { ...DEFAULT_CANVAS_STYLE },
      webcamConfig: {
        ...DEFAULT_WEBCAM_CONFIG,
        enabled: Boolean(webcamBlobId),
      },
      audioConfig: { ...DEFAULT_AUDIO_CONFIG },
    });

    await saveProject(project);
    await clearSessionChunks(sessionId);
    return project;
  } catch (err) {
    if (screenBlobId) await deleteMediaBlob(screenBlobId).catch(() => {});
    if (webcamBlobId) await deleteMediaBlob(webcamBlobId).catch(() => {});
    throw err;
  }
}
