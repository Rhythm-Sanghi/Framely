import { getEditedDurationMs } from '../../store/useProjectStore';
import {
  DEFAULT_CAPTION_CONFIG,
  DEFAULT_LOWER_THIRD,
  DEFAULT_RETENTION_BAR,
  DEFAULT_SPRING_PHYSICS,
  type Project,
} from '../../types/project';
import { DEFAULT_CURSOR_CONFIG } from '../../types/telemetry';

export interface LookRecipe {
  id: string;
  name: string;
  shortName: string;
  tagline: string;
  swatchCss: string;
  apply: (project: Project) => Project;
}

export const LOOK_RECIPES: LookRecipe[] = [
  {
    id: 'product-hunt-launch',
    name: 'Product Hunt Launch',
    shortName: 'Product Hunt',
    tagline: 'Aurora mesh, Sonoma frame, 3D tilt, Apple Minimal captions & crisp voice',
    swatchCss: 'linear-gradient(135deg, #4f46e5 0%, #9333ea 100%)',
    apply: (project) => ({
      ...project,
      canvasStyle: {
        ...project.canvasStyle,
        aspectRatio: '16:9',
        backgroundType: 'gradient',
        gradientId: 'obsidian-aurora',
        noiseEnabled: true,
        paddingPercent: 7,
        borderRadius: 16,
        shadowIntensity: 0.82,
        insetBorder: true,
        deviceFrame: 'macos-sonoma',
        macWindowChrome: true,
        tiltIntensity: 0.22,
        motionBlurEnabled: true,
        springPhysics: { ...DEFAULT_SPRING_PHYSICS },
      },
      zoomSegments: project.zoomSegments.map((z) => ({ ...z, preset: 'snappy' })),
      captionConfig: {
        ...DEFAULT_CAPTION_CONFIG,
        ...project.captionConfig,
        enabled: true,
        preset: 'apple-minimal',
        verticalPosition: 84,
      },
      retentionBar: {
        ...DEFAULT_RETENTION_BAR,
        ...project.retentionBar,
        enabled: false,
      },
      lowerThird: {
        ...DEFAULT_LOWER_THIRD,
        ...project.lowerThird,
      },
      audioConfig: {
        ...project.audioConfig,
        voiceEnhance: true,
        noiseReduction: true,
        autoLevel: true,
      },
      updatedAt: Date.now(),
    }),
  },
  {
    id: 'x-linkedin-viral',
    name: 'X / LinkedIn Viral',
    shortName: 'Viral Feed',
    tagline: 'High-contrast backdrop, tight 5% frame, Creator Pop captions & top progress bar',
    swatchCss: 'linear-gradient(135deg, #312e81 0%, #6366f1 55%, #ec4899 100%)',
    apply: (project) => ({
      ...project,
      canvasStyle: {
        ...project.canvasStyle,
        aspectRatio: '16:9',
        backgroundType: 'gradient',
        gradientId: 'indigo-velvet',
        noiseEnabled: true,
        paddingPercent: 5,
        borderRadius: 14,
        shadowIntensity: 0.85,
        insetBorder: true,
        deviceFrame: 'macos-sonoma',
        macWindowChrome: true,
        tiltIntensity: 0.14,
        motionBlurEnabled: true,
      },
      zoomSegments: project.zoomSegments.map((z) => ({ ...z, preset: 'snappy' })),
      captionConfig: {
        ...DEFAULT_CAPTION_CONFIG,
        ...project.captionConfig,
        enabled: true,
        preset: 'creator-pop',
        verticalPosition: 82,
        maxWordsPerLine: 4,
      },
      retentionBar: {
        ...DEFAULT_RETENTION_BAR,
        ...project.retentionBar,
        enabled: true,
        position: 'top',
        heightPx: 6,
        color: '#6366f1',
        gradientColor: '#ec4899',
      },
      audioConfig: {
        ...project.audioConfig,
        voiceEnhance: true,
        noiseReduction: true,
        autoLevel: true,
      },
      updatedAt: Date.now(),
    }),
  },
  {
    id: 'minimal-docs',
    name: 'Minimal Docs / GitHub',
    shortName: 'Docs / GitHub',
    tagline: 'Clean Graphite Steel slate, crisp shadow & subtle click ripples for embeds',
    swatchCss: 'linear-gradient(135deg, #18181b 0%, #3f3f46 100%)',
    apply: (project) => ({
      ...project,
      canvasStyle: {
        ...project.canvasStyle,
        aspectRatio: '16:9',
        backgroundType: 'gradient',
        gradientId: 'graphite-steel',
        noiseEnabled: false,
        paddingPercent: 6,
        borderRadius: 12,
        shadowIntensity: 0.62,
        insetBorder: true,
        deviceFrame: 'minimal-browser',
        macWindowChrome: false,
        tiltIntensity: 0,
        motionBlurEnabled: true,
      },
      cursorConfig: {
        ...DEFAULT_CURSOR_CONFIG,
        ...project.cursorConfig,
        enabled: true,
        clickRipples: true,
        motionBlur: true,
      },
      captionConfig: {
        ...DEFAULT_CAPTION_CONFIG,
        ...project.captionConfig,
        enabled: false,
      },
      retentionBar: {
        ...DEFAULT_RETENTION_BAR,
        ...project.retentionBar,
        enabled: false,
      },
      updatedAt: Date.now(),
    }),
  },
  {
    id: 'youtube-tutorial',
    name: 'YouTube Tutorial',
    shortName: 'YouTube',
    tagline: 'Warm Midnight Ocean backdrop, corner webcam, classic subtitles & broadcast EQ',
    swatchCss: 'linear-gradient(135deg, #020617 0%, #1e3a8a 55%, #06b6d4 100%)',
    apply: (project) => ({
      ...project,
      canvasStyle: {
        ...project.canvasStyle,
        aspectRatio: '16:9',
        backgroundType: 'gradient',
        gradientId: 'midnight-ocean',
        noiseEnabled: true,
        paddingPercent: 7,
        borderRadius: 16,
        shadowIntensity: 0.78,
        insetBorder: true,
        deviceFrame: 'macos-sonoma',
        macWindowChrome: true,
        tiltIntensity: 0.08,
      },
      webcamConfig: {
        ...project.webcamConfig,
        corner: 'bottom-right',
        sizePercent: 18,
      },
      captionConfig: {
        ...DEFAULT_CAPTION_CONFIG,
        ...project.captionConfig,
        enabled: true,
        preset: 'subtitle-classic',
        verticalPosition: 86,
        maxWordsPerLine: 6,
      },
      retentionBar: {
        ...DEFAULT_RETENTION_BAR,
        ...project.retentionBar,
        enabled: true,
        position: 'bottom',
        segmentedByChapters: true,
      },
      audioConfig: {
        ...project.audioConfig,
        voiceEnhance: true,
        noiseReduction: true,
        autoLevel: true,
      },
      updatedAt: Date.now(),
    }),
  },
  {
    id: 'reels-shorts',
    name: 'Reels / Shorts 9:16',
    shortName: '9:16 Shorts',
    tagline: 'Vertical 9:16 follow-crop, stacked split cam, centered bold pop captions',
    swatchCss: 'linear-gradient(135deg, #0f172a 0%, #831843 55%, #ec4899 100%)',
    apply: (project) => {
      const totalMs = Math.max(1000, getEditedDurationMs(project.clips));
      const nextLayouts =
        project.media.webcamBlobId && (project.layoutSegments ?? []).length === 0
          ? [{ id: `lay_shorts_${Date.now()}`, startTimeMs: 0, endTimeMs: totalMs, layout: 'split' as const }]
          : project.layoutSegments ?? [];

      return {
        ...project,
        canvasStyle: {
          ...project.canvasStyle,
          aspectRatio: '9:16',
          backgroundType: 'gradient',
          gradientId: 'cyber-magenta',
          noiseEnabled: true,
          paddingPercent: 6,
          borderRadius: 16,
          shadowIntensity: 0.8,
          insetBorder: true,
          smartFollowCrop: true,
          tiltIntensity: 0.1,
        },
        layoutSegments: nextLayouts,
        captionConfig: {
          ...DEFAULT_CAPTION_CONFIG,
          ...project.captionConfig,
          enabled: true,
          preset: 'creator-pop',
          fontSize: 36,
          verticalPosition: 54,
          maxWordsPerLine: 3,
        },
        retentionBar: {
          ...DEFAULT_RETENTION_BAR,
          ...project.retentionBar,
          enabled: true,
          position: 'bottom',
          heightPx: 7,
          color: '#ec4899',
          gradientColor: '#6366f1',
        },
        audioConfig: {
          ...project.audioConfig,
          voiceEnhance: true,
          noiseReduction: true,
          autoLevel: true,
        },
        updatedAt: Date.now(),
      };
    },
  },
  {
    id: 'raw-clean',
    name: 'Raw Clean',
    shortName: 'Raw Clean',
    tagline: 'Minimal borderless screen, zero 3D tilt, zero overlays & clean denoised voice',
    swatchCss: 'linear-gradient(135deg, #09090b 0%, #27272a 100%)',
    apply: (project) => ({
      ...project,
      canvasStyle: {
        ...project.canvasStyle,
        aspectRatio: '16:9',
        backgroundType: 'solid',
        solidColor: '#09090b',
        noiseEnabled: false,
        paddingPercent: 2,
        borderRadius: 8,
        shadowIntensity: 0.35,
        insetBorder: false,
        deviceFrame: 'none',
        macWindowChrome: false,
        tiltIntensity: 0,
      },
      captionConfig: {
        ...DEFAULT_CAPTION_CONFIG,
        ...project.captionConfig,
        enabled: false,
      },
      retentionBar: {
        ...DEFAULT_RETENTION_BAR,
        ...project.retentionBar,
        enabled: false,
      },
      lowerThird: {
        ...DEFAULT_LOWER_THIRD,
        ...project.lowerThird,
        enabled: false,
      },
      audioConfig: {
        ...project.audioConfig,
        voiceEnhance: true,
        noiseReduction: true,
      },
      updatedAt: Date.now(),
    }),
  },
];

export function applyLookRecipe(project: Project, recipe: LookRecipe): Project {
  return recipe.apply(project);
}
