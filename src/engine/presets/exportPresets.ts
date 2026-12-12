import type {
  AspectRatio,
  CompositionLayoutMode,
  ExportFps,
  ExportResolution,
} from '../../types/project';

export interface PublishingExportPreset {
  id: string;
  name: string;
  destination: string;
  aspectRatio: AspectRatio;
  format: 'mp4' | 'gif';
  resolution: ExportResolution;
  fps: ExportFps;
  gifFps?: 10 | 15 | 24;
  quality: 'standard' | 'high' | 'lossless';
  recommendedComposition?: CompositionLayoutMode;
  disclosure: string;
}

export const PUBLISHING_EXPORT_PRESETS: PublishingExportPreset[] = [
  {
    id: 'youtube-16x9',
    name: 'YouTube / Product Demo',
    destination: '16:9 · 1080p · 60fps MP4',
    aspectRatio: '16:9',
    format: 'mp4',
    resolution: '1080p',
    fps: 60,
    quality: 'high',
    disclosure: 'Sets output format to 16:9 (1080p60 MP4). Preserves your Studio Look, camera, captions, and audio.',
  },
  {
    id: 'shorts-9x16',
    name: 'YouTube Shorts / Reels',
    destination: '9:16 · 1080p · 60fps MP4',
    aspectRatio: '9:16',
    format: 'mp4',
    resolution: '1080p',
    fps: 60,
    quality: 'high',
    recommendedComposition: 'vertical-stack',
    disclosure:
      'Switches output format to 9:16 vertical (1080p60 MP4). Optionally applies Vertical Stack camera framing for 9:16 only—your 16:9 camera layout, look, captions, and audio remain untouched.',
  },
  {
    id: 'social-1x1',
    name: 'LinkedIn / X Square Feed',
    destination: '1:1 · 1080p · 60fps MP4',
    aspectRatio: '1:1',
    format: 'mp4',
    resolution: '1080p',
    fps: 60,
    quality: 'high',
    disclosure: 'Sets output format to 1:1 square (1080p60 MP4). Preserves your Studio Look, camera, captions, and audio.',
  },
  {
    id: 'docs-gif',
    name: 'Docs / GitHub README',
    destination: '720px · 15fps Loop GIF',
    aspectRatio: '16:9',
    format: 'gif',
    resolution: '720p',
    fps: 30,
    gifFps: 15,
    quality: 'standard',
    disclosure: 'Configures a 720px 15fps looping GIF export without altering your project styling or camera.',
  },
];
