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

function recordingMimeTypes(hasAudio: boolean): string[] {
  return hasAudio
    ? [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=h264,opus',
        'video/webm',
      ]
    : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
}

export function pickSupportedMimeType(hasAudio: boolean): string {
  for (const mime of recordingMimeTypes(hasAudio)) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return 'video/webm';
}

function startChunkRecorder(
  stream: MediaStream,
  options: MediaRecorderOptions,
  onChunk: (blob: Blob) => void
): { recorder: MediaRecorder; mimeType: string } {
  const candidates = recordingMimeTypes(stream.getAudioTracks().length > 0);
  let startError: unknown;
  // A reported MIME type can still fail to start on the selected tracks.
  for (const mimeType of candidates) {
    if (!MediaRecorder.isTypeSupported(mimeType)) continue;
    try {
      const recorder = new MediaRecorder(stream, { ...options, mimeType });
      recorder.ondataavailable = ({ data }) => {
        if (data.size > 0) onChunk(data);
      };
      recorder.start(1000);
      return { recorder, mimeType: recorder.mimeType || mimeType };
    } catch (error) {
      startError = error;
    }
  }
  throw startError ?? new Error('No supported recording format is available.');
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
  private pendingChunkWrites = new Set<Promise<void>>();
  private chunkWriteError: Error | null = null;
  private sessionLock: RecordingSessionLock | null = null;

  private startTimestamp = 0;
  private accumulatedMs = 0;
  private isPaused = false;
  private isStopping = false;
  private onEndedExternally?: () => void;
  private onTrackLost?: (kind: 'webcam' | 'mic') => void;
  private onChunkError?: (err: Error) => void;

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

  async prepareStreams(
    config: CaptureConfig,
    callbacks?: {
      onExternalStop?: () => void;
      onTrackLost?: (kind: 'webcam' | 'mic') => void;
      onChunkError?: (err: Error) => void;
    }
  ): Promise<{ webcamError?: string; micError?: string }> {
    this.onEndedExternally = callbacks?.onExternalStop;
    this.onTrackLost = callbacks?.onTrackLost;
    this.onChunkError = callbacks?.onChunkError;
    this.isStopping = false;

    let webcamError: string | undefined;
    let micError: string | undefined;

    try {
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
          if (!this.isStopping) {
            this.onEndedExternally?.();
          }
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
          const camTrack = this.webcamStream.getVideoTracks()[0];
          camTrack?.addEventListener('ended', () => {
            if (!this.isStopping) {
              this.onTrackLost?.('webcam');
            }
          });
        } catch (err) {
          this.webcamStream = null;
          webcamError =
            err instanceof Error ? err.message : 'Camera access was denied or unavailable.';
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
          const micTrack = this.micStream.getAudioTracks()[0];
          micTrack?.addEventListener('ended', () => {
            if (!this.isStopping) {
              this.onTrackLost?.('mic');
            }
          });
        } catch (err) {
          this.micStream = null;
          micError =
            err instanceof Error ? err.message : 'Microphone access was denied or unavailable.';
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
      return { webcamError, micError };
    } catch (err) {
      this.isStopping = true;
      this.releaseStreams();
      throw err;
    }
  }

  private trackChunkWrite(track: 'screen' | 'webcam', index: number, blob: Blob): void {
    const write = appendRecordingChunk(this.sessionId, track, index, blob)
      .catch((err) => {
        if (!this.chunkWriteError) {
          this.chunkWriteError =
            err instanceof Error ? err : new Error('Failed to write recording chunk to IndexedDB');
          this.onChunkError?.(this.chunkWriteError);
        }
      })
      .finally(() => {
        this.pendingChunkWrites.delete(write);
      });
    this.pendingChunkWrites.add(write);
  }

  startRecording(): { webcamError?: string } {
    if (!this.mixedStream) throw new Error('Streams are not prepared');

    if (!this.sessionLock) {
      this.sessionLock = acquireRecordingSessionLock(this.sessionId);
    }

    const hasAudio = this.mixedStream.getAudioTracks().length > 0;
    this.screenChunkIdx = 0;
    this.webcamChunkIdx = 0;
    this.chunkWriteError = null;

    const screen = startChunkRecorder(
      this.mixedStream,
      {
        videoBitsPerSecond: 10_000_000,
        audioBitsPerSecond: hasAudio ? 192_000 : undefined,
      },
      (blob) => this.trackChunkWrite('screen', this.screenChunkIdx++, blob)
    );
    this.screenRecorder = screen.recorder;
    this.screenMime = screen.mimeType;

    let webcamError: string | undefined;
    if (this.webcamStream && this.webcamStream.getVideoTracks().length > 0) {
      try {
        const webcam = startChunkRecorder(
          this.webcamStream,
          { videoBitsPerSecond: 3_500_000 },
          (blob) => this.trackChunkWrite('webcam', this.webcamChunkIdx++, blob)
        );
        this.webcamRecorder = webcam.recorder;
        this.webcamMime = webcam.mimeType;
      } catch (error) {
        webcamError = error instanceof Error ? error.message : 'Camera recorder could not start.';
        this.webcamStream.getTracks().forEach((track) => track.stop());
        this.webcamStream = null;
      }
    }

    this.accumulatedMs = 0;
    this.startTimestamp = performance.now();
    this.isPaused = false;
    return { webcamError };
  }

  pause(): void {
    if (this.isPaused || !this.screenRecorder) return;
    this.accumulatedMs += performance.now() - this.startTimestamp;
    this.isPaused = true;
    if (this.screenRecorder.state === 'recording') this.screenRecorder.pause();
    if (this.webcamRecorder?.state === 'recording') this.webcamRecorder.pause();
  }

  resume(): void {
    if (!this.isPaused || !this.screenRecorder) return;
    this.startTimestamp = performance.now();
    this.isPaused = false;
    if (this.screenRecorder.state === 'paused') this.screenRecorder.resume();
    if (this.webcamRecorder?.state === 'paused') this.webcamRecorder.resume();
  }

  async discardAndCleanup(): Promise<void> {
    await this.stopWithoutProject(true);
  }

  async preserveForRecovery(): Promise<void> {
    if (this.isStopping) return;
    await this.stopWithoutProject(false);
  }

  private async stopWithoutProject(discardChunks: boolean): Promise<void> {
    this.isStopping = true;
    this.stopMediaRecordersQuietly();
    await Promise.allSettled(Array.from(this.pendingChunkWrites));
    this.pendingChunkWrites.clear();
    this.releaseStreams();
    try {
      if (discardChunks) await clearSessionChunks(this.sessionId, { force: true });
    } finally {
      this.sessionLock?.release();
      this.sessionLock = null;
    }
  }

  async stopAndBuildProject(
    customTitle?: string,
    telemetry?: TelemetryTrack
  ): Promise<Project> {
    this.isStopping = true;
    const finalElapsedMs = Math.max(500, Math.round(this.getElapsedMs()));

    const stopRecorderSafely = (rec: MediaRecorder): Promise<void> =>
      new Promise<void>((resolve) => {
        if (rec.state === 'inactive') {
          resolve();
          return;
        }
        const done = () => {
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(done, 4000);
        rec.addEventListener('stop', done, { once: true });
        rec.addEventListener('error', done, { once: true });
        try {
          rec.stop();
        } catch {
          done();
        }
      });

    const stopPromises: Promise<void>[] = [];
    if (this.screenRecorder && this.screenRecorder.state !== 'inactive') {
      stopPromises.push(stopRecorderSafely(this.screenRecorder));
    }
    if (this.webcamRecorder && this.webcamRecorder.state !== 'inactive') {
      stopPromises.push(stopRecorderSafely(this.webcamRecorder));
    }

    const hadMixedAudio = (this.mixedStream?.getAudioTracks().length ?? 0) > 0;
    let screenBlobId: string | undefined;
    let webcamBlobId: string | undefined;

    try {
      await Promise.all(stopPromises);
      await Promise.allSettled(Array.from(this.pendingChunkWrites));
      this.pendingChunkWrites.clear();
      this.releaseStreams();

      if (this.chunkWriteError) {
        throw this.chunkWriteError;
      }

      const assembledScreen = await assembleSessionChunks(this.sessionId, 'screen', this.screenMime);
      if (!assembledScreen) {
        throw new Error('No screen recording data was captured.');
      }

      // Probe true decoded WebM duration first before patching EBML Segment Info once
      const rawMeta = await probeVideoMetadata(assembledScreen.blob);
      const durationMs = rawMeta.durationMs > 200 ? rawMeta.durationMs : finalElapsedMs;
      const { blob: fixedScreenBlob } = await fixWebmDuration(assembledScreen.blob, durationMs);

      screenBlobId = `media_screen_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await saveMediaBlob(screenBlobId, fixedScreenBlob, assembledScreen.mimeType);

      const assembledWebcam = await assembleSessionChunks(this.sessionId, 'webcam', this.webcamMime);
      if (assembledWebcam) {
        const camMeta = await probeVideoMetadata(assembledWebcam.blob).catch(() => ({
          durationMs: 0,
        }));
        const camDurationMs = camMeta.durationMs > 200 ? camMeta.durationMs : durationMs;
        const { blob: fixedCamBlob } = await fixWebmDuration(assembledWebcam.blob, camDurationMs);
        webcamBlobId = `media_cam_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        await saveMediaBlob(webcamBlobId, fixedCamBlob, assembledWebcam.mimeType);
      }

      const now = Date.now();
      const rawProject: Project = {
        id: `proj_${now}_${Math.random().toString(36).slice(2, 7)}`,
        title:
          customTitle ||
          `Demo Recording ${new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
        createdAt: now,
        updatedAt: now,
        media: {
          screenBlobId,
          webcamBlobId,
          width: rawMeta.width,
          height: rawMeta.height,
          durationMs,
          hasAudio: rawMeta.hasAudio || hadMixedAudio,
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
