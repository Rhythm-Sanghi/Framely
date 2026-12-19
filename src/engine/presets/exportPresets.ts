import type {
  AspectRatio,
  CompositionLayoutMode,
  ExportFps,
  ExportResolution,
} from '../../types/project';

export type ExportQualitySetting = 'draft' | 'standard' | 'high' | 'lossless' | 'custom';

export function formatExportQualityLabel(quality: ExportQualitySetting | string | undefined): string {
  switch (quality) {
    case 'draft':
      return 'Draft';
    case 'standard':
    case 'medium':
      return 'Standard';
    case 'lossless':
    case 'maximum':
      return 'Maximum';
    case 'custom':
      return 'Custom';
    case 'high':
    default:
      return 'High';
  }
}

export type ExportContainerSetting = 'mp4' | 'webm' | 'gif';

export interface PublishingExportPreset {
  id: string;
  name: string;
  destination: string;
  aspectRatio: AspectRatio;
  format: ExportContainerSetting;
  resolution: ExportResolution;
  fps: ExportFps;
  gifWidth?: 480 | 720 | 1080;
  gifFps?: 10 | 15 | 24;
  quality: ExportQualitySetting;
  recommendedComposition?: CompositionLayoutMode;
  disclosure: string;
  builtIn?: boolean;
}

export interface CustomExportPreset {
  id: string;
  name: string;
  aspectRatio: AspectRatio;
  format: ExportContainerSetting;
  resolution: ExportResolution;
  fps: ExportFps;
  gifWidth?: 480 | 720 | 1080;
  gifFps?: 10 | 15 | 24;
  quality: ExportQualitySetting;
  customBitrateMbps?: number;
  createdAt: number;
  updatedAt: number;
}

export const PUBLISHING_EXPORT_PRESETS: PublishingExportPreset[] = [
  {
    id: 'high-quality',
    name: 'High Quality',
    destination: 'Project ratio · 1080p · 60fps MP4',
    aspectRatio: 'auto',
    format: 'mp4',
    resolution: '1080p',
    fps: 60,
    quality: 'high',
    builtIn: true,
    disclosure:
      'Configures 1080p 60fps High quality MP4 at your saved project aspect ratio without altering saved styling.',
  },
  {
    id: 'quick-share',
    name: 'Quick Sharing',
    destination: 'Project ratio · 720p · 30fps MP4',
    aspectRatio: 'auto',
    format: 'mp4',
    resolution: '720p',
    fps: 30,
    quality: 'standard',
    builtIn: true,
    disclosure:
      'Compact 720p 30fps MP4 file for fast messaging or issue reports without modifying your project styling.',
  },
  {
    id: 'youtube-16x9',
    name: 'YouTube Landscape',
    destination: '16:9 · 1080p · 60fps MP4',
    aspectRatio: '16:9',
    format: 'mp4',
    resolution: '1080p',
    fps: 60,
    quality: 'high',
    builtIn: true,
    disclosure:
      'Targets 16:9 landscape (1920×1080 · 60fps H.264 MP4) for export only without silently modifying your saved project composition.',
  },
  {
    id: 'shorts-9x16',
    name: 'YouTube Shorts',
    destination: '9:16 · 1080p · 60fps MP4',
    aspectRatio: '9:16',
    format: 'mp4',
    resolution: '1080p',
    fps: 60,
    quality: 'high',
    recommendedComposition: 'vertical-stack',
    builtIn: true,
    disclosure:
      'Targets 9:16 vertical (1080×1920 · 60fps MP4) for export. Your saved project composition remains untouched unless you explicitly apply the framing change.',
  },
  {
    id: 'instagram-reels',
    name: 'Instagram Reels',
    destination: '9:16 · 1080p · 30fps MP4',
    aspectRatio: '9:16',
    format: 'mp4',
    resolution: '1080p',
    fps: 30,
    quality: 'high',
    recommendedComposition: 'vertical-stack',
    builtIn: true,
    disclosure:
      'Targets 9:16 portrait (1080×1920 · 30fps MP4) suited for Reels without overwriting your project aspect ratio.',
  },
  {
    id: 'instagram-portrait',
    name: 'Instagram Portrait',
    destination: '4:5 · 1080×1350 · 30fps MP4',
    aspectRatio: '4:5',
    format: 'mp4',
    resolution: '1080p',
    fps: 30,
    quality: 'high',
    builtIn: true,
    disclosure:
      'Targets 4:5 portrait feed (1080×1350 · 30fps MP4). Platform guidelines may vary over time.',
  },
  {
    id: 'social-1x1',
    name: 'Square Social (1:1)',
    destination: '1:1 · 1080×1080 · 30fps MP4',
    aspectRatio: '1:1',
    format: 'mp4',
    resolution: '1080p',
    fps: 30,
    quality: 'high',
    builtIn: true,
    disclosure:
      'Targets 1:1 square feed (1080×1080 · 30fps MP4) for Instagram/LinkedIn square feeds without mutating project settings.',
  },
  {
    id: 'tiktok-9x16',
    name: 'TikTok Vertical',
    destination: '9:16 · 1080p · 30fps MP4',
    aspectRatio: '9:16',
    format: 'mp4',
    resolution: '1080p',
    fps: 30,
    quality: 'high',
    recommendedComposition: 'vertical-stack',
    builtIn: true,
    disclosure:
      'Targets 9:16 vertical (1080×1920 · 30fps MP4) without changing your saved project canvas.',
  },
  {
    id: 'linkedin-16x9',
    name: 'LinkedIn Video',
    destination: '16:9 · 1080p · 30fps MP4',
    aspectRatio: '16:9',
    format: 'mp4',
    resolution: '1080p',
    fps: 30,
    quality: 'high',
    builtIn: true,
    disclosure:
      'Targets 16:9 (1920×1080 · 30fps MP4) suited for LinkedIn video posts. Acceptance rules remain governed by the destination platform.',
  },
  {
    id: 'presentation-1080',
    name: 'Presentation',
    destination: '16:9 · 1080p · 30fps MP4',
    aspectRatio: '16:9',
    format: 'mp4',
    resolution: '1080p',
    fps: 30,
    quality: 'high',
    builtIn: true,
    disclosure: 'Balanced 16:9 1080p 30fps MP4 suited for crisp UI text and slide recordings.',
  },
  {
    id: 'archive-max',
    name: 'Local Archive Master',
    destination: 'Project ratio · 2160p · 60fps Master MP4',
    aspectRatio: 'auto',
    format: 'mp4',
    resolution: '4k',
    fps: 60,
    quality: 'lossless',
    builtIn: true,
    disclosure:
      'Configures 2160p (4K) 60fps Maximum bitrate MP4 (lossy H.264 highest tier) stored locally via OPFS streaming when large.',
  },
  {
    id: 'docs-gif',
    name: 'Docs / GitHub GIF',
    destination: '16:9 · 720px · 15fps GIF',
    aspectRatio: '16:9',
    format: 'gif',
    resolution: '720p',
    fps: 30,
    gifWidth: 720,
    gifFps: 15,
    quality: 'standard',
    builtIn: true,
    disclosure: 'Configures a 720px 15fps looping GIF export without altering your project styling or camera.',
  },
];

const CUSTOM_EXPORT_PRESETS_KEY = 'framely_custom_export_presets_v1';
const VALID_ASPECTS = new Set<AspectRatio>(['16:9', '9:16', '1:1', '4:5', '4:3', 'custom', 'auto']);
const VALID_FORMATS = new Set<ExportContainerSetting>(['mp4', 'webm', 'gif']);
const VALID_RES = new Set<ExportResolution>(['720p', '1080p', '1440p', '4k']);
const VALID_FPS = new Set<ExportFps>([24, 25, 30, 50, 60]);
const VALID_QUALITIES = new Set<ExportQualitySetting>(['draft', 'standard', 'high', 'lossless', 'custom']);

export function sanitizeCustomExportPreset(raw: unknown): CustomExportPreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, 60) : '';
  const id = typeof r.id === 'string' ? r.id.trim().slice(0, 64) : '';
  if (!name || !id) return null;

  const aspectRatio = VALID_ASPECTS.has(r.aspectRatio as AspectRatio)
    ? (r.aspectRatio as AspectRatio)
    : '16:9';
  const format = VALID_FORMATS.has(r.format as ExportContainerSetting)
    ? (r.format as ExportContainerSetting)
    : 'mp4';
  const resolution = VALID_RES.has(r.resolution as ExportResolution)
    ? (r.resolution as ExportResolution)
    : '1080p';
  const fps: ExportFps = VALID_FPS.has(r.fps as ExportFps) ? (r.fps as ExportFps) : 60;
  const normalizedQuality = r.quality === 'maximum' ? 'lossless' : r.quality;
  const quality = VALID_QUALITIES.has(normalizedQuality as ExportQualitySetting)
    ? (normalizedQuality as ExportQualitySetting)
    : 'high';
  const gifWidth = r.gifWidth === 480 || r.gifWidth === 720 || r.gifWidth === 1080 ? r.gifWidth : 720;
  const gifFps = r.gifFps === 10 || r.gifFps === 15 || r.gifFps === 24 ? r.gifFps : 15;
  const customBitrateMbps =
    typeof r.customBitrateMbps === 'number' && Number.isFinite(r.customBitrateMbps)
      ? Math.max(0.5, Math.min(80, Number(r.customBitrateMbps.toFixed(1))))
      : undefined;

  return {
    id,
    name,
    aspectRatio,
    format,
    resolution,
    fps,
    gifWidth,
    gifFps,
    quality,
    ...(customBitrateMbps !== undefined ? { customBitrateMbps } : {}),
    createdAt: typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : Date.now(),
    updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : Date.now(),
  };
}

export function loadCustomExportPresets(): CustomExportPreset[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CUSTOM_EXPORT_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeCustomExportPreset)
      .filter((p): p is CustomExportPreset => p !== null);
  } catch {
    return [];
  }
}

export function persistCustomExportPresets(presets: CustomExportPreset[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CUSTOM_EXPORT_PRESETS_KEY, JSON.stringify(presets.slice(0, 30)));
  } catch {
    // Ignore storage quota / disabled localStorage errors
  }
}

export function clearCustomExportPresets(): CustomExportPreset[] {
  persistCustomExportPresets([]);
  return [];
}
