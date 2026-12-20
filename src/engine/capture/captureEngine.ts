import {
  appendRecordingChunk,
  assembleSessionChunks,
  clearSessionChunks,
  saveRecordingTransaction,
  type MediaBlobRecord,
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
  type AspectRatio,
  type ChapterMarker,
  type Project,
} from '../../types/project';
import { DEFAULT_CURSOR_CONFIG, type TelemetryTrack } from '../../types/telemetry';
import { requestPersistentStorageOnce } from '../storage/storagePersistence';
import { fixWebmDuration, probeVideoMetadata } from './webmDurationFix';

export type RecordingQualityPreset =
  | '720p30'
  | '720p60'
  | '1080p30'
  | '1080p60'
  | '1440p30'
  | '1440p60'
  | '2160p30'
  | '2160p60';

export type RecordingResolutionTier = '720p' | '1080p' | '1440p' | '2160p';

export function parseRecordingQualityPreset(preset: RecordingQualityPreset = '1080p30'): {
  resolution: RecordingResolutionTier;
  width: number;
  height: number;
  fps: 30 | 60;
  videoBitsPerSecond: number;
} {
  const fps: 30 | 60 = preset.endsWith('60') ? 60 : 30;
  if (preset.startsWith('720p')) {
    return { resolution: '720p', width: 1280, height: 720, fps, videoBitsPerSecond: fps === 60 ? 8_000_000 : 6_000_000 };
  }
  if (preset.startsWith('1440p')) {
    return { resolution: '1440p', width: 2560, height: 1440, fps, videoBitsPerSecond: fps === 60 ? 20_000_000 : 16_000_000 };
  }
  if (preset.startsWith('2160p')) {
    return { resolution: '2160p', width: 3840, height: 2160, fps, videoBitsPerSecond: fps === 60 ? 30_000_000 : 24_000_000 };
  }
  return { resolution: '1080p', width: 1920, height: 1080, fps, videoBitsPerSecond: fps === 60 ? 13_000_000 : 10_000_000 };
}

export interface RecordingStorageProgress {
  persistedBytes: number;
  estimatedBytesPerSec: number;
  chunkCount: number;
  hasWriteError: boolean;
}

export function estimateRemainingRecordingSeconds(
  freeBytes: number | null,
  estimatedBytesPerSec: number
): number | null {
  if (freeBytes === null || !Number.isFinite(freeBytes) || freeBytes <= 0) return null;
  if (!Number.isFinite(estimatedBytesPerSec) || estimatedBytesPerSec < 8_000) return null;
  // Reserve 32 MB safety cushion against browser eviction/header assembly overhead
  const usable = Math.max(0, freeBytes - 32 * 1024 * 1024);
  return Math.max(0, Math.floor(usable / estimatedBytesPerSec));
}

export class RecordingFinalizationError extends Error {
  readonly recoverableBlob?: Blob;
  readonly recoverableMimeType?: string;

  constructor(message: string, opts?: { recoverableBlob?: Blob; recoverableMimeType?: string }) {
    super(message);
    this.name = 'RecordingFinalizationError';
    this.recoverableBlob = opts?.recoverableBlob;
    this.recoverableMimeType = opts?.recoverableMimeType;
  }
}

export interface CaptureConfig {
  mode?: 'screen' | 'camera';
  captureWebcam: boolean;
  webcamDeviceId?: string;
  facingMode?: 'user' | 'environment';
  qualityPreset?: RecordingQualityPreset;
  captureMic: boolean;
  micDeviceId?: string;
  captureSystemAudio: boolean;
  echoCancellation: boolean;
  noiseSuppression: boolean;
  preferredAspectRatio?: AspectRatio;
}

export interface NegotiatedCaptureInfo {
  width?: number;
  height?: number;
  frameRate?: number;
  facingMode?: string;
  hasSystemAudio?: boolean;
  hasMic?: boolean;
  micSampleRate?: number;
  constraintFallbackReason?: string;
}

export interface RecordingDiagnosticsSnapshot {
  mode: 'screen' | 'camera';
  requestedPreset: RecordingQualityPreset;
  negotiatedWidth?: number;
  negotiatedHeight?: number;
  negotiatedFps?: number;
  durationMs: number;
  chunkCount: number;
  interrupted: boolean;
  recordedAt: number;
}

const SESSION_DIAG_KEY = 'framely_last_recording_diag_v1';

export function recordLastSessionDiagnostics(snap: RecordingDiagnosticsSnapshot): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(SESSION_DIAG_KEY, JSON.stringify(snap));
    }
  } catch {
    // Ignore restricted sessionStorage environments
  }
}

export function getLastSessionDiagnostics(): RecordingDiagnosticsSnapshot | null {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(SESSION_DIAG_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as RecordingDiagnosticsSnapshot;
      if (parsed && typeof parsed.durationMs === 'number' && typeof parsed.mode === 'string') {
        return parsed;
      }
    }
  } catch {
    // Ignore malformed snapshot
  }
  return null;
}

const SESSION_MODE_PREFIX = 'framely_rec_mode_';
const SESSION_STOP_PREFIX = 'framely_rec_stop_';
const SESSION_BOOKMARK_PREFIX = 'framely_rec_bm_';
const SESSION_AUDIO_META_PREFIX = 'framely_rec_audio_meta_';

interface AudioSessionMeta {
  durationMs: number;
  mimeType: string;
  startedAt: number;
}

function persistAudioSessionMeta(sessionId: string, meta: AudioSessionMeta): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`${SESSION_AUDIO_META_PREFIX}${sessionId}`, JSON.stringify(meta));
    }
  } catch {
    // Ignore restricted storage environments
  }
}

function readAudioSessionMeta(sessionId: string): AudioSessionMeta | null {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(`${SESSION_AUDIO_META_PREFIX}${sessionId}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<AudioSessionMeta>;
      if (parsed && typeof parsed.durationMs === 'number') {
        return {
          durationMs: Math.max(0, parsed.durationMs),
          mimeType: typeof parsed.mimeType === 'string' ? parsed.mimeType : 'audio/webm',
          startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : Date.now(),
        };
      }
    }
  } catch {
    // Ignore malformed metadata
  }
  return null;
}

function clearAudioSessionMetaTag(sessionId: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(`${SESSION_AUDIO_META_PREFIX}${sessionId}`);
    }
  } catch {
    // Ignore
  }
}

function persistSessionMode(sessionId: string, mode: 'screen' | 'camera' | 'audio'): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`${SESSION_MODE_PREFIX}${sessionId}`, mode);
    }
  } catch {
    // Ignore restricted storage environments
  }
}

function readSessionMode(sessionId: string): 'screen' | 'camera' | 'audio' {
  try {
    if (typeof localStorage !== 'undefined') {
      const val = localStorage.getItem(`${SESSION_MODE_PREFIX}${sessionId}`);
      if (val === 'camera' || val === 'audio') return val;
    }
  } catch {
    // Ignore restricted storage environments
  }
  return 'screen';
}

export function clearSessionModeTag(sessionId: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(`${SESSION_MODE_PREFIX}${sessionId}`);
      localStorage.removeItem(`${SESSION_STOP_PREFIX}${sessionId}`);
    }
  } catch {
    // Ignore
  }
}

function persistSessionBookmarks(sessionId: string, bookmarks: ChapterMarker[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`${SESSION_BOOKMARK_PREFIX}${sessionId}`, JSON.stringify(bookmarks));
    }
  } catch {
    // Ignore restricted storage environments
  }
}

function readSessionBookmarks(sessionId: string): ChapterMarker[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(`${SESSION_BOOKMARK_PREFIX}${sessionId}`);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (b): b is ChapterMarker =>
            b && typeof b.id === 'string' && typeof b.timeMs === 'number' && typeof b.title === 'string'
        );
      }
    }
  } catch {
    // Ignore malformed bookmarks
  }
  return [];
}

function clearSessionBookmarksTag(sessionId: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(`${SESSION_BOOKMARK_PREFIX}${sessionId}`);
    }
  } catch {
    // Ignore
  }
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
        'video/mp4;codecs=avc1,mp4a.40.2',
        'video/mp4',
      ]
    : [
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
        'video/mp4;codecs=avc1',
        'video/mp4',
      ];
}

export function pickSupportedAudioMimeType(): string {
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return 'audio/webm';
}

export function pickSupportedMimeType(hasAudio: boolean): string {
  for (const mime of recordingMimeTypes(hasAudio)) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return 'video/webm';
}

// The inactive state can precede the final dataavailable and stop events.
const stoppedRecorders = new WeakSet<MediaRecorder>();

// A browser tab can be granted before its first frame is available. Prime
// only the chosen display track, before the countdown or recording begins.
async function waitForTabVideo(track: MediaStreamTrack): Promise<void> {
  if (track.getSettings?.().displaySurface !== 'browser') return;
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = new MediaStream([track]);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      video.play(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(
          'No picture arrived from the shared tab. Bring it to the foreground and try again.'
        )), 6000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    video.pause();
    video.srcObject = null;
  }
}

export function finishChunkRecorder(rec: MediaRecorder, waitForFirstChunk: boolean): Promise<boolean> {
  if (stoppedRecorders.has(rec)) return Promise.resolve(true);
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout>;
    const finish = (complete: boolean) => {
      clearTimeout(timer);
      rec.removeEventListener('dataavailable', onChunk);
      rec.removeEventListener('stop', onStop);
      resolve(complete);
    };
    const onStop = () => finish(true);
    const stop = () => {
      clearTimeout(timer);
      rec.removeEventListener('dataavailable', onChunk);
      timer = setTimeout(() => finish(false), 4000);
      if (rec.state !== 'inactive') {
        try { rec.stop(); } catch { finish(false); }
      }
    };
    const onChunk = (event: BlobEvent) => {
      if (event.data.size) stop();
    };
    rec.addEventListener('stop', onStop);
    if (waitForFirstChunk && rec.state !== 'inactive') {
      // On a static tab Chromium can discard every queued frame if stopped
      // before the encoder emits its first bytes. Cut off input immediately,
      // let the encoder drain, and keep the edit boundary at the user's Stop.
      for (const track of rec.stream.getTracks()) track.enabled = false;
      rec.addEventListener('dataavailable', onChunk);
      // A static tab can produce less than one frame per second. Drain on
      // the first bytes, with a hard limit for encoders that never respond.
      timer = setTimeout(stop, 8000);
      if (rec.state === 'paused') {
        try { rec.resume(); } catch { stop(); }
      }
    } else {
      stop();
    }
  });
}

function startChunkRecorder(
  stream: MediaStream,
  options: MediaRecorderOptions,
  onChunk: (blob: Blob) => void,
  onError?: (err: Error) => void
): { recorder: MediaRecorder; mimeType: string } {
  const candidates = recordingMimeTypes(stream.getAudioTracks().length > 0);
  let startError: unknown;
  // A reported MIME type can still fail to start on the selected tracks.
  for (const mimeType of candidates) {
    if (!MediaRecorder.isTypeSupported(mimeType)) continue;
    try {
      // Keep random access practical during frame-by-frame export. Browsers
      // without this hint still use their native keyframe cadence.
      const settings = { ...options, mimeType, videoKeyFrameIntervalDuration: 1000 };
      const recorder = new MediaRecorder(stream, settings);
      recorder.addEventListener('stop', () => stoppedRecorders.add(recorder), { once: true });
      recorder.ondataavailable = ({ data }) => {
        if (data.size > 0) onChunk(data);
      };
      recorder.onerror = (ev) => {
        const err = (ev as { error?: DOMException }).error;
        onError?.(
          err instanceof Error ? err : new Error('MediaRecorder encountered an encoding error.')
        );
      };
      recorder.start(500);
      return { recorder, mimeType: recorder.mimeType || mimeType };
    } catch (error) {
      startError = error;
    }
  }
  throw startError ?? new Error('No supported recording format is available.');
}

export class StudioRecorderSession {
  readonly sessionId = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  private mode: 'screen' | 'camera' = 'screen';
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
  captureWarning: string | undefined;
  private webcamChunkIdx = 0;
  private persistedBytes = 0;
  private pendingChunkWrites = new Set<Promise<void>>();
  private chunkWriteError: Error | null = null;
  private sessionLock: RecordingSessionLock | null = null;

  private startTimestamp = 0;
  private accumulatedMs = 0;
  private pauseStartedAt = 0;
  private pausedAccumulatedMs = 0;
  private isPaused = false;
  private didPause = false;
  private isStopping = false;
  private isAborted = false;
  private micMuted = false;
  private defaultWebcamVisible = true;
  private preferredAspectRatio?: AspectRatio;
  private requestedPreset: RecordingQualityPreset = '1080p30';
  private constraintFallbackReason?: string;
  private bookmarks: ChapterMarker[] = [];
  private trackCleanups: (() => void)[] = [];
  private onEndedExternally?: () => void;
  private onTrackLost?: (kind: 'webcam' | 'mic') => void;
  private onTrackStateChange?: (info: { kind: 'screen' | 'webcam' | 'mic'; state: 'muted' | 'unmuted' }) => void;
  private onChunkError?: (err: Error) => void;
  private onRecorderError?: (err: Error) => void;

  getMode(): 'screen' | 'camera' {
    return this.mode;
  }

  getScreenStream(): MediaStream | null {
    return this.screenStream;
  }

  getWebcamStream(): MediaStream | null {
    return this.webcamStream;
  }

  getAudioMonitorStream(): MediaStream | null {
    return this.micStream;
  }

  hasSystemAudioTrack(): boolean {
    return Boolean(this.screenStream?.getAudioTracks().some((t) => t.readyState === 'live'));
  }

  hasLiveMicTrack(): boolean {
    return Boolean(this.micStream?.getAudioTracks().some((t) => t.readyState === 'live'));
  }

  setMicMuted(muted: boolean): boolean {
    const tracks = this.micStream?.getAudioTracks() ?? [];
    if (tracks.length === 0) return false;
    this.micMuted = Boolean(muted);
    for (const t of tracks) {
      t.enabled = !this.micMuted;
    }
    return this.micMuted;
  }

  isMicMuted(): boolean {
    return this.micMuted;
  }

  setDefaultWebcamVisible(visible: boolean): void {
    this.defaultWebcamVisible = Boolean(visible);
  }

  getNegotiatedCaptureInfo(): NegotiatedCaptureInfo {
    const track = this.screenStream?.getVideoTracks()[0];
    const micTrack = this.micStream?.getAudioTracks()[0];
    const s = track && typeof track.getSettings === 'function' ? track.getSettings() : {};
    const ms = micTrack && typeof micTrack.getSettings === 'function' ? micTrack.getSettings() : {};
    return {
      width: s.width,
      height: s.height,
      frameRate: s.frameRate ? Math.round(s.frameRate) : undefined,
      facingMode: (s as MediaTrackSettings & { facingMode?: string }).facingMode,
      hasSystemAudio: this.hasSystemAudioTrack(),
      hasMic: this.hasLiveMicTrack(),
      micSampleRate: typeof ms.sampleRate === 'number' ? ms.sampleRate : undefined,
      constraintFallbackReason: this.constraintFallbackReason,
    };
  }

  canPauseResume(): boolean {
    return Boolean(this.screenRecorder && typeof this.screenRecorder.pause === 'function');
  }

  getElapsedMs(): number {
    if (this.startTimestamp === 0) return this.accumulatedMs;
    if (this.isPaused) return this.accumulatedMs;
    return this.accumulatedMs + (performance.now() - this.startTimestamp);
  }

  getPausedMs(): number {
    if (this.isPaused && this.pauseStartedAt > 0) {
      return this.pausedAccumulatedMs + (performance.now() - this.pauseStartedAt);
    }
    return this.pausedAccumulatedMs;
  }

  getStorageProgress(): RecordingStorageProgress {
    const activeSec = Math.max(0.5, this.getElapsedMs() / 1000);
    return {
      persistedBytes: this.persistedBytes,
      estimatedBytesPerSec: this.persistedBytes > 0 ? this.persistedBytes / activeSec : 0,
      chunkCount: this.screenChunkIdx + this.webcamChunkIdx,
      hasWriteError: Boolean(this.chunkWriteError),
    };
  }

  flushChunkRequest(): void {
    try {
      if (this.screenRecorder?.state === 'recording') this.screenRecorder.requestData();
      if (this.webcamRecorder?.state === 'recording') this.webcamRecorder.requestData();
    } catch {
      // Some engines ignore requestData when state transitions
    }
  }

  addBookmark(title?: string): ChapterMarker {
    const timeMs = Math.max(0, Math.round(this.getElapsedMs()));
    const idx = this.bookmarks.length + 1;
    const marker: ChapterMarker = {
      id: `ch_${Date.now().toString(36)}_${idx}`,
      timeMs,
      title: title?.trim() || `Bookmark ${idx}`,
    };
    this.bookmarks = [...this.bookmarks, marker].sort((a, b) => a.timeMs - b.timeMs);
    persistSessionBookmarks(this.sessionId, this.bookmarks);
    return marker;
  }

  getBookmarkCount(): number {
    return this.bookmarks.length;
  }

  private registerTrackListeners(
    track: MediaStreamTrack | undefined,
    kind: 'screen' | 'webcam' | 'mic',
    onEnded: () => void
  ): void {
    if (!track) return;
    const endedHandler = () => {
      if (!this.isStopping) onEnded();
    };
    const muteHandler = () => {
      if (!this.isStopping) this.onTrackStateChange?.({ kind, state: 'muted' });
    };
    const unmuteHandler = () => {
      if (!this.isStopping) this.onTrackStateChange?.({ kind, state: 'unmuted' });
    };
    track.addEventListener('ended', endedHandler);
    track.addEventListener('mute', muteHandler);
    track.addEventListener('unmute', unmuteHandler);
    this.trackCleanups.push(() => {
      track.removeEventListener('ended', endedHandler);
      track.removeEventListener('mute', muteHandler);
      track.removeEventListener('unmute', unmuteHandler);
    });
  }

  async prepareStreams(
    config: CaptureConfig,
    callbacks?: {
      onExternalStop?: () => void;
      onTrackLost?: (kind: 'webcam' | 'mic') => void;
      onTrackStateChange?: (info: { kind: 'screen' | 'webcam' | 'mic'; state: 'muted' | 'unmuted' }) => void;
      onChunkError?: (err: Error) => void;
      onRecorderError?: (err: Error) => void;
    }
  ): Promise<{ webcamError?: string; micError?: string; constraintFallbackReason?: string }> {
    this.mode = config.mode ?? 'screen';
    this.requestedPreset = config.qualityPreset ?? '1080p30';
    this.preferredAspectRatio = config.preferredAspectRatio;
    this.bookmarks = [];
    this.constraintFallbackReason = undefined;
    this.isAborted = false;
    this.micMuted = false;
    this.defaultWebcamVisible = true;
    this.onEndedExternally = callbacks?.onExternalStop;
    this.onTrackLost = callbacks?.onTrackLost;
    this.onTrackStateChange = callbacks?.onTrackStateChange;
    this.onChunkError = callbacks?.onChunkError;
    this.onRecorderError = callbacks?.onRecorderError;
    this.isStopping = false;

    let webcamError: string | undefined;
    let micError: string | undefined;
    const { width: targetW, height: targetH, fps: targetFps } = parseRecordingQualityPreset(
      this.requestedPreset
    );

    try {
      if (this.mode === 'camera') {
        const videoConstraints: MediaTrackConstraints = config.webcamDeviceId
          ? {
              deviceId: { exact: config.webcamDeviceId },
              width: { ideal: targetW },
              height: { ideal: targetH },
              frameRate: { ideal: targetFps },
            }
          : {
              facingMode: config.facingMode ? { ideal: config.facingMode } : 'user',
              width: { ideal: targetW },
              height: { ideal: targetH },
              frameRate: { ideal: targetFps },
            };

        try {
          this.screenStream = await navigator.mediaDevices.getUserMedia({
            video: videoConstraints,
            audio: false,
          });
        } catch (firstErr) {
          const isConstraintErr =
            firstErr instanceof DOMException &&
            (firstErr.name === 'OverconstrainedError' || firstErr.name === 'NotFoundError');
          if (config.webcamDeviceId || isConstraintErr) {
            this.constraintFallbackReason = config.webcamDeviceId
              ? 'Selected camera device or target rate unavailable; using default camera settings.'
              : 'Requested camera resolution/fps unavailable; using browser default.';
            this.screenStream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: config.facingMode ?? 'user' },
              audio: false,
            });
          } else {
            throw firstErr;
          }
        }
        if (this.isAborted) {
          this.releaseStreams();
          throw new DOMException('Recording cancelled.', 'AbortError');
        }

        const primaryCamTrack = this.screenStream.getVideoTracks()[0];
        this.registerTrackListeners(primaryCamTrack, 'webcam', () => {
          this.onEndedExternally?.();
        });
      } else {
        this.screenStream = await navigator.mediaDevices.getDisplayMedia({
          video: {
            frameRate: { ideal: targetFps, max: 60 },
            width: { ideal: targetW },
            height: { ideal: targetH },
          },
          audio: config.captureSystemAudio
            ? {
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: false,
              }
            : false,
        });
        if (this.isAborted) {
          this.releaseStreams();
          throw new DOMException('Recording cancelled.', 'AbortError');
        }

        const screenVideoTrack = this.screenStream.getVideoTracks()[0];
        await waitForTabVideo(screenVideoTrack);
        if (this.isAborted || screenVideoTrack.readyState === 'ended') {
          throw new DOMException('Screen sharing ended before recording started.', 'AbortError');
        }
        this.registerTrackListeners(screenVideoTrack, 'screen', () => {
          this.onEndedExternally?.();
        });

        if (config.captureWebcam) {
          try {
            this.webcamStream = await navigator.mediaDevices.getUserMedia({
              video: {
                deviceId: config.webcamDeviceId ? { exact: config.webcamDeviceId } : undefined,
                facingMode: !config.webcamDeviceId && config.facingMode ? config.facingMode : undefined,
                width: { ideal: 1280 },
                height: { ideal: 720 },
                frameRate: { ideal: 30 },
              },
              audio: false,
            });
            if (this.isAborted) {
              this.releaseStreams();
              throw new DOMException('Recording cancelled.', 'AbortError');
            }
            const camTrack = this.webcamStream.getVideoTracks()[0];
            this.registerTrackListeners(camTrack, 'webcam', () => {
              // Cleanly stop only the webcam recorder while keeping captured webcam chunks intact
              try {
                if (this.webcamRecorder && this.webcamRecorder.state !== 'inactive') {
                  this.webcamRecorder.stop();
                }
              } catch {
                // Ignore
              }
              this.webcamStream?.getTracks().forEach((t) => t.stop());
              this.webcamStream = null;
              this.onTrackLost?.('webcam');
            });
          } catch (err) {
            if (this.isAborted) throw err;
            this.webcamStream = null;
            webcamError =
              err instanceof Error ? err.message : 'Camera access was denied or unavailable.';
          }
        }
      }

      if (config.captureMic) {
        try {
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
          } catch (micConstraintErr) {
            if (config.micDeviceId) {
              this.constraintFallbackReason =
                this.constraintFallbackReason ??
                'Selected microphone unavailable; using browser default input.';
              this.micStream = await navigator.mediaDevices.getUserMedia({
                audio: {
                  echoCancellation: config.echoCancellation,
                  noiseSuppression: config.noiseSuppression,
                  autoGainControl: true,
                },
                video: false,
              });
            } else {
              throw micConstraintErr;
            }
          }
          if (this.isAborted) {
            this.releaseStreams();
            throw new DOMException('Recording cancelled.', 'AbortError');
          }
          const micTrack = this.micStream.getAudioTracks()[0];
          this.registerTrackListeners(micTrack, 'mic', () => {
            this.onTrackLost?.('mic');
          });
        } catch (err) {
          if (this.isAborted) throw err;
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

      // A single native audio track already shares the capture clock. Routing
      // it through a second audio graph adds buffering and a new time origin.
      const inputs = [...sysAudioTracks, ...micAudioTracks];
      if (inputs.length === 1) {
        tracksToRecord.push(inputs[0]);
      } else if (inputs.length > 1) {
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
      return { webcamError, micError, constraintFallbackReason: this.constraintFallbackReason };
    } catch (err) {
      this.isStopping = true;
      this.releaseStreams();
      throw err;
    }
  }

  private trackChunkWrite(track: 'screen' | 'webcam', index: number, blob: Blob): void {
    this.persistedBytes += blob.size;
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
    persistSessionMode(this.sessionId, this.mode);
    this.didPause = false;
    this.pausedAccumulatedMs = 0;
    this.pauseStartedAt = 0;

    const hasAudio = this.mixedStream.getAudioTracks().length > 0;
    const { videoBitsPerSecond } = parseRecordingQualityPreset(this.requestedPreset);
    this.screenChunkIdx = 0;
    this.webcamChunkIdx = 0;
    this.persistedBytes = 0;
    this.chunkWriteError = null;

    const screen = startChunkRecorder(
      this.mixedStream,
      {
        videoBitsPerSecond,
        audioBitsPerSecond: hasAudio ? 192_000 : undefined,
      },
      (blob) => this.trackChunkWrite('screen', this.screenChunkIdx++, blob),
      (err) => {
        if (!this.isStopping) this.onRecorderError?.(err);
      }
    );
    this.screenRecorder = screen.recorder;
    this.screenMime = screen.mimeType;

    let webcamError: string | undefined;
    if (this.webcamStream && this.webcamStream.getVideoTracks().length > 0) {
      try {
        const webcam = startChunkRecorder(
          this.webcamStream,
          { videoBitsPerSecond: 3_500_000 },
          (blob) => this.trackChunkWrite('webcam', this.webcamChunkIdx++, blob),
          (err) => {
            if (!this.isStopping) {
              this.onTrackLost?.('webcam');
              void err;
            }
          }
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
    this.pauseStartedAt = performance.now();
    this.isPaused = true;
    this.didPause = true;
    if (this.screenRecorder.state === 'recording') this.screenRecorder.pause();
    if (this.webcamRecorder?.state === 'recording') this.webcamRecorder.pause();
  }

  resume(): void {
    if (!this.isPaused || !this.screenRecorder) return;
    if (this.pauseStartedAt > 0) {
      this.pausedAccumulatedMs += performance.now() - this.pauseStartedAt;
      this.pauseStartedAt = 0;
    }
    this.startTimestamp = performance.now();
    this.isPaused = false;
    if (this.screenRecorder.state === 'paused') this.screenRecorder.resume();
    if (this.webcamRecorder?.state === 'paused') this.webcamRecorder.resume();
  }

  async discardAndCleanup(): Promise<void> {
    this.isAborted = true;
    await this.stopWithoutProject(true);
  }

  async preserveForRecovery(): Promise<void> {
    if (this.isStopping) return;
    recordLastSessionDiagnostics({
      mode: this.mode,
      requestedPreset: this.requestedPreset,
      durationMs: Math.round(this.getElapsedMs()),
      chunkCount: this.screenChunkIdx,
      interrupted: true,
      recordedAt: Date.now(),
    });
    await this.stopWithoutProject(false);
  }

  private async stopWithoutProject(discardChunks: boolean): Promise<void> {
    this.isStopping = true;
    const stopped = await this.stopRecorders(!discardChunks);
    await Promise.allSettled(Array.from(this.pendingChunkWrites));
    this.pendingChunkWrites.clear();
    this.releaseStreams();
    try {
      if (discardChunks && stopped) {
        await clearSessionChunks(this.sessionId, { force: true });
        clearSessionModeTag(this.sessionId);
        clearSessionBookmarksTag(this.sessionId);
      }
    } finally {
      this.sessionLock?.release();
      this.sessionLock = null;
    }
  }

  async stopAndBuildProject(
    customTitle?: string,
    pendingTelemetry?: TelemetryTrack | Promise<TelemetryTrack | undefined>
  ): Promise<Project> {
    this.isStopping = true;
    this.accumulatedMs = this.getElapsedMs();
    this.startTimestamp = 0;
    const finalElapsedMs = Math.max(1, Math.round(this.getElapsedMs()));

    const drainingScreen = this.screenChunkIdx === 0;
    const drainingCamera = this.webcamChunkIdx === 0;
    const hadMixedAudio = (this.mixedStream?.getAudioTracks().length ?? 0) > 0;
    const negotiatedSnapshot = this.getNegotiatedCaptureInfo();
    const persistedBookmarks = readSessionBookmarks(this.sessionId);
    const mergedBookmarks = [...persistedBookmarks, ...this.bookmarks].filter(
      (b, idx, arr) => arr.findIndex((x) => x.id === b.id) === idx
    );
    const media: Omit<MediaBlobRecord, 'createdAt'>[] = [];
    let webcamBlobId: string | undefined;
    let fixedScreenBlob: Blob | undefined;
    let assembledMime = this.screenMime;

    try {
      const stopped = await this.stopRecorders(true);
      await Promise.allSettled(Array.from(this.pendingChunkWrites));
      this.pendingChunkWrites.clear();
      this.releaseStreams();

      if (!stopped) throw new Error('Recording did not finish. Check recovery before discarding any data.');
      if (this.chunkWriteError) {
        throw this.chunkWriteError;
      }

      const assembledScreen = await assembleSessionChunks(this.sessionId, 'screen', this.screenMime);
      if (!assembledScreen?.blob.size) {
        throw new Error(
          'No video arrived before Stop. Check the selected source and record again after the picture appears.'
        );
      }
      assembledMime = assembledScreen.mimeType;
      fixedScreenBlob = assembledScreen.blob;

      // Probe true decoded duration first before patching EBML Segment Info once.
      // Exclude countdown / pause drift when WebM container PTS inflates beyond active elapsed time.
      const rawMeta = await probeVideoMetadata(assembledScreen.blob, true);
      const hasContainerInflation = drainingScreen || this.didPause || rawMeta.durationMs > finalElapsedMs + 1000;
      // Static tabs may emit no frames between the last change and Stop.
      // Keep that final still on the active recording clock, excluding pauses
      // and any time spent draining the encoder.
      const durationMs = hasContainerInflation
        ? finalElapsedMs
        : Math.max(finalElapsedMs, rawMeta.durationMs);
      const repaired = await fixWebmDuration(assembledScreen.blob, durationMs);
      fixedScreenBlob = repaired.blob;
      if (rawMeta.pictureUnconfirmed) {
        // Keep the original chunks (including any sound and camera track).
        // Encoder drain time must not become part of a later recovered edit.
        try { localStorage.setItem(SESSION_STOP_PREFIX + this.sessionId, String(finalElapsedMs)); }
        catch { /* Recovery can still use the saved container. */ }
        throw new Error(
          'No visible picture was detected. The recording may be black. Saved parts are in Projects. ' +
          'Download a backup or choose Recover there to keep the audio or a deliberately dark scene. ' +
          'For a new take, wait for the shared view or camera picture before stopping.'
        );
      }

      recordLastSessionDiagnostics({
        mode: this.mode,
        requestedPreset: this.requestedPreset,
        negotiatedWidth: negotiatedSnapshot.width ?? rawMeta.width,
        negotiatedHeight: negotiatedSnapshot.height ?? rawMeta.height,
        negotiatedFps: negotiatedSnapshot.frameRate,
        durationMs,
        chunkCount: this.screenChunkIdx,
        interrupted: false,
        recordedAt: Date.now(),
      });

      const idPrefix = this.mode === 'camera' ? 'media_cam_primary' : 'media_screen';
      const screenBlobId = `${idPrefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      media.push({ id: screenBlobId, blob: fixedScreenBlob, mimeType: assembledScreen.mimeType });

      if (this.mode === 'screen') {
        const assembledWebcam = await assembleSessionChunks(this.sessionId, 'webcam', this.webcamMime);
        if (assembledWebcam) {
          const camMeta = await probeVideoMetadata(assembledWebcam.blob, true);
          if (camMeta.pictureUnconfirmed) {
            this.captureWarning = 'The camera may be black. Your screen was saved. Check the inset before exporting and record again if needed.';
          }
          const camDurationMs = !drainingCamera && camMeta.durationMs > 200 ? camMeta.durationMs : durationMs;
          const { blob: fixedCamBlob } = await fixWebmDuration(assembledWebcam.blob, camDurationMs);
          webcamBlobId = `media_cam_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          media.push({ id: webcamBlobId, blob: fixedCamBlob, mimeType: assembledWebcam.mimeType });
        } else if (this.webcamRecorder) {
          this.captureWarning = 'No camera frames were saved. Your screen recording is available. Check the camera before another take.';
        }
      }

      const isCameraOnly = this.mode === 'camera';
      const telemetry = await pendingTelemetry;
      const isPortraitPrimary = rawMeta.height > rawMeta.width;
      const now = Date.now();
      const rawProject: Project = {
        id: `proj_${now}_${Math.random().toString(36).slice(2, 7)}`,
        title:
          customTitle ||
          `${isCameraOnly ? 'Camera Recording' : 'Demo Recording'} ${new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
        createdAt: now,
        updatedAt: now,
        media: {
          screenBlobId,
          webcamBlobId,
          captureSource: isCameraOnly ? 'camera' : 'screen',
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
        canvasStyle: {
          ...DEFAULT_CANVAS_STYLE,
          aspectRatio:
            this.preferredAspectRatio && this.preferredAspectRatio !== 'auto'
              ? this.preferredAspectRatio
              : isPortraitPrimary
              ? 'auto'
              : DEFAULT_CANVAS_STYLE.aspectRatio,
        },
        webcamConfig: {
          ...DEFAULT_WEBCAM_CONFIG,
          enabled: !isCameraOnly && Boolean(webcamBlobId) && this.defaultWebcamVisible,
        },
        audioConfig: { ...DEFAULT_AUDIO_CONFIG },
        chapters: mergedBookmarks
          .filter((b) => b.timeMs <= durationMs)
          .sort((a, b) => a.timeMs - b.timeMs),
        cursorConfig: isCameraOnly ? { ...DEFAULT_CURSOR_CONFIG, enabled: false } : undefined,
        telemetry:
          !isCameraOnly && telemetry && (telemetry.cursorEvents.length > 0 || telemetry.keyEvents.length > 0)
            ? telemetry
            : undefined,
      };

      const project = ensureProjectDefaults(rawProject);
      await saveRecordingTransaction(project, media, this.sessionId);
      clearSessionModeTag(this.sessionId);
      clearSessionBookmarksTag(this.sessionId);
      void requestPersistentStorageOnce();
      return project;
    } catch (err) {
      if (fixedScreenBlob) {
        const msg = err instanceof Error ? err.message : 'Failed to save recording locally.';
        throw new RecordingFinalizationError(msg, {
          recoverableBlob: fixedScreenBlob,
          recoverableMimeType: assembledMime,
        });
      }
      throw err;
    } finally {
      this.sessionLock?.release();
      this.sessionLock = null;
    }
  }

  private async stopRecorders(drain: boolean): Promise<boolean> {
    // Also silence the upstream sources of a mixed track while draining.
    if (drain && this.screenChunkIdx === 0) {
      for (const stream of [this.micStream, this.screenStream]) {
        for (const track of stream?.getAudioTracks() ?? []) track.enabled = false;
      }
    }
    const results = await Promise.all([
      this.screenRecorder ? finishChunkRecorder(this.screenRecorder, drain && !this.screenChunkIdx) : true,
      this.webcamRecorder ? finishChunkRecorder(this.webcamRecorder, drain && !this.webcamChunkIdx) : true,
    ]);
    return results.every(Boolean);
  }

  private releaseStreams(): void {
    while (this.trackCleanups.length > 0) {
      const fn = this.trackCleanups.pop();
      try {
        fn?.();
      } catch {
        // Ignore
      }
    }
    // Native inputs can also belong to the recording stream.
    const streams = [this.screenStream, this.webcamStream, this.micStream, this.mixedStream];
    const tracks = new Set(streams.flatMap((stream) => stream?.getTracks() ?? []));
    for (const track of tracks) track.stop();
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
 * Probes an assembled audio blob for real browser playability/decodability and duration.
 */
export async function probeAudioBlob(blob: Blob): Promise<{
  playable: boolean;
  durationMs: number;
}> {
  if (!blob || blob.size === 0) {
    return { playable: false, durationMs: 0 };
  }

  let elementDurationMs = 0;
  let elementPlayable = false;

  if (typeof document !== 'undefined') {
    const url = URL.createObjectURL(blob);
    const audio = document.createElement('audio');
    audio.preload = 'auto';
    audio.muted = true;
    audio.src = url;
    try {
      elementPlayable = await new Promise<boolean>((resolve) => {
        let settled = false;
        const done = (ok: boolean) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          audio.removeEventListener('loadeddata', onReady);
          audio.removeEventListener('canplay', onReady);
          audio.removeEventListener('loadedmetadata', onMeta);
          audio.removeEventListener('error', onError);
          resolve(ok);
        };
        const onReady = () => done(true);
        const onMeta = () => {
          if (audio.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
            done(true);
          }
        };
        const onError = () => done(false);
        const timer = setTimeout(() => {
          done(audio.readyState >= HTMLMediaElement.HAVE_METADATA);
        }, 2500);
        audio.addEventListener('loadeddata', onReady);
        audio.addEventListener('canplay', onReady);
        audio.addEventListener('loadedmetadata', onMeta);
        audio.addEventListener('error', onError);
      });

      if (elementPlayable) {
        if (!Number.isFinite(audio.duration) || audio.duration <= 0) {
          audio.currentTime = 1e7;
          await new Promise<void>((resolve) => {
            const finish = () => {
              audio.removeEventListener('seeked', finish);
              resolve();
            };
            audio.addEventListener('seeked', finish, { once: true });
            setTimeout(finish, 800);
          });
        }
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          elementDurationMs = Math.round(audio.duration * 1000);
        }
      }
    } finally {
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
    }
  }

  if (elementPlayable && elementDurationMs > 0) {
    return { playable: true, durationMs: elementDurationMs };
  }

  // Verify or rescue duration via AudioContext.decodeAudioData (also catches corrupt containers)
  if (typeof AudioContext !== 'undefined') {
    const audioCtx = new AudioContext();
    try {
      const buf = await blob.slice(0, Math.min(blob.size, 32 * 1024 * 1024)).arrayBuffer();
      const decoded = await audioCtx.decodeAudioData(buf);
      if (decoded.length > 0 && decoded.sampleRate > 0) {
        return {
          playable: true,
          durationMs: Math.round((decoded.length / decoded.sampleRate) * 1000),
        };
      }
    } catch {
      return { playable: elementPlayable, durationMs: elementDurationMs };
    } finally {
      await audioCtx.close().catch(() => {});
    }
  }

  return { playable: elementPlayable, durationMs: elementDurationMs };
}

async function assemblePlayableAudioChunks(
  sessionId: string,
  fallbackMimeType: string,
  fallbackDurationMs?: number
): Promise<{ blob: Blob; mimeType: string; durationMs: number } | null> {
  const assembled = await assembleSessionChunks(sessionId, 'audio', fallbackMimeType);
  if (!assembled || assembled.blob.size === 0) return null;

  let probe = await probeAudioBlob(assembled.blob);
  let validBlob = assembled.blob;

  // Handle incomplete or corrupt trailing chunk after sudden browser/tab termination
  if (!probe.playable && assembled.chunkBlobs.length > 1) {
    const trimmed = new Blob(assembled.chunkBlobs.slice(0, -1), { type: assembled.mimeType });
    const trimmedProbe = await probeAudioBlob(trimmed);
    if (trimmedProbe.playable) {
      validBlob = trimmed;
      probe = trimmedProbe;
    }
  }

  if (!probe.playable || validBlob.size === 0) {
    return null;
  }

  const durationMs =
    probe.durationMs > 200
      ? probe.durationMs
      : Math.max(250, Math.round(fallbackDurationMs ?? 1000));
  return { blob: validBlob, mimeType: assembled.mimeType, durationMs };
}

/**
 * Reassembles persisted chunks from an interrupted recording tab/crash into a playable Project.
 * Supports screen, camera, and voice-only ('audio') sessions.
 */
export async function recoverOrphanedRecordingSession(
  sessionId: string,
  confirmDarkRecording?: () => boolean,
): Promise<Project | null> {
  if (await isRecordingSessionActive(sessionId)) {
    throw new Error('This recording session is still active in another tab.');
  }

  const assembledScreen = await assembleSessionChunks(sessionId, 'screen', 'video/webm');
  if (!assembledScreen || assembledScreen.blob.size === 0) {
    const audioMeta = readAudioSessionMeta(sessionId);
    const recoveredAudio = await assemblePlayableAudioChunks(
      sessionId,
      audioMeta?.mimeType || 'audio/webm',
      audioMeta?.durationMs
    );
    // An unavailable decoder or incomplete track is not consent to discard.
    if (!recoveredAudio) return null;

    const now = Date.now();
    const audioBlobId = `media_audio_recovered_${now}_${Math.random().toString(36).slice(2, 7)}`;
    const project = ensureProjectDefaults({
      id: `proj_rec_${now}_${Math.random().toString(36).slice(2, 7)}`,
      title: `Recovered Voice Recording ${new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
      createdAt: now,
      updatedAt: now,
      media: {
        screenBlobId: audioBlobId,
        captureSource: 'audio',
        width: 1280,
        height: 720,
        durationMs: recoveredAudio.durationMs,
        hasAudio: true,
        mimeType: recoveredAudio.mimeType,
      },
      clips: [
        {
          id: `clip_${Math.random().toString(36).slice(2, 9)}`,
          sourceStartMs: 0,
          sourceEndMs: recoveredAudio.durationMs,
          speed: 1,
        },
      ],
      zoomSegments: [],
      canvasStyle: { ...DEFAULT_CANVAS_STYLE },
      webcamConfig: { ...DEFAULT_WEBCAM_CONFIG, enabled: false },
      audioConfig: { ...DEFAULT_AUDIO_CONFIG },
      cursorConfig: { ...DEFAULT_CURSOR_CONFIG, enabled: false },
    });
    await saveRecordingTransaction(project, [{ id: audioBlobId, blob: recoveredAudio.blob, mimeType: recoveredAudio.mimeType }], sessionId);
    clearSessionModeTag(sessionId);
    clearSessionBookmarksTag(sessionId);
    clearAudioSessionMetaTag(sessionId);
    void requestPersistentStorageOnce();
    return project;
  }

  const media: Omit<MediaBlobRecord, 'createdAt'>[] = [];
  let webcamBlobId: string | undefined;

  const probe = await probeVideoMetadata(assembledScreen.blob);
  if (!probe.hasVideoTrack) return null;
  let stoppedAtMs = 0;
  try { stoppedAtMs = Number(localStorage.getItem(SESSION_STOP_PREFIX + sessionId)); }
  catch { /* Fall back to container timing. */ }
  const stopMs = Number.isSafeInteger(stoppedAtMs) && stoppedAtMs > 0 ? stoppedAtMs : undefined;
  const estDurationMs = stopMs ?? (probe.durationMs > 0 ? probe.durationMs : 4000);
  const { blob: fixedScreen } = await fixWebmDuration(assembledScreen.blob, estDurationMs);
  const finalMeta = await probeVideoMetadata(fixedScreen, true);
  if (finalMeta.pictureUnconfirmed && !confirmDarkRecording?.()) {
    throw new Error('Recovery cancelled. Your saved parts are still in Projects.');
  }
  const durationMs = stopMs ?? (finalMeta.durationMs > 0 ? finalMeta.durationMs : estDurationMs);

  const screenBlobId = `media_recovered_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  media.push({ id: screenBlobId, blob: fixedScreen, mimeType: assembledScreen.mimeType });

  const assembledWebcam = await assembleSessionChunks(sessionId, 'webcam', 'video/webm');
  if (assembledWebcam && assembledWebcam.blob.size > 0) {
    const { blob: fixedCam } = await fixWebmDuration(assembledWebcam.blob, durationMs);
    await probeVideoMetadata(fixedCam, true);
    webcamBlobId = `media_cam_recovered_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    media.push({ id: webcamBlobId, blob: fixedCam, mimeType: assembledWebcam.mimeType });
  }

  const recoveredMode = readSessionMode(sessionId);
  const recoveredBookmarks = readSessionBookmarks(sessionId);
  const isCameraOnly = recoveredMode === 'camera';
  const isPortraitRecovered = (finalMeta.height || 1080) > (finalMeta.width || 1920);
  const now = Date.now();
  const project = ensureProjectDefaults({
    id: `proj_rec_${now}_${Math.random().toString(36).slice(2, 7)}`,
    title: `Recovered ${isCameraOnly ? 'Camera ' : ''}Recording ${new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
    createdAt: now,
    updatedAt: now,
    media: {
      screenBlobId,
      webcamBlobId: isCameraOnly ? undefined : webcamBlobId,
      captureSource: isCameraOnly ? 'camera' : 'screen',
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
    canvasStyle: {
      ...DEFAULT_CANVAS_STYLE,
      aspectRatio: isPortraitRecovered ? 'auto' : DEFAULT_CANVAS_STYLE.aspectRatio,
    },
    webcamConfig: {
      ...DEFAULT_WEBCAM_CONFIG,
      enabled: !isCameraOnly && Boolean(webcamBlobId),
    },
    audioConfig: { ...DEFAULT_AUDIO_CONFIG },
    chapters: recoveredBookmarks
      .filter((b) => b.timeMs <= durationMs)
      .sort((a, b) => a.timeMs - b.timeMs),
    cursorConfig: isCameraOnly ? { ...DEFAULT_CURSOR_CONFIG, enabled: false } : undefined,
  });

  await saveRecordingTransaction(project, media, sessionId);
  clearSessionModeTag(sessionId);
  clearSessionBookmarksTag(sessionId);
  clearAudioSessionMetaTag(sessionId);
  void requestPersistentStorageOnce();
  return project;
}

export async function saveVoiceNote(
  project: Project,
  blobId: string,
  note: { sessionId: string; blob: Blob; mimeType: string },
  expectedUpdatedAt?: number
): Promise<void> {
  await saveRecordingTransaction(project, [{ id: blobId, blob: note.blob, mimeType: note.mimeType }],
    note.sessionId, expectedUpdatedAt);
  clearSessionModeTag(note.sessionId);
  clearAudioSessionMetaTag(note.sessionId);
}

export async function createStandaloneVoiceProject(opts: {
  sessionId: string;
  blob: Blob;
  mimeType: string;
  durationMs: number;
  title?: string;
}): Promise<Project> {
  const now = Date.now();
  const audioBlobId = `media_audio_${now}_${Math.random().toString(36).slice(2, 7)}`;
  const project = ensureProjectDefaults({
    id: `proj_${now}_${Math.random().toString(36).slice(2, 7)}`,
    title:
      opts.title?.trim() ||
      `Voice Recording ${new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
    createdAt: now,
    updatedAt: now,
    media: {
      screenBlobId: audioBlobId,
      captureSource: 'audio',
      width: 1280,
      height: 720,
      durationMs: Math.max(250, Math.round(opts.durationMs)),
      hasAudio: true,
      mimeType: opts.mimeType,
    },
    clips: [
      {
        id: `clip_${Math.random().toString(36).slice(2, 9)}`,
        sourceStartMs: 0,
        sourceEndMs: Math.max(250, Math.round(opts.durationMs)),
        speed: 1,
      },
    ],
    zoomSegments: [],
    canvasStyle: { ...DEFAULT_CANVAS_STYLE },
    webcamConfig: { ...DEFAULT_WEBCAM_CONFIG, enabled: false },
    audioConfig: { ...DEFAULT_AUDIO_CONFIG },
    cursorConfig: { ...DEFAULT_CURSOR_CONFIG, enabled: false },
  });
  await saveVoiceNote(project, audioBlobId, opts);
  void requestPersistentStorageOnce();
  return project;
}

/**
 * Pure microphone-only audio session for narration & voiceover notes with durable IndexedDB chunk recovery.
 */
export class StudioAudioRecorderSession {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private sessionId = '';
  private chunkIndex = 0;
  private persistedBytes = 0;
  private pendingChunkWrites = new Set<Promise<void>>();
  private writeQueue: Promise<void> = Promise.resolve();
  private chunkWriteError: Error | null = null;
  private sessionLock: RecordingSessionLock | null = null;
  private mimeType = 'audio/webm';
  private startTimestamp = 0;
  private startedAtWall = 0;
  private accumulatedMs = 0;
  private pauseStartedAt = 0;
  private pausedAccumulatedMs = 0;
  private isPaused = false;
  private micMuted = false;
  private isAborted = false;
  private trackCleanup: (() => void) | null = null;
  private onTrackLost?: () => void;
  private onStorageError?: (err: Error) => void;
  private onRecorderError?: (err: Error) => void;

  getSessionId(): string {
    return this.sessionId;
  }

  getAudioMonitorStream(): MediaStream | null {
    return this.stream;
  }

  setMicMuted(muted: boolean): boolean {
    const tracks = this.stream?.getAudioTracks() ?? [];
    if (tracks.length === 0) return false;
    this.micMuted = Boolean(muted);
    for (const t of tracks) {
      t.enabled = !this.micMuted;
    }
    return this.micMuted;
  }

  isMicMuted(): boolean {
    return this.micMuted;
  }

  getElapsedMs(): number {
    if (this.startTimestamp === 0) return this.accumulatedMs;
    if (this.isPaused) return this.accumulatedMs;
    return this.accumulatedMs + (performance.now() - this.startTimestamp);
  }

  getPausedMs(): number {
    if (this.isPaused && this.pauseStartedAt > 0) {
      return this.pausedAccumulatedMs + (performance.now() - this.pauseStartedAt);
    }
    return this.pausedAccumulatedMs;
  }

  getStorageProgress(): RecordingStorageProgress {
    const activeSec = Math.max(0.5, this.getElapsedMs() / 1000);
    return {
      persistedBytes: this.persistedBytes,
      estimatedBytesPerSec: this.persistedBytes > 0 ? this.persistedBytes / activeSec : 0,
      chunkCount: this.chunkIndex,
      hasWriteError: Boolean(this.chunkWriteError),
    };
  }

  flushChunkRequest(): void {
    try {
      if (this.recorder?.state === 'recording') this.recorder.requestData();
    } catch {
      // Ignore
    }
  }

  async prepare(
    opts: {
      micDeviceId?: string;
      echoCancellation: boolean;
      noiseSuppression: boolean;
    },
    onTrackLost?: () => void,
    onStorageError?: (err: Error) => void,
    onRecorderError?: (err: Error) => void
  ): Promise<void> {
    this.isAborted = false;
    this.micMuted = false;
    this.onTrackLost = onTrackLost;
    this.onStorageError = onStorageError;
    this.onRecorderError = onRecorderError;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: opts.micDeviceId ? { exact: opts.micDeviceId } : undefined,
          echoCancellation: opts.echoCancellation,
          noiseSuppression: opts.noiseSuppression,
          autoGainControl: true,
        },
        video: false,
      });
    } catch (err) {
      if (opts.micDeviceId) {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: opts.echoCancellation,
            noiseSuppression: opts.noiseSuppression,
            autoGainControl: true,
          },
          video: false,
        });
      } else {
        throw err;
      }
    }
    if (this.isAborted) {
      this.releaseStreams();
      throw new DOMException('Recording cancelled.', 'AbortError');
    }
    const track = this.stream.getAudioTracks()[0];
    if (track) {
      const endedHandler = () => {
        if (this.recorder?.state === 'recording' || this.recorder?.state === 'paused') {
          this.onTrackLost?.();
        }
      };
      track.addEventListener('ended', endedHandler);
      this.trackCleanup = () => track.removeEventListener('ended', endedHandler);
    }
  }

  private enqueueChunk(blob: Blob): void {
    if (!this.sessionId || blob.size === 0 || this.chunkWriteError) return;
    const idx = this.chunkIndex++;
    this.persistedBytes += blob.size;
    const sid = this.sessionId;
    const elapsed = Math.round(this.getElapsedMs());
    persistAudioSessionMeta(sid, {
      durationMs: elapsed,
      mimeType: this.mimeType,
      startedAt: this.startedAtWall,
    });

    const p = this.writeQueue
      .then(() => appendRecordingChunk(sid, 'audio', idx, blob))
      .catch((err) => {
        const error = err instanceof Error ? err : new Error('Failed to persist audio chunk.');
        if (!this.chunkWriteError) {
          this.chunkWriteError = error;
          this.onStorageError?.(error);
        }
      })
      .finally(() => {
        this.pendingChunkWrites.delete(p);
      });
    this.writeQueue = p;
    this.pendingChunkWrites.add(p);
  }

  start(): void {
    if (!this.stream) throw new Error('Microphone stream is not prepared.');
    const mimeType = pickSupportedAudioMimeType();
    this.sessionId = `rec_audio_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    this.chunkIndex = 0;
    this.persistedBytes = 0;
    this.pendingChunkWrites.clear();
    this.writeQueue = Promise.resolve();
    this.chunkWriteError = null;
    this.startedAtWall = Date.now();
    this.accumulatedMs = 0;
    this.pauseStartedAt = 0;
    this.pausedAccumulatedMs = 0;
    this.startTimestamp = performance.now();
    this.isPaused = false;

    this.sessionLock = acquireRecordingSessionLock(this.sessionId);
    persistSessionMode(this.sessionId, 'audio');

    this.recorder = new MediaRecorder(this.stream, {
      mimeType: MediaRecorder.isTypeSupported(mimeType) ? mimeType : undefined,
      audioBitsPerSecond: 128_000,
    });
    this.mimeType = this.recorder.mimeType || mimeType;
    persistAudioSessionMeta(this.sessionId, {
      durationMs: 0,
      mimeType: this.mimeType,
      startedAt: this.startedAtWall,
    });

    this.recorder.ondataavailable = (e) => {
      if (e.data.size > 0) this.enqueueChunk(e.data);
    };
    const recorder = this.recorder;
    recorder.addEventListener('stop', () => stoppedRecorders.add(recorder), { once: true });
    this.recorder.onerror = (ev) => {
      const err = (ev as { error?: DOMException }).error;
      this.onRecorderError?.(
        err instanceof Error ? err : new Error('Microphone recorder encountered an encoding error.')
      );
    };
    this.recorder.start(500);
  }

  pause(): void {
    if (this.isPaused || !this.recorder || this.recorder.state !== 'recording') return;
    this.accumulatedMs += performance.now() - this.startTimestamp;
    this.pauseStartedAt = performance.now();
    this.isPaused = true;
    this.recorder.pause();
    if (this.sessionId) {
      persistAudioSessionMeta(this.sessionId, {
        durationMs: Math.round(this.accumulatedMs),
        mimeType: this.mimeType,
        startedAt: this.startedAtWall,
      });
    }
  }

  resume(): void {
    if (!this.isPaused || !this.recorder || this.recorder.state !== 'paused') return;
    if (this.pauseStartedAt > 0) {
      this.pausedAccumulatedMs += performance.now() - this.pauseStartedAt;
      this.pauseStartedAt = 0;
    }
    this.startTimestamp = performance.now();
    this.isPaused = false;
    this.recorder.resume();
  }

  async stop(): Promise<{ sessionId: string; blob: Blob; mimeType: string; durationMs: number }> {
    const trackedDurationMs = Math.max(250, Math.round(this.getElapsedMs()));
    const rec = this.recorder;
    const stopped = rec && await finishChunkRecorder(rec, false);
    this.releaseStreams();
    await Promise.allSettled(Array.from(this.pendingChunkWrites));
    this.pendingChunkWrites.clear();

    const sid = this.sessionId;
    try {
      if (!sid) {
        throw new Error('No audio recording session was started.');
      }
      if (!stopped) throw new Error('Microphone recording did not finish. Check Projects for saved parts.');
      if (this.chunkWriteError) {
        throw new Error('Could not save all microphone audio. Recording stopped. Check Projects for any saved parts.');
      }
      const assembled = await assemblePlayableAudioChunks(sid, this.mimeType, trackedDurationMs);
      if (!assembled) {
        throw new Error('No playable microphone audio data was recorded.');
      }
      const durationMs =
        Math.abs(assembled.durationMs - trackedDurationMs) > 1500
          ? trackedDurationMs
          : assembled.durationMs;
      // Stopping returns an editable note, not a persisted project. Keep its
      // chunks for reload/recovery until Open in Studio or Attach commits.
      void requestPersistentStorageOnce();
      return { sessionId: sid, blob: assembled.blob, mimeType: assembled.mimeType, durationMs };
    } finally {
      this.sessionLock?.release();
      this.sessionLock = null;
    }
  }

  async preserveForRecovery(): Promise<void> {
    if (this.recorder) await finishChunkRecorder(this.recorder, false);
    this.releaseStreams();
    await Promise.allSettled(Array.from(this.pendingChunkWrites));
    this.pendingChunkWrites.clear();
    this.sessionLock?.release();
    this.sessionLock = null;
  }

  discard(): void {
    this.isAborted = true;
    try {
      if (this.recorder && this.recorder.state !== 'inactive') {
        this.recorder.stop();
      }
    } catch {
      // Ignore
    }
    this.releaseStreams();
    const sid = this.sessionId;
    this.sessionId = '';
    const pending = Array.from(this.pendingChunkWrites);
    this.pendingChunkWrites.clear();
    this.sessionLock?.release();
    this.sessionLock = null;
    if (sid) {
      clearSessionModeTag(sid);
      clearAudioSessionMetaTag(sid);
      void Promise.allSettled(pending).then(() =>
        clearSessionChunks(sid, { force: true }).catch(() => {})
      );
    }
  }

  private releaseStreams(): void {
    try {
      this.trackCleanup?.();
    } catch {
      // Ignore
    }
    this.trackCleanup = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.recorder = null;
  }
}
