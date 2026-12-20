import {
  DEFAULT_CURSOR_CONFIG,
  DEFAULT_KEYSTROKE_HUD_CONFIG,
  type CursorConfig,
  type KeystrokeHudConfig,
  type TelemetryTrack,
} from './telemetry';

export type AspectRatio = '16:9' | '9:16' | '1:1' | '4:5' | '4:3' | 'custom' | 'auto';

export interface CustomAspectRatio {
  width: number; // 320..3840 even px
  height: number; // 320..3840 even px
}

export type BackgroundType = 'gradient' | 'solid' | 'image';

export type SpringPreset =
  | 'snappy'
  | 'smooth'
  | 'bouncy'
  | 'custom'
  | 'linear'
  | 'ease-in'
  | 'ease-out'
  | 'ease-in-out';

export type WebcamCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'custom';

export type WebcamShape = 'circle' | 'rounded' | 'square' | 'vertical';

export type WebcamBgMode = 'original' | 'blur' | 'cutout' | 'backdrop';

export type SceneLayoutMode = 'pip' | 'split' | 'camera-focus' | 'screen-only';

export type CompositionLayoutMode =
  | 'floating'
  | 'full-bleed'
  | 'focused-crop'
  | 'split'
  | 'vertical-stack'
  | 'presenter'
  | 'camera-focus';

export type WindowChromeTone = 'auto' | 'dark' | 'light';

export type DeviceFrameType =
  | 'none'
  | 'minimal'
  | 'macos-sonoma'
  | 'windows-11'
  | 'minimal-browser'
  | 'macbook-pro'
  | 'iphone-16-pro'
  | 'glass-bezel';

export type CaptionPreset =
  | 'editorial-clean'
  | 'apple-minimal'
  | 'subtitle-classic'
  | 'highlighter'
  | 'creator-pop'
  | 'karaoke-glow';

export type CaptionFontFamily = 'sans' | 'geometric' | 'mono' | 'serif';

export type VoiceEnhanceIntensity = 'off' | 'light' | 'standard' | 'strong';

export type AnnotationType =
  | 'privacy-blur'
  | 'privacy-mosaic'
  | 'privacy-solid'
  | 'loupe'
  | 'spotlight'
  | 'arrow'
  | 'box'
  | 'text';

export type ClipTransition = 'cut' | 'crossfade' | 'fade-black' | 'fade-from-black' | 'zoom-blur';

export type TrackId = 'video' | 'audio' | 'zoom' | 'layout' | 'overlays';

export interface TrackState {
  locked?: boolean;
  hidden?: boolean;
  muted?: boolean;
  solo?: boolean;
}

export interface StageTransformConfig {
  scale: number; // 0.25..2.0
  offsetX: number; // normalized -0.5..0.5 of canvas width
  offsetY: number; // normalized -0.5..0.5 of canvas height
  rotationDeg: number; // -180..180
  opacity: number; // 0..1
  aspectLock: boolean;
}

export type PlaybackSpeed = 0.5 | 1 | 1.25 | 1.5 | 2;

export type ExportResolution = '720p' | '1080p' | '1440p' | '4k';

export type ExportFps = 24 | 25 | 30 | 50 | 60;

export type ExportRangeMode = 'full' | 'range' | 'chapter' | 'clip';

export interface ExportRangeSpec {
  mode: ExportRangeMode;
  startMs: number;
  endMs: number;
  label?: string;
  chapterId?: string;
  clipId?: string;
}

export type InspectorTab =
  | 'background'
  | 'frame'
  | 'zoom'
  | 'cursor'
  | 'camera'
  | 'captions'
  | 'overlays'
  | 'audio'
  | 'brand';

export interface CustomSpringPhysics {
  tension: number; // stiffness 80 - 450
  friction: number; // damping 10 - 45
  mass: number; // 0.5 - 2.5
}

export interface SourceCropRect {
  top: number; // 0..0.45
  right: number;
  bottom: number;
  left: number;
}

export const DEFAULT_SOURCE_CROP: SourceCropRect = {
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
};

export interface AspectCameraPlacement {
  visible: boolean;
  corner: WebcamCorner;
  customX: number; // normalized 0..1
  customY: number; // normalized 0..1
  sizePercent: number; // Percent of the canvas short edge.
  shape: WebcamShape;
}

export interface LookAppearanceSnapshot {
  backgroundType: BackgroundType;
  gradientId: string;
  solidColor: string;
  customImageId?: string;
  customImageBlur: number;
  noiseEnabled: boolean;
  paddingPercent: number;
  borderRadius: number;
  shadowIntensity: number;
  insetBorder: boolean;
  deviceFrame: DeviceFrameType;
  macWindowChrome: boolean;
  chromeTone?: WindowChromeTone;
  animatedBackground?: boolean;
  animationSpeed?: number;
}

export interface AppliedLookState {
  lookId: string;
  customized: boolean;
  appliedAt: number;
  previousAppearance?: LookAppearanceSnapshot;
}

export interface CanvasStyle {
  aspectRatio: AspectRatio;
  backgroundType: BackgroundType;
  gradientId: string;
  solidColor: string;
  customImageId?: string;
  customImageBlur: number; // 0 - 40px
  noiseEnabled: boolean;
  paddingPercent: number; // 0 - 20
  borderRadius: number; // 0 - 32px
  shadowIntensity: number; // 0 - 1
  insetBorder: boolean;
  macWindowChrome: boolean;
  macWindowTitle: string;
  showWindowTitle?: boolean;
  chromeTone?: WindowChromeTone;
  motionBlurEnabled: boolean;
  // V2.0 additions
  deviceFrame: DeviceFrameType;
  browserUrl: string;
  tiltIntensity: number; // 0 - 1 (3D perspective tilt)
  smartFollowCrop: boolean; // Auto horizontal follow-crop in 9:16 vertical mode
  springPhysics: CustomSpringPhysics;
  // V5.0 additions
  sourceCrop?: SourceCropRect;
  animatedBackground?: boolean;
  animationSpeed?: number; // 0.5 - 2.0
  // Creative Composition additions
  compositionLayout?: CompositionLayoutMode;
  compositionByAspect?: Partial<Record<AspectRatio, CompositionLayoutMode>>;
  // Phase 3 Custom Dimensions & Canvas Stage Transform
  customAspectRatio?: CustomAspectRatio;
  stageTransform?: StageTransformConfig;
}

export interface WebcamConfig {
  enabled: boolean;
  corner: WebcamCorner;
  customX: number; // normalized 0..1
  customY: number; // normalized 0..1
  sizePercent: number; // Percent of the canvas short edge.
  shape: WebcamShape;
  cornerRadius?: number; // 0 - 50 (% of min side when shape === 'rounded')
  borderWidth: number; // 0 - 8px
  borderColor: string;
  shadowEnabled: boolean;
  mirrored: boolean;
  autoShrinkOnZoom: boolean;
  cropZoom?: number; // 1.0 - 1.6 natural portrait framing zoom
  cropOffsetY?: number; // -0.25 - 0.25 vertical framing offset
  // V2.0 AI Segmentation
  bgMode: WebcamBgMode;
  bgBlurStrength: number; // 4 - 24px
  bgBackdropColor: string;
  bgEdgeSoftness?: number; // 0.5 - 3.5px feathering
  bgQuality?: 'balanced' | 'crisp';
  // Non-destructive per-aspect-ratio overrides & transform
  aspectPlacements?: Partial<Record<AspectRatio, AspectCameraPlacement>>;
  opacity?: number; // 0..1
  rotationDeg?: number; // -180..180
}

export interface AudioConfig {
  volume: number; // 0 - 1.5
  muted: boolean;
  fadeInMs?: number; // 0 - 3000
  fadeOutMs?: number; // 0 - 3000
  silenceThresholdDb: number; // e.g., -42 dB
  minSilenceMs: number; // e.g., 800 ms
  silencePaddingMs?: number; // 50 - 300 ms
  // V2.0 Studio Voice Enhance
  voiceEnhance: boolean;
  voiceEnhanceIntensity?: VoiceEnhanceIntensity;
  humFilterHz?: 0 | 50 | 60;
  noiseReduction: boolean;
  autoLevel: boolean;
}

export interface Clip {
  id: string;
  sourceBlobId?: string; // Optional override for multi-clip stitching
  sourceStartMs: number;
  sourceEndMs: number;
  speed: PlaybackSpeed;
  volume?: number; // Optional per-clip multiplier 0..1.5
  transition?: ClipTransition;
  transitionDurationMs?: number; // 200..1200ms
  isFreeze?: boolean;
  freezeDurationMs?: number;
}

export interface ZoomSegment {
  id: string;
  startTimeMs: number; // In edited timeline coordinates
  endTimeMs: number;
  scale: number; // 1.2 - 3.0
  targetX: number; // normalized 0..1 relative to source video
  targetY: number; // normalized 0..1 relative to source video
  preset: SpringPreset;
  transitionDurationMs?: number; // 200..1500ms for easing curves
}

export interface LayoutSegment {
  id: string;
  startTimeMs: number;
  endTimeMs: number;
  layout: SceneLayoutMode;
  origin?: 'user' | 'preset';
}

export interface AnnotationSegment {
  id: string;
  type: AnnotationType;
  startTimeMs: number;
  endTimeMs: number;
  x: number; // normalized 0..1 relative to source video
  y: number; // normalized 0..1 relative to source video
  width: number; // normalized 0.03..0.8
  height: number; // normalized 0.03..0.8
  color: string;
  text?: string;
  magnification?: number; // 1.5 - 3.0 for Glass Loupe
  blurStrength?: number; // 8 - 30 for privacy blur / mosaic pixel size
  trackingUncertain?: boolean; // Flagged when automatic 2D mask tracking stopped early
  trackingNote?: string;
}

export interface TitleCardSegment {
  id: string;
  startTimeMs: number;
  endTimeMs: number;
  kind: 'intro' | 'chapter' | 'outro';
  headline: string;
  subheadline: string;
  accentColor: string;
  logoBlobId?: string;
}

export interface TranscriptWord {
  /** A timed phrase is edited as one cue and has no individual word timing. */
  timing?: 'phrase';
  id: string;
  word: string;
  startMs: number; // in source media ms (or aligned timeline ms)
  endMs: number;
  isFiller: boolean;
  deleted?: boolean;
}

export interface CaptionConfig {
  enabled: boolean;
  preset: CaptionPreset;
  fontFamily?: CaptionFontFamily;
  fontSize: number; // 18 - 54
  verticalPosition: number; // 10 - 90 (% from top)
  safeAreaAware?: boolean;
  maxWordsPerLine: number; // 2 - 8
  maxLines?: 1 | 2;
  maxCharsPerLine?: number;
  textColor: string;
  highlightColor: string;
}

export interface VoiceoverClip {
  id: string;
  blobId: string;
  startTimeMs: number;
  durationMs: number;
  volume: number;
}

export type SynthMusicPreset = 'none' | 'lofi-chill' | 'tech-pulse' | 'ambient-pad';

export interface MusicTrackConfig {
  enabled: boolean;
  sourceType: 'synth' | 'upload';
  synthPreset: SynthMusicPreset;
  blobId?: string;
  title: string;
  volume: number; // 0 - 1
  autoDuck: boolean;
}

export interface BrandWatermarkConfig {
  enabled: boolean;
  logoBlobId?: string;
  corner: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  sizePx: number;
  opacity: number;
}

export interface RetentionBarConfig {
  enabled: boolean;
  position: 'top' | 'bottom';
  heightPx: number; // 3 - 12
  color: string;
  gradientColor: string;
  segmentedByChapters: boolean;
}

export interface ChapterMarker {
  id: string;
  timeMs: number;
  title: string;
}

export interface LowerThirdConfig {
  enabled: boolean;
  name: string;
  role: string;
  startTimeMs: number;
  durationMs: number;
  position: 'bottom-left' | 'bottom-right' | 'top-left';
  accentColor: string;
}

export interface SilenceRegion {
  id: string;
  startTimeMs: number;
  endTimeMs: number;
  peakDb: number;
}

export interface MediaMetadata {
  screenBlobId: string;
  originalScreenBlobId?: string;
  metadataRepairNote?: string;
  webcamBlobId?: string;
  captureSource?: 'screen' | 'camera' | 'import' | 'audio';
  width: number;
  height: number;
  durationMs: number;
  hasAudio: boolean;
  mimeType: string;
}

export interface ProjectSnapshot {
  id: string;
  name: string;
  createdAt: number;
  clips: Clip[];
  zoomSegments: ZoomSegment[];
  canvasStyle: CanvasStyle;
  webcamConfig: WebcamConfig;
  audioConfig: AudioConfig;
  appliedLook?: AppliedLookState | null;
  cursorConfig?: CursorConfig;
  keystrokeHudConfig?: KeystrokeHudConfig;
  captionConfig?: CaptionConfig;
  layoutSegments?: LayoutSegment[];
  annotations?: AnnotationSegment[];
  titleCards?: TitleCardSegment[];
  chapters?: ChapterMarker[];
  lowerThird?: LowerThirdConfig;
  retentionBar?: RetentionBarConfig;
}

export const MAX_PROJECT_SNAPSHOTS = 8;

export interface Project {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
  lastOpenedAt?: number;
  media: MediaMetadata;
  clips: Clip[];
  zoomSegments: ZoomSegment[];
  canvasStyle: CanvasStyle;
  webcamConfig: WebcamConfig;
  audioConfig: AudioConfig;
  // Creative look state (reversible, non-destructive)
  appliedLook?: AppliedLookState | null;
  // V2.0 optional fields (populated cleanly via ensureProjectDefaults)
  telemetry?: TelemetryTrack;
  cursorConfig?: CursorConfig;
  keystrokeHudConfig?: KeystrokeHudConfig;
  transcript?: TranscriptWord[];
  captionConfig?: CaptionConfig;
  layoutSegments?: LayoutSegment[];
  annotations?: AnnotationSegment[];
  titleCards?: TitleCardSegment[];
  voiceoverClips?: VoiceoverClip[];
  musicTrack?: MusicTrackConfig;
  brandWatermark?: BrandWatermarkConfig;
  retentionBar?: RetentionBarConfig;
  chapters?: ChapterMarker[];
  lowerThird?: LowerThirdConfig;
  snapshots?: ProjectSnapshot[];
  // Phase 3 Timeline Precision & Track Settings
  fps?: 30 | 60;
  snappingEnabled?: boolean;
  trackSettings?: Partial<Record<TrackId, TrackState>>;
}

export interface BrandPreset {
  id: string;
  name: string;
  createdAt: number;
  canvasStyle: Partial<CanvasStyle>;
  webcamConfig: Partial<WebcamConfig>;
  captionConfig: Partial<CaptionConfig>;
  cursorConfig: Partial<CursorConfig>;
  brandWatermark?: BrandWatermarkConfig;
}

export interface ExportSettings {
  resolution: ExportResolution;
  fps: ExportFps;
  quality: 'draft' | 'standard' | 'high' | 'lossless' | 'medium' | 'custom';
  customBitrateMbps?: number;
  aspectRatioOverride?: AspectRatio;
  customAspectRatioOverride?: CustomAspectRatio;
  preferredWebmCodec?: 'auto' | 'vp9' | 'vp8';
  includeCaptions?: boolean;
  range?: ExportRangeSpec;
  outputFilename?: string;
  streamToDisk?: boolean;
  directWritableStream?: FileSystemWritableFileStream | null;
  allowSilentFallback?: boolean;
}

export const DEFAULT_STAGE_TRANSFORM: StageTransformConfig = {
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  rotationDeg: 0,
  opacity: 1,
  aspectLock: true,
};

export function clampCustomAspectRatio(
  raw?: Partial<CustomAspectRatio>
): CustomAspectRatio {
  const clampEven = (n: unknown, fallback: number) => {
    const val = typeof n === 'number' && Number.isFinite(n) ? n : fallback;
    const bounded = Math.max(320, Math.min(3840, val));
    return Math.max(320, Math.floor(bounded / 2) * 2);
  };
  return {
    width: clampEven(raw?.width, 1080),
    height: clampEven(raw?.height, 1350),
  };
}

export const DEFAULT_SPRING_PHYSICS: CustomSpringPhysics = {
  tension: 240,
  friction: 30,
  mass: 1.0,
};

export const DEFAULT_CUSTOM_ASPECT_RATIO: CustomAspectRatio = {
  width: 1280,
  height: 720,
};

export const DEFAULT_CANVAS_STYLE: CanvasStyle = {
  aspectRatio: '16:9',
  backgroundType: 'gradient',
  gradientId: 'obsidian',
  solidColor: '#0C0C0E',
  customImageBlur: 12,
  noiseEnabled: false,
  paddingPercent: 6,
  borderRadius: 14,
  shadowIntensity: 0.5,
  insetBorder: true,
  macWindowChrome: false,
  macWindowTitle: '',
  showWindowTitle: false,
  chromeTone: 'auto',
  motionBlurEnabled: true,
  deviceFrame: 'none',
  browserUrl: '',
  tiltIntensity: 0,
  smartFollowCrop: false,
  springPhysics: { ...DEFAULT_SPRING_PHYSICS },
  sourceCrop: { ...DEFAULT_SOURCE_CROP },
  animatedBackground: false,
  animationSpeed: 1.0,
  compositionLayout: 'floating',
  compositionByAspect: {},
  stageTransform: { ...DEFAULT_STAGE_TRANSFORM },
};

export const DEFAULT_WEBCAM_CONFIG: WebcamConfig = {
  enabled: true,
  corner: 'bottom-right',
  customX: 0.88,
  customY: 0.84,
  sizePercent: 17,
  shape: 'rounded',
  cornerRadius: 18,
  borderWidth: 2,
  borderColor: 'rgba(255,255,255,0.24)',
  shadowEnabled: true,
  mirrored: true,
  autoShrinkOnZoom: true,
  cropZoom: 1.0,
  cropOffsetY: 0,
  bgMode: 'original',
  bgBlurStrength: 12,
  bgBackdropColor: '#14161D',
  aspectPlacements: {},
};

export const DEFAULT_AUDIO_CONFIG: AudioConfig = {
  volume: 1,
  muted: false,
  fadeInMs: 0,
  fadeOutMs: 0,
  silenceThresholdDb: -40,
  minSilenceMs: 650,
  silencePaddingMs: 120,
  voiceEnhance: false,
  voiceEnhanceIntensity: 'off',
  humFilterHz: 0,
  noiseReduction: false,
  autoLevel: false,
};

export const DEFAULT_CAPTION_CONFIG: CaptionConfig = {
  enabled: true,
  preset: 'apple-minimal',
  fontFamily: 'sans',
  fontSize: 28,
  verticalPosition: 85,
  safeAreaAware: true,
  maxWordsPerLine: 5,
  maxLines: 2,
  maxCharsPerLine: 42,
  textColor: '#ffffff',
  highlightColor: '#596FC9',
};

export const DEFAULT_MUSIC_TRACK: MusicTrackConfig = {
  enabled: false,
  sourceType: 'synth',
  synthPreset: 'lofi-chill',
  title: 'Lo-Fi Ambient Bed',
  volume: 0.22,
  autoDuck: true,
};

export const DEFAULT_BRAND_WATERMARK: BrandWatermarkConfig = {
  enabled: false,
  corner: 'top-right',
  sizePx: 44,
  opacity: 0.85,
};

export const DEFAULT_RETENTION_BAR: RetentionBarConfig = {
  enabled: false,
  position: 'bottom',
  heightPx: 6,
  color: '#596FC9',
  gradientColor: '#8FA2F2',
  segmentedByChapters: true,
};

export const DEFAULT_LOWER_THIRD: LowerThirdConfig = {
  enabled: false,
  name: 'Alex Rivera',
  role: 'Founder & Product Lead',
  startTimeMs: 400,
  durationMs: 4000,
  position: 'bottom-left',
  accentColor: '#596FC9',
};

export function createPlacementFromWebcam(wc: WebcamConfig): AspectCameraPlacement {
  return {
    visible: wc.enabled,
    corner: wc.corner,
    customX: Number.isFinite(wc.customX) ? wc.customX : 0.88,
    customY: Number.isFinite(wc.customY) ? wc.customY : 0.84,
    sizePercent: clampWebcamSize(wc.sizePercent),
    shape: wc.shape ?? 'rounded',
  };
}

export const MIN_WEBCAM_SIZE_PERCENT = 10;
// Existing projects could set sizes up to 42% using the on-canvas resize handle.
export const MAX_WEBCAM_SIZE_PERCENT = 42;

export function clampWebcamSize(sizePercent: number): number {
  if (!Number.isFinite(sizePercent)) return DEFAULT_WEBCAM_CONFIG.sizePercent;
  return Math.max(MIN_WEBCAM_SIZE_PERCENT, Math.min(MAX_WEBCAM_SIZE_PERCENT, sizePercent));
}

/**
 * Collects every IndexedDB media blob ID referenced by a project (including bounded snapshots).
 */
export function collectProjectBlobIds(project: Project): string[] {
  const ids = new Set<string>();
  if (project.media?.screenBlobId) ids.add(project.media.screenBlobId);
  if (project.media?.originalScreenBlobId) ids.add(project.media.originalScreenBlobId);
  if (project.media?.webcamBlobId) ids.add(project.media.webcamBlobId);
  if (project.canvasStyle?.customImageId) ids.add(project.canvasStyle.customImageId);
  if (project.musicTrack?.blobId) ids.add(project.musicTrack.blobId);
  if (project.brandWatermark?.logoBlobId) ids.add(project.brandWatermark.logoBlobId);
  project.clips?.forEach((c) => c.sourceBlobId && ids.add(c.sourceBlobId));
  project.voiceoverClips?.forEach((v) => v.blobId && ids.add(v.blobId));
  project.titleCards?.forEach((t) => t.logoBlobId && ids.add(t.logoBlobId));
  project.snapshots?.forEach((snap) => {
    if (snap.canvasStyle?.customImageId) ids.add(snap.canvasStyle.customImageId);
    snap.clips?.forEach((c) => c.sourceBlobId && ids.add(c.sourceBlobId));
    snap.titleCards?.forEach((t) => t.logoBlobId && ids.add(t.logoBlobId));
  });
  return Array.from(ids);
}

/**
 * Ensures any legacy v1/v2.0.1 project loaded from IndexedDB or .framely archive
 * has all composition defaults hydrated safely without destructive mutations.
 */
export function ensureProjectDefaults(project: Project): Project {
  const mergedCanvas: CanvasStyle = {
    ...DEFAULT_CANVAS_STYLE,
    ...project.canvasStyle,
    springPhysics: {
      ...DEFAULT_SPRING_PHYSICS,
      ...project.canvasStyle?.springPhysics,
    },
    compositionByAspect: {
      ...(project.canvasStyle?.compositionByAspect ?? {}),
    },
    ...(project.canvasStyle?.customAspectRatio
      ? { customAspectRatio: clampCustomAspectRatio(project.canvasStyle.customAspectRatio) }
      : {}),
    stageTransform: {
      ...DEFAULT_STAGE_TRANSFORM,
      ...project.canvasStyle?.stageTransform,
    },
  };

  const mergedWebcam: WebcamConfig = {
    ...DEFAULT_WEBCAM_CONFIG,
    ...project.webcamConfig,
    opacity:
      typeof project.webcamConfig?.opacity === 'number' && Number.isFinite(project.webcamConfig.opacity)
        ? Math.max(0, Math.min(1, project.webcamConfig.opacity))
        : 1,
    rotationDeg:
      typeof project.webcamConfig?.rotationDeg === 'number' &&
      Number.isFinite(project.webcamConfig.rotationDeg)
        ? Math.max(-180, Math.min(180, project.webcamConfig.rotationDeg))
        : 0,
    sizePercent: clampWebcamSize(project.webcamConfig?.sizePercent ?? DEFAULT_WEBCAM_CONFIG.sizePercent),
    aspectPlacements: {
      ...(project.webcamConfig?.aspectPlacements ?? {}),
    },
  };

  const activeAspect = mergedCanvas.aspectRatio;
  if (!mergedWebcam.aspectPlacements![activeAspect]) {
    mergedWebcam.aspectPlacements![activeAspect] = createPlacementFromWebcam(mergedWebcam);
  }

  return {
    ...project,
    clips: Array.isArray(project.clips) ? project.clips : [],
    zoomSegments: Array.isArray(project.zoomSegments)
      ? project.zoomSegments.map((zoom) =>
          Number.isFinite(zoom.scale) ? zoom : { ...zoom, scale: 1.5 }
        )
      : [],
    canvasStyle: mergedCanvas,
    webcamConfig: mergedWebcam,
    audioConfig: {
      ...DEFAULT_AUDIO_CONFIG,
      ...project.audioConfig,
      fadeInMs: Math.max(0, Math.min(3000, project.audioConfig?.fadeInMs ?? 0)),
      fadeOutMs: Math.max(0, Math.min(3000, project.audioConfig?.fadeOutMs ?? 0)),
    },
    cursorConfig: {
      ...DEFAULT_CURSOR_CONFIG,
      ...project.cursorConfig,
    },
    keystrokeHudConfig: {
      ...DEFAULT_KEYSTROKE_HUD_CONFIG,
      ...project.keystrokeHudConfig,
    },
    captionConfig: {
      ...DEFAULT_CAPTION_CONFIG,
      ...project.captionConfig,
      safeAreaAware:
        project.captionConfig?.safeAreaAware ??
        (project.captionConfig?.verticalPosition === undefined ||
          project.captionConfig.verticalPosition === DEFAULT_CAPTION_CONFIG.verticalPosition),
    },
    transcript: project.transcript ?? [],
    layoutSegments: project.layoutSegments ?? [],
    annotations: project.annotations ?? [],
    titleCards: project.titleCards ?? [],
    voiceoverClips: project.voiceoverClips ?? [],
    musicTrack: {
      ...DEFAULT_MUSIC_TRACK,
      ...project.musicTrack,
    },
    brandWatermark: {
      ...DEFAULT_BRAND_WATERMARK,
      ...project.brandWatermark,
    },
    retentionBar: {
      ...DEFAULT_RETENTION_BAR,
      ...project.retentionBar,
    },
    chapters: project.chapters ?? [],
    lowerThird: {
      ...DEFAULT_LOWER_THIRD,
      ...project.lowerThird,
    },
    snapshots: Array.isArray(project.snapshots)
      ? project.snapshots.slice(0, MAX_PROJECT_SNAPSHOTS)
      : [],
    fps: project.fps === 60 ? 60 : 30,
    snappingEnabled: project.snappingEnabled ?? true,
    trackSettings: project.trackSettings ? { ...project.trackSettings } : {},
  };
}
