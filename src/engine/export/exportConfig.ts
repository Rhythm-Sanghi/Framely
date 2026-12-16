import type {
  AspectRatio,
  CustomAspectRatio,
  ExportFps,
  ExportRangeSpec,
  ExportResolution,
  ExportSettings,
  Project,
} from '../../types/project';
import { getCanvasDimensions, getClipDurationMs } from '../compositor/timelineMath';
import { findSupportedMp4AudioCodec, type Mp4AudioCodecSupport } from './audioCodecSupport';

export type ExportOutputCategory = 'video' | 'audio' | 'image' | 'subtitles' | 'archive' | 'queue';

export type ExportQualityTier = 'draft' | 'standard' | 'high' | 'lossless' | 'custom';

export interface ExportCapabilities {
  mp4H264Supported: boolean;
  mp4H264HardwarePreferred: boolean;
  mp4H264Codec: string | null;
  mp4AudioCodec: Mp4AudioCodecSupport | null;
  webmVp9Supported: boolean;
  webmVp8Supported: boolean;
  webmOpusAudioSupported: boolean;
  wavPcmSupported: boolean;
  gifSupported: boolean;
  pngSupported: boolean;
  jpegSupported: boolean;
  webpSupported: boolean;
  opfsSupported: boolean;
  fileSystemAccessSupported: boolean;
  webShareSupported: boolean;
  /** Unverified or unavailable in full local pipeline — intentionally excluded from format picker */
  excludedFormatsReason: {
    av1: string;
    hevc: string;
    prores: string;
    ffmpegWasm: string;
  };
}

export interface ExportDiagnostics {
  encoderLabel: string;
  encoderPath:
    | 'webcodecs-h264'
    | 'mediarecorder-webm'
    | 'gif-worker'
    | 'pcm-wav'
    | 'webcodecs-m4a'
    | 'mediarecorder-opus'
    | 'canvas-image'
    | 'text-subtitles'
    | 'store-zip';
  videoCodec?: string;
  audioCodec?: string;
  width?: number;
  height?: number;
  fps?: number;
  hardwareAccelerationRequested: boolean;
  hardwareAccelerationConfirmed: boolean;
  softwareFallbackUsed: boolean;
  throughputFps?: number;
  speedMultiplier?: number;
  exportDurationMs: number;
  warningNotes: string[];
}

export interface ResolvedExportRange {
  mode: ExportRangeSpec['mode'];
  startMs: number;
  endMs: number;
  durationMs: number;
  label: string;
  frameAligned: boolean;
}

export const VALID_EXPORT_RESOLUTIONS: readonly ExportResolution[] = ['720p', '1080p', '1440p', '4k'];
export const VALID_EXPORT_FPS: readonly ExportFps[] = [24, 25, 30, 50, 60];

export const MIN_CUSTOM_BITRATE_MBPS = 0.5;
export const MAX_CUSTOM_BITRATE_MBPS = 80;

export const FFMPEG_WASM_DEFERRAL_REASON =
  'Optional FFmpeg/WASM (~25–32 MB download) is omitted to keep offline precaching fast, stay well under static asset limits, preserve strict CSP without wasm-unsafe-eval or COOP/COEP headers, and rely on built-in WebCodecs, Web Audio, Canvas, and MediaRecorder pipelines.';

export function normalizeExportQuality(
  raw: ExportSettings['quality'] | string | undefined
): ExportQualityTier {
  switch (raw) {
    case 'draft':
      return 'draft';
    case 'standard':
    case 'medium':
      return 'standard';
    case 'lossless':
    case 'maximum':
      return 'lossless';
    case 'custom':
      return 'custom';
    case 'high':
    default:
      return 'high';
  }
}

export function validateCustomBitrateMbps(
  rawMbps: number | undefined,
  resolution: ExportResolution = '1080p',
  fps: ExportFps = 30
): number {
  const defaultMbps = Number((getDefaultHighBitrateBps(resolution, fps) / 1_000_000).toFixed(1));
  if (typeof rawMbps !== 'number' || !Number.isFinite(rawMbps)) {
    return defaultMbps;
  }
  const minForRes =
    resolution === '4k' ? 4 : resolution === '1440p' ? 2 : resolution === '1080p' ? 1 : MIN_CUSTOM_BITRATE_MBPS;
  const clamped = Math.max(minForRes, Math.min(MAX_CUSTOM_BITRATE_MBPS, rawMbps));
  return Number(clamped.toFixed(1));
}

export function getDefaultHighBitrateBps(resolution: ExportResolution, fps: ExportFps): number {
  const highFps = fps >= 50;
  const midFpsFactor = fps <= 25 ? 0.88 : fps >= 50 ? 1.0 : 1.0;
  if (resolution === '4k') {
    return Math.round((highFps ? 35_000_000 : 22_000_000) * (highFps ? 1 : midFpsFactor));
  }
  if (resolution === '1440p') {
    return Math.round((highFps ? 20_000_000 : 14_000_000) * (highFps ? 1 : midFpsFactor));
  }
  if (resolution === '1080p') {
    return Math.round((highFps ? 12_000_000 : 8_000_000) * (highFps ? 1 : midFpsFactor));
  }
  return Math.round((highFps ? 6_000_000 : 4_000_000) * (highFps ? 1 : midFpsFactor));
}

/**
 * Computes target video bitrate in bits/sec while guaranteeing strict monotonic hierarchy
 * (`draft <= standard <= high <= maximum`) for identical resolution and frame rate.
 */
export function resolveVideoBitrateBps(
  settings: Pick<ExportSettings, 'resolution' | 'fps' | 'quality' | 'customBitrateMbps'>,
  container: 'mp4' | 'webm' = 'mp4'
): number {
  const tier = normalizeExportQuality(settings.quality);
  if (tier === 'custom') {
    return Math.round(
      validateCustomBitrateMbps(settings.customBitrateMbps, settings.resolution, settings.fps) * 1_000_000
    );
  }

  let base = getDefaultHighBitrateBps(settings.resolution, settings.fps);
  if (container === 'webm') {
    base = Math.round(base * (settings.resolution === '4k' ? 0.82 : 1.04));
  }

  if (tier === 'draft') {
    const draftBps =
      settings.resolution === '4k'
        ? 6_000_000
        : settings.resolution === '1440p'
        ? 3_600_000
        : 2_200_000;
    return Math.min(Math.round(base * 0.55), draftBps);
  }
  if (tier === 'standard') {
    return Math.round(base * 0.68);
  }
  if (tier === 'lossless') {
    return Math.round(base * 1.45);
  }
  return base;
}

export function resolvePreferredH264CodecsForOutput(
  resolution: ExportResolution,
  fps: ExportFps
): string[] {
  if (resolution === '4k' || resolution === '1440p') {
    return fps >= 50
      ? ['avc1.640034', 'avc1.4d0034', 'avc1.640033', 'avc1.4d0033', 'avc1.42E01F']
      : ['avc1.640033', 'avc1.4d0033', 'avc1.640034', 'avc1.4d0034', 'avc1.42E01F'];
  }
  if (resolution === '1080p' && fps >= 50) {
    return ['avc1.64002a', 'avc1.4d002a', 'avc1.4d0034', 'avc1.640032', 'avc1.42E01F'];
  }
  return ['avc1.640028', 'avc1.64002a', 'avc1.4d0034', 'avc1.4D4028', 'avc1.42E01F'];
}

export function getEffectiveProjectDurationMs(project: Pick<Project, 'clips'>): number {
  const total = project.clips.reduce((acc, clip) => acc + getClipDurationMs(clip), 0);
  return Math.max(250, Math.round(total));
}

/**
 * Resolves and clamps an export range to valid project bounds and output-frame increments
 * without modifying saved project clips or timeline entries.
 */
export function resolveExportRange(
  project: Pick<Project, 'clips' | 'chapters'>,
  range: ExportRangeSpec | undefined,
  fps = 30
): ResolvedExportRange {
  const totalMs = getEffectiveProjectDurationMs(project);
  if (!range || range.mode === 'full') {
    return {
      mode: 'full',
      startMs: 0,
      endMs: totalMs,
      durationMs: totalMs,
      label: 'Entire Project',
      frameAligned: true,
    };
  }

  const rawStart = Number.isFinite(range.startMs) ? range.startMs : 0;
  const rawEnd = Number.isFinite(range.endMs) ? range.endMs : totalMs;
  const orderedStart = Math.max(0, Math.min(rawStart, totalMs - 250));
  const orderedEnd = Math.max(orderedStart + 250, Math.min(rawEnd, totalMs));

  const frameStepMs = 1000 / Math.max(1, fps);
  const alignedStart = Math.max(0, Math.round(Math.round(orderedStart / frameStepMs) * frameStepMs));
  const alignedEnd = Math.min(
    totalMs,
    Math.max(alignedStart + Math.max(250, Math.round(frameStepMs)), Math.round(Math.round(orderedEnd / frameStepMs) * frameStepMs))
  );

  return {
    mode: range.mode,
    startMs: alignedStart,
    endMs: alignedEnd,
    durationMs: Math.max(250, alignedEnd - alignedStart),
    label: range.label?.trim() || (range.mode === 'chapter' ? 'Chapter' : range.mode === 'clip' ? 'Clip' : 'Selected Range'),
    frameAligned: true,
  };
}

export function resolveOutputDimensions(
  project: Pick<Project, 'canvasStyle' | 'media'>,
  settings: Pick<ExportSettings, 'resolution' | 'aspectRatioOverride' | 'customAspectRatioOverride'>
): { width: number; height: number; aspectRatio: AspectRatio; customAspectRatio?: CustomAspectRatio } {
  const aspectRatio = settings.aspectRatioOverride ?? project.canvasStyle.aspectRatio;
  const customAspectRatio =
    settings.customAspectRatioOverride ?? project.canvasStyle.customAspectRatio;
  const dims = getCanvasDimensions(
    aspectRatio,
    project.media.width,
    project.media.height,
    settings.resolution,
    customAspectRatio
  );
  return {
    width: dims.width,
    height: dims.height,
    aspectRatio,
    customAspectRatio,
  };
}

/**
 * Creates a shallow, non-mutating project view tailored for the requested export overrides
 * (such as alternate social aspect ratio or disabling burned captions) without mutating saved state.
 */
export function applyNonDestructiveExportOverrides(
  project: Project,
  settings: Pick<
    ExportSettings,
    'aspectRatioOverride' | 'customAspectRatioOverride' | 'includeCaptions'
  >
): Project {
  const nextAspect = settings.aspectRatioOverride;
  const nextCustom = settings.customAspectRatioOverride;
  const overrideCaptions = settings.includeCaptions === false;

  if (!nextAspect && !nextCustom && !overrideCaptions) {
    return project;
  }

  return {
    ...project,
    canvasStyle: {
      ...project.canvasStyle,
      ...(nextAspect ? { aspectRatio: nextAspect } : {}),
      ...(nextCustom ? { customAspectRatio: nextCustom } : {}),
    },
    ...(overrideCaptions && project.captionConfig
      ? { captionConfig: { ...project.captionConfig, enabled: false } }
      : {}),
  };
}

export function estimateAudioOutputBytes(
  durationMs: number,
  format: 'wav' | 'm4a' | 'webm-opus',
  sampleRate: 44100 | 48000 = 48000,
  channels: 1 | 2 = 2
): number {
  const sec = Math.max(0.25, durationMs / 1000);
  if (format === 'wav') {
    return Math.max(44, Math.round(44 + sec * sampleRate * channels * 2));
  }
  const bps = format === 'm4a' ? 192_000 : 128_000;
  return Math.max(1024, Math.round((bps / 8) * sec));
}

export function estimateGifOutputBytes(
  durationMs: number,
  width: number,
  fps: number
): { lowBytes: number; highBytes: number } {
  const sec = Math.max(0.25, durationMs / 1000);
  const frames = Math.max(1, sec * fps);
  // Rough palette-quantized screen recording range (~15 KB–95 KB per frame scaled to width^2)
  const scale = Math.pow(width / 720, 1.6);
  const lowBytes = Math.max(4096, Math.round(frames * 14_000 * scale));
  const highBytes = Math.max(lowBytes, Math.round(frames * 85_000 * scale));
  return { lowBytes, highBytes };
}

export function estimateConservativeOpfsRequirementBytes(expectedHighBytes: number): number {
  // Include container/seek-table + browser safety headroom
  return Math.round(expectedHighBytes * 1.15 + 4 * 1024 * 1024);
}

/**
 * Probes real browser codec, muxer, storage, and share capabilities without caching stale
 * assumptions or mutating any device permissions.
 */
export async function probeExportCapabilities(
  resolution: ExportResolution = '1080p',
  fps: ExportFps = 60,
  bitrate?: number
): Promise<ExportCapabilities> {
  const dims = getCanvasDimensions('16:9', 1920, 1080, resolution);
  const evenW = Math.max(2, Math.floor(dims.width / 2) * 2);
  const evenH = Math.max(2, Math.floor(dims.height / 2) * 2);
  const targetBps = bitrate ?? resolveVideoBitrateBps({ resolution, fps, quality: 'high' }, 'mp4');

  let mp4H264Supported = false;
  let mp4H264HardwarePreferred = false;
  let mp4H264Codec: string | null = null;

  if (typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined') {
    for (const codec of resolvePreferredH264CodecsForOutput(resolution, fps)) {
      try {
        const hwRes = await VideoEncoder.isConfigSupported({
          codec,
          width: evenW,
          height: evenH,
          bitrate: targetBps,
          framerate: fps,
          hardwareAcceleration: 'prefer-hardware',
        });
        if (hwRes.supported) {
          mp4H264Supported = true;
          mp4H264HardwarePreferred = true;
          mp4H264Codec = codec;
          break;
        }
      } catch {
        // Ignore probe error and try software/no-preference
      }
      try {
        const anyRes = await VideoEncoder.isConfigSupported({
          codec,
          width: evenW,
          height: evenH,
          bitrate: targetBps,
          framerate: fps,
          hardwareAcceleration: 'no-preference',
        });
        if (anyRes.supported) {
          mp4H264Supported = true;
          mp4H264Codec = codec;
          break;
        }
      } catch {
        // Ignore
      }
    }
  }

  const mp4AudioCodec = await findSupportedMp4AudioCodec(48000, 2);

  const mrCheck = (mime: string): boolean =>
    typeof MediaRecorder !== 'undefined' &&
    typeof MediaRecorder.isTypeSupported === 'function' &&
    MediaRecorder.isTypeSupported(mime);

  const webmVp9Supported =
    mrCheck('video/webm;codecs=vp9,opus') || mrCheck('video/webm;codecs=vp9');
  const webmVp8Supported =
    mrCheck('video/webm;codecs=vp8,opus') ||
    mrCheck('video/webm;codecs=vp8') ||
    mrCheck('video/webm');
  const webmOpusAudioSupported =
    mrCheck('audio/webm;codecs=opus') || mrCheck('audio/webm') || mrCheck('audio/ogg;codecs=opus');

  const testCanvasWebp = (): boolean => {
    if (typeof document === 'undefined') return false;
    try {
      const c = document.createElement('canvas');
      c.width = 2;
      c.height = 2;
      return c.toDataURL('image/webp').startsWith('data:image/webp');
    } catch {
      return false;
    }
  };

  return {
    mp4H264Supported,
    mp4H264HardwarePreferred,
    mp4H264Codec,
    mp4AudioCodec,
    webmVp9Supported,
    webmVp8Supported,
    webmOpusAudioSupported,
    wavPcmSupported: typeof Blob !== 'undefined',
    gifSupported: typeof Worker !== 'undefined' && typeof Blob !== 'undefined',
    pngSupported: typeof document !== 'undefined',
    jpegSupported: typeof document !== 'undefined',
    webpSupported: testCanvasWebp(),
    opfsSupported:
      typeof navigator !== 'undefined' && typeof navigator.storage?.getDirectory === 'function',
    fileSystemAccessSupported:
      typeof window !== 'undefined' && 'showSaveFilePicker' in window && !navigator.webdriver,
    webShareSupported:
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function',
    excludedFormatsReason: {
      av1: 'AV1 encoding is excluded until universal hardware encode and cross-browser playback verification are complete.',
      hevc: 'HEVC/H.265 encoding is excluded due to spotty browser encoder support and royalty/compatibility constraints.',
      prores: 'Apple ProRes cannot be reliably encoded cleanly in standard browser sandboxes.',
      ffmpegWasm: FFMPEG_WASM_DEFERRAL_REASON,
    },
  };
}
