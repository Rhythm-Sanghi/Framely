import {
  DEFAULT_CANVAS_STYLE,
  type CanvasStyle,
  type DeviceFrameType,
  type LookAppearanceSnapshot,
  type Project,
  type WindowChromeTone,
} from '../../types/project';
import { findGradientPreset } from '../compositor/gradientPresets';

export interface LookRecipe {
  id: string;
  name: string;
  shortName: string;
  tagline: string;
  polarity: 'light' | 'dark' | 'neutral';
  swatchCss: string;
  preserveBackdrop?: boolean;
  appearance: {
    backgroundType: CanvasStyle['backgroundType'];
    gradientId: string;
    solidColor: string;
    noiseEnabled: boolean;
    paddingPercent: number;
    borderRadius: number;
    shadowIntensity: number;
    insetBorder: boolean;
    deviceFrame: DeviceFrameType;
    macWindowChrome: boolean;
    chromeTone: WindowChromeTone;
    animatedBackground: boolean;
  };
}

const CLASSIC_LOOKS: LookRecipe[] = [
  {
    id: 'original',
    name: 'Original',
    shortName: 'Original',
    tagline: 'Unstyled source-first presentation with zero artificial framing',
    polarity: 'neutral',
    swatchCss: 'linear-gradient(135deg, #09090B 0%, #141519 100%)',
    appearance: {
      backgroundType: 'solid',
      gradientId: 'obsidian',
      solidColor: '#09090B',
      noiseEnabled: false,
      paddingPercent: 0,
      borderRadius: 0,
      shadowIntensity: 0,
      insetBorder: false,
      deviceFrame: 'none',
      macWindowChrome: false,
      chromeTone: 'auto',
      animatedBackground: false,
    },
  },
  {
    id: 'porcelain',
    name: 'Porcelain',
    shortName: 'Porcelain',
    tagline: 'Warm editorial alabaster with whisper-soft elevation',
    polarity: 'light',
    swatchCss: findGradientPreset('porcelain').css,
    appearance: {
      backgroundType: 'gradient',
      gradientId: 'porcelain',
      solidColor: '#F1EDE4',
      noiseEnabled: false,
      paddingPercent: 6.5,
      borderRadius: 14,
      shadowIntensity: 0.28,
      insetBorder: true,
      deviceFrame: 'none',
      macWindowChrome: false,
      chromeTone: 'light',
      animatedBackground: false,
    },
  },
  {
    id: 'obsidian',
    name: 'Obsidian',
    shortName: 'Obsidian',
    tagline: 'Restrained cinematic charcoal with crisp rim contrast',
    polarity: 'dark',
    swatchCss: findGradientPreset('obsidian').css,
    appearance: {
      backgroundType: 'gradient',
      gradientId: 'obsidian',
      solidColor: '#09090C',
      noiseEnabled: false,
      paddingPercent: 6.5,
      borderRadius: 14,
      shadowIntensity: 0.52,
      insetBorder: true,
      deviceFrame: 'none',
      macWindowChrome: false,
      chromeTone: 'dark',
      animatedBackground: false,
    },
  },
  {
    id: 'periwinkle',
    name: 'Periwinkle',
    shortName: 'Periwinkle',
    tagline: 'Signature Framely B03-R3.1 luminous periwinkle studio surface',
    polarity: 'light',
    swatchCss: findGradientPreset('periwinkle').css,
    appearance: {
      backgroundType: 'gradient',
      gradientId: 'periwinkle',
      solidColor: '#DFE5F8',
      noiseEnabled: false,
      paddingPercent: 6.5,
      borderRadius: 14,
      shadowIntensity: 0.30,
      insetBorder: true,
      deviceFrame: 'none',
      macWindowChrome: false,
      chromeTone: 'light',
      animatedBackground: false,
    },
  },
  {
    id: 'graphite',
    name: 'Graphite',
    shortName: 'Graphite',
    tagline: 'Technical architectural slate with clean minimal bezel',
    polarity: 'dark',
    swatchCss: findGradientPreset('graphite').css,
    appearance: {
      backgroundType: 'gradient',
      gradientId: 'graphite',
      solidColor: '#242830',
      noiseEnabled: false,
      paddingPercent: 5.5,
      borderRadius: 12,
      shadowIntensity: 0.44,
      insetBorder: true,
      deviceFrame: 'minimal',
      macWindowChrome: false,
      chromeTone: 'dark',
      animatedBackground: false,
    },
  },
  {
    id: 'sandstone',
    name: 'Sandstone',
    shortName: 'Sandstone',
    tagline: 'Warm architectural limestone for product & editorial demos',
    polarity: 'light',
    swatchCss: findGradientPreset('sandstone').css,
    appearance: {
      backgroundType: 'gradient',
      gradientId: 'sandstone',
      solidColor: '#DBD1C2',
      noiseEnabled: false,
      paddingPercent: 6.5,
      borderRadius: 14,
      shadowIntensity: 0.30,
      insetBorder: true,
      deviceFrame: 'none',
      macWindowChrome: false,
      chromeTone: 'light',
      animatedBackground: false,
    },
  },
  {
    id: 'glacier',
    name: 'Glacier',
    shortName: 'Glacier',
    tagline: 'Cool daylight mist for dark IDEs and modern SaaS interfaces',
    polarity: 'light',
    swatchCss: findGradientPreset('glacier').css,
    appearance: {
      backgroundType: 'gradient',
      gradientId: 'glacier',
      solidColor: '#E4EDF6',
      noiseEnabled: false,
      paddingPercent: 6.5,
      borderRadius: 14,
      shadowIntensity: 0.28,
      insetBorder: true,
      deviceFrame: 'none',
      macWindowChrome: false,
      chromeTone: 'light',
      animatedBackground: false,
    },
  },
  {
    id: 'midnight',
    name: 'Midnight',
    shortName: 'Midnight',
    tagline: 'Sophisticated deep-blue cinema with subtle zenith depth',
    polarity: 'dark',
    swatchCss: findGradientPreset('midnight').css,
    appearance: {
      backgroundType: 'gradient',
      gradientId: 'midnight',
      solidColor: '#0B1428',
      noiseEnabled: false,
      paddingPercent: 6.5,
      borderRadius: 14,
      shadowIntensity: 0.52,
      insetBorder: true,
      deviceFrame: 'none',
      macWindowChrome: false,
      chromeTone: 'dark',
      animatedBackground: false,
    },
  },
  {
    id: 'aurora',
    name: 'Aurora',
    shortName: 'Aurora',
    tagline: 'Restrained soft lavender-to-blush atmospheric color',
    polarity: 'light',
    swatchCss: findGradientPreset('aurora').css,
    appearance: {
      backgroundType: 'gradient',
      gradientId: 'aurora',
      solidColor: '#EAE6F5',
      noiseEnabled: false,
      paddingPercent: 6.5,
      borderRadius: 14,
      shadowIntensity: 0.28,
      insetBorder: true,
      deviceFrame: 'none',
      macWindowChrome: false,
      chromeTone: 'light',
      animatedBackground: false,
    },
  },
  {
    id: 'espresso',
    name: 'Espresso',
    shortName: 'Espresso',
    tagline: 'Warm umber cinema with subtle studio bronze depth',
    polarity: 'dark',
    swatchCss: findGradientPreset('espresso').css,
    appearance: {
      backgroundType: 'gradient',
      gradientId: 'espresso',
      solidColor: '#1E1714',
      noiseEnabled: false,
      paddingPercent: 6.5,
      borderRadius: 14,
      shadowIntensity: 0.48,
      insetBorder: true,
      deviceFrame: 'none',
      macWindowChrome: false,
      chromeTone: 'dark',
      animatedBackground: false,
    },
  },
];

const originalFraming = CLASSIC_LOOKS[0].appearance;

export const PURPOSE_LOOKS: readonly LookRecipe[] = [
  {
    id: 'product-demo', name: 'Product Demo', shortName: 'Product Demo',
    tagline: 'A browser frame, generous margins, and a soft shadow.',
    polarity: 'neutral', swatchCss: CLASSIC_LOOKS[0].swatchCss, preserveBackdrop: true,
    appearance: { ...originalFraming, paddingPercent: 11, borderRadius: 22, shadowIntensity: 0.64, insetBorder: true, deviceFrame: 'minimal-browser' },
  },
  {
    id: 'tutorial', name: 'Tutorial', shortName: 'Tutorial',
    tagline: 'A larger screen with a quiet outline so small controls stay readable.',
    polarity: 'neutral', swatchCss: CLASSIC_LOOKS[0].swatchCss, preserveBackdrop: true,
    appearance: { ...originalFraming, paddingPercent: 5, borderRadius: 9, shadowIntensity: 0.18, insetBorder: true },
  },
  {
    id: 'minimal', name: 'Minimal', shortName: 'Minimal',
    tagline: 'Zero added padding, square corners, and no shadow.',
    polarity: 'neutral', swatchCss: CLASSIC_LOOKS[0].swatchCss, preserveBackdrop: true,
    appearance: { ...originalFraming, paddingPercent: 0, borderRadius: 0 },
  },
];

export const LOOK_RECIPES = [...CLASSIC_LOOKS, ...PURPOSE_LOOKS];

function lookStyle(recipe: LookRecipe): Partial<CanvasStyle> {
  const appearance = recipe.appearance;
  if (!recipe.preserveBackdrop) return appearance;
  return {
    paddingPercent: appearance.paddingPercent,
    borderRadius: appearance.borderRadius,
    shadowIntensity: appearance.shadowIntensity,
    insetBorder: appearance.insetBorder,
    deviceFrame: appearance.deviceFrame,
    macWindowChrome: appearance.macWindowChrome,
    chromeTone: appearance.chromeTone,
  };
}

export function findLookRecipe(lookId: string): LookRecipe | undefined {
  return LOOK_RECIPES.find((r) => r.id === lookId);
}

export function captureLookAppearanceSnapshot(style: CanvasStyle): LookAppearanceSnapshot {
  return {
    backgroundType: style.backgroundType,
    gradientId: style.gradientId,
    solidColor: style.solidColor,
    customImageId: style.customImageId,
    customImageBlur: style.customImageBlur,
    noiseEnabled: style.noiseEnabled,
    paddingPercent: style.paddingPercent,
    borderRadius: style.borderRadius,
    shadowIntensity: style.shadowIntensity,
    insetBorder: style.insetBorder,
    deviceFrame: style.deviceFrame,
    macWindowChrome: style.macWindowChrome,
    chromeTone: style.chromeTone,
    animatedBackground: style.animatedBackground,
    animationSpeed: style.animationSpeed,
  };
}

export function isAppearanceCustomizedFromLook(style: CanvasStyle, look: LookRecipe): boolean {
  const a = look.appearance;
  return (
    (!look.preserveBackdrop && (
      style.backgroundType !== a.backgroundType ||
      (a.backgroundType === 'gradient' && style.gradientId !== a.gradientId) ||
      (a.backgroundType === 'solid' && style.solidColor !== a.solidColor) ||
      style.noiseEnabled !== a.noiseEnabled ||
      Boolean(style.animatedBackground) !== a.animatedBackground
    )) ||
    Math.abs(style.paddingPercent - a.paddingPercent) > 0.01 ||
    Math.abs(style.borderRadius - a.borderRadius) > 0.01 ||
    Math.abs(style.shadowIntensity - a.shadowIntensity) > 0.01 ||
    style.insetBorder !== a.insetBorder ||
    style.deviceFrame !== a.deviceFrame ||
    Boolean(style.macWindowChrome) !== a.macWindowChrome ||
    (style.chromeTone ?? 'auto') !== a.chromeTone
  );
}

/**
 * Applies a Studio Look non-destructively: modifies ONLY aesthetic canvas/frame appearance.
 * Preserves aspectRatio, camera placement, layoutSegments, captions, audio, clips, and overlays.
 */
export function applyLookRecipe(project: Project, recipe: LookRecipe): Project {
  const previousAppearance =
    project.appliedLook?.previousAppearance ?? captureLookAppearanceSnapshot(project.canvasStyle);

  return {
    ...project,
    canvasStyle: {
      ...project.canvasStyle,
      ...lookStyle(recipe),
    },
    appliedLook:
      recipe.id === 'original'
        ? null
        : {
            lookId: recipe.id,
            customized: false,
            appliedAt: Date.now(),
            previousAppearance,
          },
    updatedAt: Date.now(),
  };
}

/**
 * Removes the applied look styling (returning to Original source-first framing)
 * without altering recorded media, timeline edits, camera composition, captions, audio, or overlays.
 */
export function removeLookFromProject(project: Project): Project {
  const original = LOOK_RECIPES[0];
  return {
    ...project,
    canvasStyle: {
      ...project.canvasStyle,
      ...original.appearance,
    },
    appliedLook: null,
    updatedAt: Date.now(),
  };
}

/**
 * Restores the appearance captured immediately before the current Studio Look was applied.
 */
export function restorePreviousAppearance(project: Project): Project {
  const prev = project.appliedLook?.previousAppearance;
  if (!prev) {
    return resetVisualAppearance(project);
  }
  return {
    ...project,
    canvasStyle: {
      ...project.canvasStyle,
      ...prev,
    },
    appliedLook: null,
    updatedAt: Date.now(),
  };
}

/**
 * Resets visual styling to documented studio defaults without touching format, camera, clips, captions, or audio.
 */
export function resetVisualAppearance(project: Project): Project {
  return {
    ...project,
    canvasStyle: {
      ...project.canvasStyle,
      backgroundType: DEFAULT_CANVAS_STYLE.backgroundType,
      gradientId: DEFAULT_CANVAS_STYLE.gradientId,
      solidColor: DEFAULT_CANVAS_STYLE.solidColor,
      customImageId: undefined,
      customImageBlur: DEFAULT_CANVAS_STYLE.customImageBlur,
      noiseEnabled: DEFAULT_CANVAS_STYLE.noiseEnabled,
      paddingPercent: DEFAULT_CANVAS_STYLE.paddingPercent,
      borderRadius: DEFAULT_CANVAS_STYLE.borderRadius,
      shadowIntensity: DEFAULT_CANVAS_STYLE.shadowIntensity,
      insetBorder: DEFAULT_CANVAS_STYLE.insetBorder,
      deviceFrame: DEFAULT_CANVAS_STYLE.deviceFrame,
      macWindowChrome: DEFAULT_CANVAS_STYLE.macWindowChrome,
      chromeTone: DEFAULT_CANVAS_STYLE.chromeTone,
      animatedBackground: DEFAULT_CANVAS_STYLE.animatedBackground,
      animationSpeed: DEFAULT_CANVAS_STYLE.animationSpeed,
      tiltIntensity: DEFAULT_CANVAS_STYLE.tiltIntensity,
    },
    appliedLook: null,
    updatedAt: Date.now(),
  };
}
