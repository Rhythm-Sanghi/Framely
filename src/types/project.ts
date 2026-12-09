import {
  DEFAULT_CURSOR_CONFIG,
  DEFAULT_KEYSTROKE_HUD_CONFIG,
  type CursorConfig,
  type KeystrokeHudConfig,
  type TelemetryTrack,
} from './telemetry';

export type AspectRatio = '16:9' | '9:16' | '1:1' | '4:3' | 'auto';

export type BackgroundType = 'gradient' | 'solid' | 'image';

export type SpringPreset = 'snappy' | 'smooth' | 'bouncy' | 'custom';

export type WebcamCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'custom';

export type WebcamShape = 'circle' | 'rounded' | 'vertical';

export type WebcamBgMode = 'original' | 'blur' | 'cutout' | 'backdrop';

export type SceneLayoutMode = 'pip' | 'split' | 'camera-focus' | 'screen-only';

export type DeviceFrameType =
  | 'none'
  | 'macos-sonoma'
  | 'minimal-browser'
  | 'macbook-pro'
  | 'iphone-16-pro'
  | 'glass-bezel';

export type CaptionPreset =
  | 'creator-pop'
  | 'apple-minimal'
  | 'highlighter'
  | 'subtitle-classic'
  | 'karaoke-glow';

export type CaptionFontFamily = 'sans' | 'geometric' | 'mono' | 'serif';

export type AnnotationType =
  | 'privacy-blur'
  | 'privacy-mosaic'
  | 'loupe'
  | 'spotlight'
  | 'arrow'
  | 'box'
  | 'text';

export type ClipTransition = 'cut' | 'crossfade' | 'zoom-blur';

export type PlaybackSpeed = 0.5 | 1 | 1.25 | 1.5 | 2;

export type ExportResolution = '720p' | '1080p' | '4k';

export type ExportFps = 30 | 60;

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
}

export interface WebcamConfig {
  enabled: boolean;
  corner: WebcamCorner;
  customX: number; // normalized 0..1
  customY: number; // normalized 0..1
  sizePercent: number; // 10 - 35 (% of canvas short edge)
  shape: WebcamShape;
  borderWidth: number; // 0 - 8px
  borderColor: string;
  shadowEnabled: boolean;
  mirrored: boolean;
  autoShrinkOnZoom: boolean;
  // V2.0 AI Segmentation
  bgMode: WebcamBgMode;
  bgBlurStrength: number; // 4 - 24px
  bgBackdropColor: string;
}

export interface AudioConfig {
  volume: number; // 0 - 1.5
  muted: boolean;
  silenceThresholdDb: number; // e.g., -42 dB
  minSilenceMs: number; // e.g., 800 ms
  // V2.0 Studio Voice Enhance
  voiceEnhance: boolean;
  noiseReduction: boolean;
  autoLevel: boolean;
}

export interface Clip {
  id: string;
  sourceBlobId?: string; // Optional override for multi-clip stitching
  sourceStartMs: number;
  sourceEndMs: number;
  speed: PlaybackSpeed;
  transition?: ClipTransition;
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
}

export interface LayoutSegment {
  id: string;
  startTimeMs: number;
  endTimeMs: number;
  layout: SceneLayoutMode;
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
  maxWordsPerLine: number; // 2 - 8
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
  webcamBlobId?: string;
  width: number;
  height: number;
  durationMs: number;
  hasAudio: boolean;
  mimeType: string;
}

export interface Project {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  media: MediaMetadata;
  clips: Clip[];
  zoomSegments: ZoomSegment[];
  canvasStyle: CanvasStyle;
  webcamConfig: WebcamConfig;
  audioConfig: AudioConfig;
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
  quality: 'draft' | 'standard' | 'high' | 'lossless' | 'medium';
  streamToDisk?: boolean;
  directWritableStream?: FileSystemWritableFileStream | null;
  allowSilentFallback?: boolean;
}

export const DEFAULT_SPRING_PHYSICS: CustomSpringPhysics = {
  tension: 240,
  friction: 30,
  mass: 1.0,
};

export const DEFAULT_CANVAS_STYLE: CanvasStyle = {
  aspectRatio: '16:9',
  backgroundType: 'gradient',
  gradientId: 'obsidian-aurora',
  solidColor: '#111827',
  customImageBlur: 12,
  noiseEnabled: true,
  paddingPercent: 7,
  borderRadius: 16,
  shadowIntensity: 0.78,
  insetBorder: true,
  macWindowChrome: true,
  macWindowTitle: 'Screen Recording',
  motionBlurEnabled: true,
  deviceFrame: 'macos-sonoma',
  browserUrl: 'app.framely.studio',
  tiltIntensity: 0,
  smartFollowCrop: true,
  springPhysics: { ...DEFAULT_SPRING_PHYSICS },
  sourceCrop: { ...DEFAULT_SOURCE_CROP },
  animatedBackground: false,
  animationSpeed: 1.0,
};

export const DEFAULT_WEBCAM_CONFIG: WebcamConfig = {
  enabled: true,
  corner: 'bottom-right',
  customX: 0.88,
  customY: 0.84,
  sizePercent: 18,
  shape: 'circle',
  borderWidth: 3,
  borderColor: 'rgba(255,255,255,0.22)',
  shadowEnabled: true,
  mirrored: true,
  autoShrinkOnZoom: true,
  bgMode: 'original',
  bgBlurStrength: 12,
  bgBackdropColor: '#4f46e5',
};

export const DEFAULT_AUDIO_CONFIG: AudioConfig = {
  volume: 1,
  muted: false,
  silenceThresholdDb: -40,
  minSilenceMs: 650,
  voiceEnhance: false,
  noiseReduction: false,
  autoLevel: false,
};

export const DEFAULT_CAPTION_CONFIG: CaptionConfig = {
  enabled: true,
  preset: 'creator-pop',
  fontFamily: 'sans',
  fontSize: 32,
  verticalPosition: 82,
  maxWordsPerLine: 4,
  textColor: '#ffffff',
  highlightColor: '#6366f1',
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
  color: '#6366f1',
  gradientColor: '#a855f7',
  segmentedByChapters: true,
};

export const DEFAULT_LOWER_THIRD: LowerThirdConfig = {
  enabled: false,
  name: 'Alex Rivera',
  role: 'Founder & Product Lead',
  startTimeMs: 400,
  durationMs: 4000,
  position: 'bottom-left',
  accentColor: '#6366f1',
};

/**
 * Ensures any Phase 1-7 project loaded from IndexedDB has all V2.0 defaults hydrated safely.
 */
export function ensureProjectDefaults(project: Project): Project {
  return {
    ...project,
    canvasStyle: {
      ...DEFAULT_CANVAS_STYLE,
      ...project.canvasStyle,
      springPhysics: {
        ...DEFAULT_SPRING_PHYSICS,
        ...project.canvasStyle?.springPhysics,
      },
    },
    webcamConfig: {
      ...DEFAULT_WEBCAM_CONFIG,
      ...project.webcamConfig,
    },
    audioConfig: {
      ...DEFAULT_AUDIO_CONFIG,
      ...project.audioConfig,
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
  };
}
