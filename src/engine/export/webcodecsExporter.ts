import {
  ArrayBufferTarget,
  FileSystemWritableFileStreamTarget,
  Muxer,
  StreamTarget,
} from 'mp4-muxer';
import type { ExportFps, ExportResolution, ExportSettings, Project } from '../../types/project';
import { projectExpectsAudio, renderDeterministicExportAudio } from '../audio/audioProcessor';
import { renderFrame } from '../compositor/renderFrame';
import { getCanvasDimensions, mapTimelineToSource } from '../compositor/timelineMath';
import { acquireScreenWakeLock, createBackgroundClock } from './exportClock';
import { loadExportMediaAssets, type LoadedExportMediaAssets } from './exportMediaAssets';
import { findSupportedMp4AudioCodec, type Mp4AudioCodecSupport } from './audioCodecSupport';
export { findSupportedMp4AudioCodec, type Mp4AudioCodecSupport };
import { normalizeAvcConfig } from './avcConfig';
import { sanitizeExportFilename } from './filenameUtils';
import {
  applyNonDestructiveExportOverrides,
  resolveExportRange,
  resolveOutputDimensions,
  resolvePreferredH264CodecsForOutput,
  resolveVideoBitrateBps,
  type ExportDiagnostics,
} from './exportConfig';
import { validateCompletedOutput, type OutputValidationResult } from './outputValidator';

export interface ExportProgress {
  phase: 'preparing' | 'encoding' | 'audio' | 'muxing' | 'validating';
  currentFrame: number;
  totalFrames: number;
  percent: number;
  elapsedMs: number;
  etaMs: number;
  speedMultiplier?: number;
}

export interface ExportResult {
  blob: Blob;
  filename: string;
  extension: 'mp4' | 'webm';
  durationMs: number;
  elapsedMs: number;
  width?: number;
  height?: number;
  fps?: number;
  streamedToDisk?: boolean;
  hasAudioTrack?: boolean;
  audioCodec?: 'aac' | 'opus';
  audioOmittedReason?: string;
  diagnostics?: ExportDiagnostics;
  validation?: OutputValidationResult;
  cleanup?: () => Promise<void>;
}

const activeOpfsTempNames = new Set<string>();
const opfsLockReleasers = new Map<string, () => void>();
const STALE_OPFS_TEMP_MAX_AGE_MS = 30 * 60 * 1000;

function acquireOpfsCrossTabLock(tempName: string): void {
  if (opfsLockReleasers.has(tempName)) return;
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (!locks || typeof locks.request !== 'function') return;
  let released = false;
  let releaseFn: (() => void) | null = null;
  const release = () => {
    released = true;
    releaseFn?.();
    releaseFn = null;
  };
  opfsLockReleasers.set(tempName, release);
  void locks
    .request(`framely_opfs_${tempName}`, { mode: 'exclusive' }, () => {
      if (released) return Promise.resolve();
      return new Promise<void>((resolve) => {
        releaseFn = resolve;
      });
    })
    .catch(() => {});
}

function releaseOpfsTempLock(tempName: string): void {
  activeOpfsTempNames.delete(tempName);
  const rel = opfsLockReleasers.get(tempName);
  if (rel) {
    opfsLockReleasers.delete(tempName);
    rel();
  }
}

async function isOpfsFileLockedCrossTab(tempName: string): Promise<boolean> {
  if (activeOpfsTempNames.has(tempName)) return true;
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (!locks || typeof locks.request !== 'function') return false;
  try {
    const acquired = await locks.request(
      `framely_opfs_${tempName}`,
      { mode: 'exclusive', ifAvailable: true },
      (lock) => Boolean(lock)
    );
    return !acquired;
  } catch {
    return false;
  }
}

export async function pruneStaleOpfsTempFiles(
  opfsRoot: FileSystemDirectoryHandle,
  maxAgeMs = STALE_OPFS_TEMP_MAX_AGE_MS,
  isLocked: (name: string) => Promise<boolean> = isOpfsFileLockedCrossTab
): Promise<void> {
  const entriesFn = (
    opfsRoot as unknown as {
      entries?: () => AsyncIterable<[string, FileSystemHandle]>;
    }
  ).entries;
  if (typeof entriesFn !== 'function') return;
  const now = Date.now();
  try {
    for await (const [name] of entriesFn.call(opfsRoot)) {
      if (activeOpfsTempNames.has(name)) continue;
      const match = /^framely_stream_(\d+)(?:_[a-z0-9]+)?\.mp4$/i.exec(name);
      if (!match) continue;
      const createdAt = Number(match[1]);
      if (Number.isFinite(createdAt) && now - createdAt >= maxAgeMs) {
        if (await isLocked(name)) continue;
        await opfsRoot.removeEntry(name).catch(() => {});
      }
    }
  } catch {
    // Ignore enumeration errors on restricted OPFS implementations
  }
}

export async function createDeferredOpfsBlobResult(
  opfsRoot: FileSystemDirectoryHandle,
  tempName: string
): Promise<{ blob: Blob; cleanup: () => Promise<void> }> {
  const handle = await opfsRoot.getFileHandle(tempName);
  const file = await handle.getFile();
  if (file.size === 0) {
    throw new Error('Export produced an empty MP4 file.');
  }
  // Keep a disk-backed File/Blob slice rather than loading the entire OPFS file into JS heap
  const opfsBlob =
    file.type === 'video/mp4' ? file : file.slice(0, file.size, 'video/mp4');
  const cleanup = async () => {
    releaseOpfsTempLock(tempName);
    await opfsRoot.removeEntry(tempName).catch(() => {});
  };
  return { blob: opfsBlob, cleanup };
}

export function getPreferredH264Codecs(resolution: ExportResolution, fps: ExportFps): string[] {
  return resolvePreferredH264CodecsForOutput(resolution, fps);
}

export function getBitrateForSettings(settings: ExportSettings): number {
  return resolveVideoBitrateBps(settings, 'mp4');
}

export function getWebmBitrateForSettings(settings: ExportSettings): number {
  return resolveVideoBitrateBps(settings, 'webm');
}

export function estimateExportBytes(
  durationMs: number,
  settings: ExportSettings,
  hasAudio = true
): number {
  const totalBps = getBitrateForSettings(settings) + (hasAudio ? 192_000 : 0);
  return Math.max(1024, Math.round((totalBps / 8) * Math.max(0.25, durationMs / 1000)));
}

export interface ExportSizeEstimateRange {
  lowBytes: number;
  highBytes: number;
  targetBps: number;
  hasAudio: boolean;
  container: 'mp4' | 'webm';
}

/**
 * Estimates an honest approximate file-size range reflecting browser VBR behavior:
 * clean static UI recordings compress to ~20-30% of target bitrate, while high-motion
 * or noisy scenes approach target bitrate + muxed audio budget.
 */
export function estimateExportSizeRange(
  durationMs: number,
  settings: ExportSettings,
  hasAudio = true,
  container: 'mp4' | 'webm' = 'mp4'
): ExportSizeEstimateRange {
  const durationSec = Math.max(0.25, durationMs / 1000);
  const videoBps =
    container === 'webm' ? getWebmBitrateForSettings(settings) : getBitrateForSettings(settings);
  const audioBps = hasAudio ? (container === 'webm' ? 128_000 : 192_000) : 0;
  const lowFactor = container === 'webm' ? 0.22 : 0.2;
  const highFactor = container === 'webm' ? 0.88 : 0.98;
  const lowBytes = Math.max(
    1024,
    Math.round(((videoBps * lowFactor + audioBps) / 8) * durationSec)
  );
  const highBytes = Math.max(
    lowBytes,
    Math.round(((videoBps * highFactor + audioBps) / 8) * durationSec)
  );
  return {
    lowBytes,
    highBytes,
    targetBps: videoBps + audioBps,
    hasAudio,
    container,
  };
}

export async function findSupportedH264Codec(
  width: number,
  height: number,
  bitrate: number,
  fps: ExportFps,
  resolution: ExportResolution
): Promise<string | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }
  const evenW = Math.max(2, Math.floor(width / 2) * 2);
  const evenH = Math.max(2, Math.floor(height / 2) * 2);
  const candidates = getPreferredH264Codecs(resolution, fps);

  for (const codec of candidates) {
    for (const hardwareAcceleration of ['prefer-hardware', 'no-preference'] as const) {
      try {
        const res = await VideoEncoder.isConfigSupported({
          codec,
          width: evenW,
          height: evenH,
          bitrate,
          framerate: fps,
          hardwareAcceleration,
        });
        if (res.supported) return codec;
      } catch {
        // Try next config
      }
    }
  }
  return null;
}

export async function isWebCodecsSupported(
  resolution: ExportResolution = '1080p',
  fps: ExportFps = 60
): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return false;
  }
  const dims = getCanvasDimensions('16:9', 1920, 1080, resolution);
  const bitrate = getBitrateForSettings({ resolution, fps, quality: 'high' });
  const codec = await findSupportedH264Codec(dims.width, dims.height, bitrate, fps, resolution);
  return codec !== null;
}

const consecutiveSeekTimeouts = new WeakMap<HTMLVideoElement, number>();

async function seekVideoTo(
  video: HTMLVideoElement,
  targetSec: number,
  skipThresholdSec = 0.002
): Promise<number> {
  const maxSec =
    Number.isFinite(video.duration) && video.duration > 0.05
      ? Math.max(0, video.duration - 0.03)
      : Math.max(0, targetSec);
  const clamped = Math.max(0, Math.min(targetSec, maxSec));

  if (Math.abs(video.currentTime - clamped) < skipThresholdSec) {
    if (video.readyState >= 2) return clamped;
    await new Promise<void>((resolve) => {
      let done = false;
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          video.removeEventListener('canplay', onReady);
          resolve();
        }
      }, 250);
      const onReady = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        video.removeEventListener('canplay', onReady);
        resolve();
      };
      video.addEventListener('canplay', onReady);
    });
    return clamped;
  }

  const prevTimeouts = consecutiveSeekTimeouts.get(video) ?? 0;
  const timeoutMs = prevTimeouts >= 2 ? 75 : 300;

  await new Promise<void>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        consecutiveSeekTimeouts.set(video, prevTimeouts + 1);
        video.removeEventListener('seeked', finish);
        resolve();
      }
    }, timeoutMs);
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      consecutiveSeekTimeouts.set(video, 0);
      video.removeEventListener('seeked', finish);
      resolve();
    };
    video.addEventListener('seeked', finish);
    video.currentTime = clamped;
  });
  return clamped;
}

export async function exportWithWebCodecs(
  project: Project,
  settings: ExportSettings,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal
): Promise<ExportResult> {
  const startWallMs = performance.now();
  const effectiveProject = applyNonDestructiveExportOverrides(project, settings);
  const rawDims = resolveOutputDimensions(effectiveProject, settings);
  const width = Math.max(2, Math.floor(rawDims.width / 2) * 2);
  const height = Math.max(2, Math.floor(rawDims.height / 2) * 2);

  const fps = settings.fps;
  const bitrate = getBitrateForSettings(settings);

  const codec = await findSupportedH264Codec(
    width,
    height,
    bitrate,
    fps,
    settings.resolution
  );
  if (!codec) {
    throw new Error('WebCodecs H.264 configuration is not supported in this browser.');
  }

  const resolvedRange = resolveExportRange(effectiveProject, settings.range, fps);
  const rangeStartMs = resolvedRange.startMs;
  const editedDurationMs = resolvedRange.durationMs;
  const totalFrames = Math.max(1, Math.ceil((editedDurationMs / 1000) * fps));

  onProgress({
    phase: 'preparing',
    currentFrame: 0,
    totalFrames,
    percent: 0,
    elapsedMs: 0,
    etaMs: -1,
  });

  let mediaAssets: LoadedExportMediaAssets | null = null;
  let usedSegmentation = false;
  const clock = createBackgroundClock();
  const wakeLock = await acquireScreenWakeLock();
  let opfsTempName: string | null = null;
  let opfsRoot: FileSystemDirectoryHandle | null = null;
  let opfsWritable: FileSystemWritableFileStream | null = null;
  const directWritable = settings.directWritableStream ?? null;
  let directCompleted = false;

  try {
    mediaAssets = await loadExportMediaAssets(effectiveProject, signal);
    const { videoMap, webcamVideo, customBgImg, brandLogoImg } = mediaAssets;
    const primaryVideo = videoMap.get(effectiveProject.media.screenBlobId) ?? null;
    if (!primaryVideo && effectiveProject.media.captureSource !== 'audio') {
      throw new Error('Source screen recording not found in IndexedDB.');
    }

    // Prepare deterministic audio mix (voice enhance + voiceovers + ducked music)
    const targetSampleRate = 48000;
    let mixedAudio: { left: Float32Array; right: Float32Array; totalSamples: number } | null = null;
    const audioCodecSpec = await findSupportedMp4AudioCodec(targetSampleRate, 2);
    let encodeAudio = false;
    let audioOmittedReason: string | undefined;

    if (audioCodecSpec) {
      try {
        mixedAudio = await renderDeterministicExportAudio(effectiveProject, {
          range:
            resolvedRange.mode === 'full'
              ? undefined
              : { startMs: resolvedRange.startMs, endMs: resolvedRange.endMs },
        });
        if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
        encodeAudio = mixedAudio !== null;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        encodeAudio = false;
        audioOmittedReason = 'Audio mixing failed for this clip.';
      }
    } else if (projectExpectsAudio(effectiveProject)) {
      if (!settings.allowSilentFallback) {
        throw new Error(
          'This browser cannot encode MP4 audio (neither AAC nor Opus WebCodecs AudioEncoder is available). Allow video-only MP4 export or switch to WebM fallback to preserve audio.'
        );
      }
      audioOmittedReason =
        'Browser lacks WebCodecs AAC and Opus encoders; audio track was omitted by request.';
    }

    const canvas =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(width, height)
        : Object.assign(document.createElement('canvas'), { width, height });
    const ctx = canvas.getContext('2d') as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D
      | null;

    if (!ctx) throw new Error('Unable to create 2D canvas context for export.');

    const buildVideoEncoderConfig = async (
      hwAccel: 'prefer-hardware' | 'prefer-software' | 'no-preference',
      activeCodec = codec
    ): Promise<VideoEncoderConfig> => {
      const fullConfig: VideoEncoderConfig = {
        codec: activeCodec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration: hwAccel,
        latencyMode: 'quality',
        bitrateMode: 'variable',
      };
      try {
        const check = await VideoEncoder.isConfigSupported(fullConfig);
        if (check.supported) return fullConfig;
      } catch {
        // Fallback below
      }
      return {
        codec: activeCodec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration: hwAccel,
      };
    };

    const outFilename = sanitizeExportFilename(
      settings.outputFilename?.trim() || project.title,
      'mp4'
    );

    const estBytes = estimateExportBytes(editedDurationMs, settings, encodeAudio);
    const wantStreaming = Boolean(settings.streamToDisk || estBytes > 150 * 1024 * 1024);

    let opfsWriteChain: Promise<void> = Promise.resolve();
    let opfsWriteError: Error | null = null;
    let opfsBytesWritten = false;

    if (!directWritable && wantStreaming && typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
      try {
        opfsRoot = await navigator.storage.getDirectory();
        await pruneStaleOpfsTempFiles(opfsRoot);
        opfsTempName = `framely_stream_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.mp4`;
        activeOpfsTempNames.add(opfsTempName);
        acquireOpfsCrossTabLock(opfsTempName);
        const handle = await opfsRoot.getFileHandle(opfsTempName, { create: true });
        opfsWritable = await handle.createWritable();
      } catch (opfsInitErr) {
        if (opfsTempName) {
          releaseOpfsTempLock(opfsTempName);
          await opfsRoot?.removeEntry(opfsTempName).catch(() => {});
        }
        opfsTempName = null;
        opfsRoot = null;
        opfsWritable = null;
        if (estBytes > 150 * 1024 * 1024) {
          throw new Error(
            opfsInitErr instanceof Error && opfsInitErr.name === 'QuotaExceededError'
              ? 'Not enough browser storage space for this large MP4 export (>150 MB). Free disk space or use Stream directly to disk.'
              : 'Origin-Private storage could not open a temporary file for this large MP4 export (>150 MB).'
          );
        }
      }
    }

    const createAttemptMuxer = () => {
      if (directWritable) {
        return new Muxer({
          target: new FileSystemWritableFileStreamTarget(directWritable),
          video: { codec: 'avc', width, height },
          audio:
            encodeAudio && audioCodecSpec
              ? { codec: audioCodecSpec.muxerCodec, numberOfChannels: 2, sampleRate: targetSampleRate }
              : undefined,
          fastStart: false,
          firstTimestampBehavior: 'offset',
        });
      }
      if (opfsWritable) {
        return new Muxer({
          target: new StreamTarget({
            chunked: true,
            chunkSize: 4 * 1024 * 1024,
            onData: (data, position) => {
              opfsBytesWritten = true;
              const copy = new Uint8Array(data);
              opfsWriteChain = opfsWriteChain
                .then(async () => {
                  if (!opfsWritable || opfsWriteError) return;
                  await opfsWritable.seek(position);
                  await opfsWritable.write(copy);
                })
                .catch((err) => {
                  opfsWriteError ??=
                    err instanceof Error
                      ? err
                      : new Error('Failed writing streamed MP4 data to origin-private storage.');
                });
            },
          }),
          video: { codec: 'avc', width, height },
          audio:
            encodeAudio && audioCodecSpec
              ? { codec: audioCodecSpec.muxerCodec, numberOfChannels: 2, sampleRate: targetSampleRate }
              : undefined,
          fastStart: false,
          firstTimestampBehavior: 'offset',
        });
      }
      return new Muxer({
        target: new ArrayBufferTarget(),
        video: { codec: 'avc', width, height },
        audio:
          encodeAudio && audioCodecSpec
            ? { codec: audioCodecSpec.muxerCodec, numberOfChannels: 2, sampleRate: targetSampleRate }
            : undefined,
        fastStart: 'in-memory',
        firstTimestampBehavior: 'offset',
      });
    };

    const runAttempt = async (
      hwAccel: 'prefer-hardware' | 'prefer-software',
      activeCodec = codec
    ) => {
      signal.throwIfAborted();
      const muxer = createAttemptMuxer();

      let encoderError: Error | null = null;
      let localVideoEncoder: VideoEncoder | null = new VideoEncoder({
        output: (chunk, meta) => {
          if (encoderError || signal.aborted) return;
          try {
            const config = meta?.decoderConfig;
            const description = config?.description;
            if (description && config) {
              const bytes = ArrayBuffer.isView(description)
                ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
                : new Uint8Array(description);
              const repaired = normalizeAvcConfig(bytes);
              if (repaired !== bytes) {
                meta = { ...meta, decoderConfig: { ...config, description: repaired } };
              }
            }
            muxer.addVideoChunk(chunk, meta);
          } catch (err) {
            encoderError ??= err instanceof Error ? err : new Error(String(err));
          }
        },
        error: (err) => {
          encoderError = err instanceof Error ? err : new Error(String(err));
        },
      });
      let localAudioEncoder: AudioEncoder | null = null;

      try {
        const vConfig = await buildVideoEncoderConfig(hwAccel, activeCodec);
        localVideoEncoder.configure(vConfig);

        const frameTimeUs = (index: number) => Math.round((index * 1_000_000) / fps);
        const lastSeekSecMap = new WeakMap<HTMLVideoElement, number>();
        const minSeekDeltaSec = Math.min(0.008, 0.45 / fps);
        const startMapping = mapTimelineToSource(effectiveProject.clips, rangeStartMs);
        let prevClipIndex = startMapping ? startMapping.clipIndex : 0;
        let lastScreenVideoRef: HTMLVideoElement | null = primaryVideo;
        let outgoingSnapshotCanvas: HTMLCanvasElement | OffscreenCanvas | null = null;
        const captureOutgoingSnapshot = (srcVideo: HTMLVideoElement | null) => {
          if (!srcVideo) return;
          const sw = srcVideo.videoWidth || effectiveProject.media.width || 1280;
          const sh = srcVideo.videoHeight || effectiveProject.media.height || 720;
          if (!outgoingSnapshotCanvas) {
            outgoingSnapshotCanvas =
              typeof OffscreenCanvas !== 'undefined'
                ? new OffscreenCanvas(sw, sh)
                : Object.assign(document.createElement('canvas'), { width: sw, height: sh });
          } else if (outgoingSnapshotCanvas.width !== sw || outgoingSnapshotCanvas.height !== sh) {
            outgoingSnapshotCanvas.width = sw;
            outgoingSnapshotCanvas.height = sh;
          }
          const sctx = outgoingSnapshotCanvas.getContext('2d') as
            | CanvasRenderingContext2D
            | OffscreenCanvasRenderingContext2D
            | null;
          sctx?.drawImage(srcVideo, 0, 0, sw, sh);
        };

        // If the selected export range begins inside a crossfade transition, pre-capture outgoing clip frame
        if (startMapping && startMapping.clipIndex > 0 && startMapping.clip.transition === 'crossfade') {
          const prevClip = effectiveProject.clips[startMapping.clipIndex - 1];
          const prevVideo =
            (prevClip.sourceBlobId ? videoMap.get(prevClip.sourceBlobId) : null) ?? primaryVideo;
          if (prevVideo) {
            await seekVideoTo(prevVideo, prevClip.sourceEndMs / 1000, minSeekDeltaSec);
            captureOutgoingSnapshot(prevVideo);
            lastScreenVideoRef = prevVideo;
          }
        }

        let emaMsPerFrame = 0;
        for (let i = 0; i < totalFrames; i++) {
          if (signal.aborted) {
            throw new DOMException('Export cancelled', 'AbortError');
          }
          if (encoderError) throw encoderError;
          if (opfsWriteError) throw opfsWriteError;

          const localMs = (i / fps) * 1000;
          const timelineMs = rangeStartMs + localMs;
          const mapping = mapTimelineToSource(effectiveProject.clips, timelineMs);
          const activeScreenVideo =
            (mapping?.clip.sourceBlobId ? videoMap.get(mapping.clip.sourceBlobId) : null) ??
            primaryVideo;

          if (mapping && mapping.clipIndex !== prevClipIndex) {
            if (mapping.clip.transition === 'crossfade') {
              captureOutgoingSnapshot(lastScreenVideoRef);
            } else {
              outgoingSnapshotCanvas = null;
            }
            prevClipIndex = mapping.clipIndex;
          }
          lastScreenVideoRef = activeScreenVideo;

          const opaqueTitleCoversFrame = (effectiveProject.titleCards ?? []).some(
            (tc) => timelineMs >= tc.startTimeMs + 250 && timelineMs <= tc.endTimeMs - 250
          );

          if (mapping && !opaqueTitleCoversFrame) {
            const targetSec = mapping.sourceTimeMs / 1000;
            const seekOne = async (vid: HTMLVideoElement) => {
              const maxSec =
                Number.isFinite(vid.duration) && vid.duration > 0.05
                  ? Math.max(0, vid.duration - 0.03)
                  : Math.max(0, targetSec);
              const clamped = Math.max(0, Math.min(targetSec, maxSec));
              const prevSec = lastSeekSecMap.get(vid);
              if (prevSec === undefined || Math.abs(prevSec - clamped) >= minSeekDeltaSec) {
                const actualClamped = await seekVideoTo(vid, clamped, minSeekDeltaSec);
                lastSeekSecMap.set(vid, actualClamped);
              }
            };
            const seeks: Promise<void>[] = [];
            if (activeScreenVideo) seeks.push(seekOne(activeScreenVideo));
            if (webcamVideo) seeks.push(seekOne(webcamVideo));
            if (seeks.length > 0) await Promise.all(seeks);
            if (signal.aborted) {
              throw new DOMException('Export cancelled', 'AbortError');
            }
          }

          let segmentedWebcam: CanvasImageSource | null = null;
          if (
            webcamVideo &&
            effectiveProject.webcamConfig.enabled &&
            effectiveProject.webcamConfig.bgMode !== 'original'
          ) {
            usedSegmentation = true;
            const { processWebcamFrame } = await import('../vision/cameraSegmenter');
            segmentedWebcam = await processWebcamFrame(webcamVideo, effectiveProject.webcamConfig);
          }

          renderFrame(
            ctx,
            effectiveProject,
            timelineMs,
            {
              screenVideo: activeScreenVideo,
              outgoingScreenVideo: outgoingSnapshotCanvas,
              webcamVideo,
              segmentedWebcam,
              customBgImage: customBgImg,
              brandLogoImage: brandLogoImg,
            },
            width,
            height
          );

          while (localVideoEncoder.encodeQueueSize > 8) {
            if (signal.aborted) {
              throw new DOMException('Export cancelled', 'AbortError');
            }
            if (encoderError) throw encoderError;
            if (opfsWriteError) throw opfsWriteError;
            await clock.waitMs(8);
          }

          const timestampUs = frameTimeUs(i);
          const frame = new VideoFrame(canvas as CanvasImageSource, {
            timestamp: timestampUs,
            duration: frameTimeUs(i + 1) - timestampUs,
          });

          try {
            localVideoEncoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
          } finally {
            frame.close();
          }

          if (i % 6 === 5) {
            await clock.yieldTick();
          }

          const elapsedMs = performance.now() - startWallMs;
          const pct = Math.min(92, Math.round(((i + 1) / totalFrames) * 92));
          const instantMsPerFrame = elapsedMs / (i + 1);
          emaMsPerFrame =
            emaMsPerFrame === 0 ? instantMsPerFrame : emaMsPerFrame * 0.8 + instantMsPerFrame * 0.2;
          const stableEta = i + 1 >= 4 && elapsedMs >= 300;
          const etaMs = stableEta ? Math.max(0, emaMsPerFrame * (totalFrames - i - 1)) : -1;
          const speedMultiplier =
            elapsedMs > 120 ? Number((localMs / elapsedMs).toFixed(2)) : undefined;

          onProgress({
            phase: 'encoding',
            currentFrame: i + 1,
            totalFrames,
            percent: pct,
            elapsedMs,
            etaMs,
            speedMultiplier,
          });
        }

        await localVideoEncoder.flush();
        if (localVideoEncoder.state !== 'closed') localVideoEncoder.close();
        localVideoEncoder = null;
        if (encoderError) throw encoderError;
        if (opfsWriteError) throw opfsWriteError;

        if (encodeAudio && mixedAudio && audioCodecSpec) {
          onProgress({
            phase: 'audio',
            currentFrame: totalFrames,
            totalFrames,
            percent: 95,
            elapsedMs: performance.now() - startWallMs,
            etaMs: 500,
          });

          localAudioEncoder = new AudioEncoder({
            output: (chunk, meta) => {
              if (encoderError || signal.aborted) return;
              try {
                muxer.addAudioChunk(chunk, meta);
              } catch (err) {
                encoderError ??= err instanceof Error ? err : new Error(String(err));
              }
            },
            error: (err) => {
              encoderError = err instanceof Error ? err : new Error(String(err));
            },
          });
          localAudioEncoder.configure({
            codec: audioCodecSpec.webCodecsCodec,
            sampleRate: targetSampleRate,
            numberOfChannels: 2,
            bitrate: audioCodecSpec.bitrate,
          });

          const { left, right, totalSamples } = mixedAudio;
          const chunkSamples = audioCodecSpec.muxerCodec === 'opus' ? 960 : 1024;
          for (let offset = 0; offset < totalSamples; offset += chunkSamples) {
            if (signal.aborted) {
              throw new DOMException('Export cancelled', 'AbortError');
            }
            if (encoderError) throw encoderError;
            if (opfsWriteError) throw opfsWriteError;

            while (localAudioEncoder.encodeQueueSize > 16) {
              if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
              await clock.waitMs(4);
            }

            const count = Math.min(chunkSamples, totalSamples - offset);
            const planar = new Float32Array(count * 2);
            planar.set(left.subarray(offset, offset + count), 0);
            planar.set(right.subarray(offset, offset + count), count);

            const audioData = new AudioData({
              format: 'f32-planar',
              sampleRate: targetSampleRate,
              numberOfFrames: count,
              numberOfChannels: 2,
              timestamp: Math.round((offset / targetSampleRate) * 1_000_000),
              data: planar,
            });

            try {
              localAudioEncoder.encode(audioData);
            } finally {
              audioData.close();
            }
          }

          await localAudioEncoder.flush();
          if (localAudioEncoder.state !== 'closed') localAudioEncoder.close();
          localAudioEncoder = null;
          if (encoderError) throw encoderError;
          if (opfsWriteError) throw opfsWriteError;
        }

        return muxer;
      } finally {
        if (localVideoEncoder && localVideoEncoder.state !== 'closed') {
          try {
            localVideoEncoder.close();
          } catch {
            // Ignore
          }
        }
        if (localAudioEncoder && localAudioEncoder.state !== 'closed') {
          try {
            localAudioEncoder.close();
          } catch {
            // Ignore
          }
        }
      }
    };

    type ActiveMuxer = Muxer<ArrayBufferTarget | FileSystemWritableFileStreamTarget | StreamTarget>;
    let preferHardwareSupported = false;
    try {
      const hwCheck = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration: 'prefer-hardware',
      });
      preferHardwareSupported = Boolean(hwCheck.supported);
    } catch {
      preferHardwareSupported = false;
    }

    let encodedCodec = codec;
    let softwareFallbackUsed = !preferHardwareSupported;
    let muxer: ActiveMuxer;
    // The muxer assumes DTS = PTS without an explicit composition offset. Some
    // H.264 encoders emit B-frames in decode order. Restart with a profile that
    // forbids B-frames instead of retiming or dropping the offending samples.
    for (;;) {
      try {
        muxer = await runAttempt(
          softwareFallbackUsed ? 'prefer-software' : 'prefer-hardware',
          encodedCodec
        );
        break;
      } catch (err) {
        signal.throwIfAborted();
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        // Never append another attempt to a potentially partial stream.
        if (directWritable || opfsBytesWritten || opfsWriteError) throw err;
        if (err instanceof Error && /Timestamps must be monotonically increasing/i.test(err.message)) {
          if (encodedCodec.startsWith('avc1.42')) throw err;
          const baseline = 'avc1.42E0' + codec.slice(-2);
          const config = await buildVideoEncoderConfig('prefer-software', baseline);
          if (!(await VideoEncoder.isConfigSupported(config)).supported) throw err;
          encodedCodec = baseline;
        } else if (softwareFallbackUsed) {
          throw err;
        }
        softwareFallbackUsed = true;
      }
    }
    signal.throwIfAborted();
    mixedAudio = null;

    onProgress({
      phase: 'muxing',
      currentFrame: totalFrames,
      totalFrames,
      percent: 97,
      elapsedMs: performance.now() - startWallMs,
      etaMs: 0,
    });

    muxer.finalize();

    const buildDiagnostics = (finalElapsedMs: number): ExportDiagnostics => {
      const sec = Math.max(0.05, finalElapsedMs / 1000);
      const throughputFps = Number((totalFrames / sec).toFixed(1));
      const speedMultiplier = Number(((editedDurationMs / 1000) / sec).toFixed(2));
      const warnings: string[] = [];
      if (softwareFallbackUsed) {
        warnings.push('Software H.264 encoder path was selected or used after hardware retry.');
      }
      if (audioOmittedReason) warnings.push(audioOmittedReason);
      return {
        encoderLabel: `WebCodecs H.264 (${encodedCodec})`,
        encoderPath: 'webcodecs-h264',
        videoCodec: encodedCodec,
        audioCodec: encodeAudio ? audioCodecSpec?.muxerCodec : undefined,
        width,
        height,
        fps,
        hardwareAccelerationRequested: preferHardwareSupported,
        // WebCodecs API does not certify whether the underlying driver ran on GPU/ASIC vs software fallback
        hardwareAccelerationConfirmed: false,
        softwareFallbackUsed,
        throughputFps,
        speedMultiplier,
        exportDurationMs: finalElapsedMs,
        warningNotes: warnings,
      };
    };

    if (directWritable) {
      await directWritable.close();
      directCompleted = true;
      const elapsedFinal = performance.now() - startWallMs;
      onProgress({
        phase: 'validating',
        currentFrame: totalFrames,
        totalFrames,
        percent: 99,
        elapsedMs: elapsedFinal,
        etaMs: 0,
      });
      const dummyBlob = new Blob([], { type: 'video/mp4' });
      const validation = await validateCompletedOutput(dummyBlob, 'mp4', {
        streamedDirectlyToDisk: true,
      });
      return {
        blob: dummyBlob,
        filename: outFilename,
        extension: 'mp4',
        durationMs: editedDurationMs,
        elapsedMs: elapsedFinal,
        width,
        height,
        fps,
        streamedToDisk: true,
        hasAudioTrack: encodeAudio,
        audioCodec: encodeAudio ? audioCodecSpec?.muxerCodec : undefined,
        audioOmittedReason,
        diagnostics: buildDiagnostics(elapsedFinal),
        validation,
      };
    }

    if (opfsWritable && opfsRoot && opfsTempName) {
      await opfsWriteChain;
      if (opfsWriteError) throw opfsWriteError;
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      await opfsWritable.close();
      opfsWritable = null;
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      const rootRef = opfsRoot;
      const nameRef = opfsTempName;
      const { blob: opfsBlob, cleanup } = await createDeferredOpfsBlobResult(rootRef, nameRef);
      const elapsedValidate = performance.now() - startWallMs;
      onProgress({
        phase: 'validating',
        currentFrame: totalFrames,
        totalFrames,
        percent: 99,
        elapsedMs: elapsedValidate,
        etaMs: 0,
      });
      const validation = await validateCompletedOutput(opfsBlob, 'mp4');
      signal.throwIfAborted();
      if (validation.status === 'invalid') throw new Error(validation.note);
      // Transfer file ownership only after successful validation.
      opfsTempName = null;
      const elapsedFinal = performance.now() - startWallMs;
      return {
        blob: opfsBlob,
        filename: outFilename,
        extension: 'mp4',
        durationMs: editedDurationMs,
        elapsedMs: elapsedFinal,
        width,
        height,
        fps,
        hasAudioTrack: encodeAudio,
        audioCodec: encodeAudio ? audioCodecSpec?.muxerCodec : undefined,
        audioOmittedReason,
        diagnostics: buildDiagnostics(elapsedFinal),
        validation,
        cleanup,
      };
    }

    const arrayTarget = muxer.target as ArrayBufferTarget;
    const mp4Blob = new Blob([arrayTarget.buffer], { type: 'video/mp4' });

    onProgress({
      phase: 'validating',
      currentFrame: totalFrames,
      totalFrames,
      percent: 99,
      elapsedMs: performance.now() - startWallMs,
      etaMs: 0,
    });
    const validation = await validateCompletedOutput(mp4Blob, 'mp4');
    if (validation.status === 'invalid') {
      throw new Error(validation.note);
    }
    const elapsedFinal = performance.now() - startWallMs;

    return {
      blob: mp4Blob,
      filename: outFilename,
      extension: 'mp4',
      durationMs: editedDurationMs,
      elapsedMs: elapsedFinal,
      width,
      height,
      fps,
      hasAudioTrack: encodeAudio,
      audioCodec: encodeAudio ? audioCodecSpec?.muxerCodec : undefined,
      audioOmittedReason,
      diagnostics: buildDiagnostics(elapsedFinal),
      validation,
    };
  } finally {
    if (directWritable && !directCompleted) {
      await directWritable.abort().catch(() => {});
    }
    if (opfsWritable) {
      await opfsWritable.abort().catch(() => {});
    }
    if (opfsRoot && opfsTempName) {
      releaseOpfsTempLock(opfsTempName);
      await opfsRoot.removeEntry(opfsTempName).catch(() => {});
    }
    if (usedSegmentation) {
      await import('../vision/cameraSegmenter')
        .then((m) => m.disposeCameraSegmenter())
        .catch(() => {});
    }
    clock.dispose();
    await wakeLock.release();
    mediaAssets?.dispose();
  }
}
