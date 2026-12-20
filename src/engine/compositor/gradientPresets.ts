export interface GradientPreset {
  id: string;
  name: string;
  css: string;
  polarity: 'light' | 'dark';
  stops: { offset: number; color: string }[];
  glow1?: { x: number; y: number; r: number; color: string };
  glow2?: { x: number; y: number; r: number; color: string };
  shadowTint?: string;
  borderColor?: string;
}

/**
 * Curated studio surfaces crafted for balanced contrast, natural elevation,
 * and readability across light and dark recordings.
 */
export const GRADIENT_PRESETS: GradientPreset[] = [
  {
    id: 'periwinkle',
    name: 'Periwinkle Signature',
    polarity: 'light',
    css: 'radial-gradient(at 22% 16%, rgba(255,255,255,0.52) 0%, transparent 72%), linear-gradient(135deg, #EDF0FB 0%, #DFE5F8 52%, #CDD6F3 100%)',
    stops: [
      { offset: 0, color: '#EDF0FB' },
      { offset: 0.52, color: '#DFE5F8' },
      { offset: 1, color: '#CDD6F3' },
    ],
    glow1: { x: 0.22, y: 0.16, r: 1.15, color: 'rgba(255, 255, 255, 0.50)' },
    glow2: { x: 0.85, y: 0.88, r: 0.95, color: 'rgba(89, 111, 201, 0.14)' },
    shadowTint: 'rgba(41, 53, 102,',
    borderColor: 'rgba(89, 111, 201, 0.22)',
  },
  {
    id: 'porcelain',
    name: 'Porcelain Alabaster',
    polarity: 'light',
    css: 'linear-gradient(135deg, #F8F6F1 0%, #F1EDE4 55%, #E9E3D7 100%)',
    stops: [
      { offset: 0, color: '#F8F6F1' },
      { offset: 0.55, color: '#F1EDE4' },
      { offset: 1, color: '#E9E3D7' },
    ],
    glow1: { x: 0.25, y: 0.18, r: 1.2, color: 'rgba(255, 254, 250, 0.44)' },
    shadowTint: 'rgba(24, 24, 27,',
    borderColor: 'rgba(20, 20, 22, 0.09)',
  },
  {
    id: 'obsidian',
    name: 'Obsidian Studio',
    polarity: 'dark',
    css: 'linear-gradient(135deg, #09090C 0%, #111218 60%, #171921 100%)',
    stops: [
      { offset: 0, color: '#09090C' },
      { offset: 0.6, color: '#111218' },
      { offset: 1, color: '#171921' },
    ],
    glow1: { x: 0.5, y: 0.08, r: 0.9, color: 'rgba(255, 255, 255, 0.04)' },
    shadowTint: 'rgba(5, 6, 10,',
    borderColor: 'rgba(255, 255, 255, 0.13)',
  },
  {
    id: 'graphite',
    name: 'Graphite Slate',
    polarity: 'dark',
    css: 'linear-gradient(135deg, #1E2128 0%, #262A33 55%, #303540 100%)',
    stops: [
      { offset: 0, color: '#1E2128' },
      { offset: 0.55, color: '#262A33' },
      { offset: 1, color: '#303540' },
    ],
    glow1: { x: 0.5, y: 0.1, r: 0.9, color: 'rgba(255, 255, 255, 0.05)' },
    shadowTint: 'rgba(6, 7, 11,',
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  {
    id: 'sandstone',
    name: 'Sandstone Warmth',
    polarity: 'light',
    css: 'linear-gradient(135deg, #E7E0D5 0%, #DBD1C2 55%, #CEC1AE 100%)',
    stops: [
      { offset: 0, color: '#E7E0D5' },
      { offset: 0.55, color: '#DBD1C2' },
      { offset: 1, color: '#CEC1AE' },
    ],
    glow1: { x: 0.25, y: 0.2, r: 1.15, color: 'rgba(255, 249, 240, 0.34)' },
    shadowTint: 'rgba(34, 29, 23,',
    borderColor: 'rgba(28, 25, 23, 0.11)',
  },
  {
    id: 'glacier',
    name: 'Glacier Daylight',
    polarity: 'light',
    css: 'linear-gradient(135deg, #F1F6FA 0%, #E4EDF6 55%, #D5E2F0 100%)',
    stops: [
      { offset: 0, color: '#F1F6FA' },
      { offset: 0.55, color: '#E4EDF6' },
      { offset: 1, color: '#D5E2F0' },
    ],
    glow1: { x: 0.72, y: 0.18, r: 1.15, color: 'rgba(255, 255, 255, 0.48)' },
    shadowTint: 'rgba(15, 23, 42,',
    borderColor: 'rgba(15, 23, 42, 0.09)',
  },
  {
    id: 'midnight',
    name: 'Midnight Cinema',
    polarity: 'dark',
    css: 'linear-gradient(135deg, #060A15 0%, #0B1428 55%, #122040 100%)',
    stops: [
      { offset: 0, color: '#060A15' },
      { offset: 0.55, color: '#0B1428' },
      { offset: 1, color: '#122040' },
    ],
    glow1: { x: 0.78, y: 0.18, r: 1.0, color: 'rgba(64, 106, 184, 0.16)' },
    shadowTint: 'rgba(4, 7, 16,',
    borderColor: 'rgba(148, 179, 232, 0.18)',
  },
  {
    id: 'aurora',
    name: 'Soft Aurora',
    polarity: 'light',
    css: 'linear-gradient(135deg, #EAE6F5 0%, #DFEAEF 50%, #EFE2DC 100%)',
    stops: [
      { offset: 0, color: '#EAE6F5' },
      { offset: 0.5, color: '#DFEAEF' },
      { offset: 1, color: '#EFE2DC' },
    ],
    glow1: { x: 0.18, y: 0.22, r: 1.0, color: 'rgba(143, 162, 242, 0.18)' },
    glow2: { x: 0.82, y: 0.78, r: 0.95, color: 'rgba(218, 168, 154, 0.18)' },
    shadowTint: 'rgba(30, 27, 54,',
    borderColor: 'rgba(30, 27, 54, 0.09)',
  },
  {
    id: 'espresso',
    name: 'Espresso Umber',
    polarity: 'dark',
    css: 'linear-gradient(135deg, #140F0D 0%, #1E1714 55%, #291F1A 100%)',
    stops: [
      { offset: 0, color: '#140F0D' },
      { offset: 0.55, color: '#1E1714' },
      { offset: 1, color: '#291F1A' },
    ],
    glow1: { x: 0.24, y: 0.2, r: 1.0, color: 'rgba(202, 158, 118, 0.12)' },
    shadowTint: 'rgba(10, 7, 5,',
    borderColor: 'rgba(235, 214, 194, 0.15)',
  },
];

// Preserved for backwards compatibility with v1/v2.0.1 saved projects and .framely archives
const LEGACY_GRADIENT_PRESETS: GradientPreset[] = [
  {
    id: 'obsidian-aurora',
    name: 'Obsidian Aurora (Legacy)',
    polarity: 'dark',
    css: 'linear-gradient(135deg, #09090b 0%, #1e1b4b 100%)',
    stops: [
      { offset: 0, color: '#09090b' },
      { offset: 1, color: '#1e1b4b' },
    ],
    glow1: { x: 0.2, y: 0.2, r: 0.85, color: 'rgba(89, 111, 201, 0.28)' },
    glow2: { x: 0.82, y: 0.8, r: 0.8, color: 'rgba(143, 162, 242, 0.18)' },
  },
  {
    id: 'indigo-velvet',
    name: 'Indigo Velvet (Legacy)',
    polarity: 'dark',
    css: 'linear-gradient(135deg, #312e81 0%, #6366f1 50%, #a855f7 100%)',
    stops: [
      { offset: 0, color: '#312e81' },
      { offset: 0.5, color: '#6366f1' },
      { offset: 1, color: '#a855f7' },
    ],
  },
  {
    id: 'sunset-peach',
    name: 'Sunset Peach (Legacy)',
    polarity: 'dark',
    css: 'linear-gradient(135deg, #f97316 0%, #fb7185 50%, #9333ea 100%)',
    stops: [
      { offset: 0, color: '#f97316' },
      { offset: 0.5, color: '#fb7185' },
      { offset: 1, color: '#9333ea' },
    ],
  },
  {
    id: 'emerald-mist',
    name: 'Emerald Mist (Legacy)',
    polarity: 'dark',
    css: 'linear-gradient(135deg, #064e3b 0%, #0d9488 55%, #38bdf8 100%)',
    stops: [
      { offset: 0, color: '#064e3b' },
      { offset: 0.55, color: '#0d9488' },
      { offset: 1, color: '#38bdf8' },
    ],
  },
  {
    id: 'cyber-magenta',
    name: 'Cyber Magenta (Legacy)',
    polarity: 'dark',
    css: 'linear-gradient(135deg, #0f172a 0%, #831843 55%, #ec4899 100%)',
    stops: [
      { offset: 0, color: '#0f172a' },
      { offset: 0.55, color: '#831843' },
      { offset: 1, color: '#ec4899' },
    ],
  },
  {
    id: 'nordic-ice',
    name: 'Nordic Ice (Legacy)',
    polarity: 'light',
    css: 'linear-gradient(135deg, #e2e8f0 0%, #93c5fd 50%, #c4b5fd 100%)',
    stops: [
      { offset: 0, color: '#e2e8f0' },
      { offset: 0.5, color: '#93c5fd' },
      { offset: 1, color: '#c4b5fd' },
    ],
  },
  {
    id: 'amber-dusk',
    name: 'Amber Dusk (Legacy)',
    polarity: 'dark',
    css: 'linear-gradient(135deg, #18181b 0%, #7c2d12 55%, #f59e0b 100%)',
    stops: [
      { offset: 0, color: '#18181b' },
      { offset: 0.55, color: '#7c2d12' },
      { offset: 1, color: '#f59e0b' },
    ],
  },
  {
    id: 'midnight-ocean',
    name: 'Midnight Ocean (Legacy)',
    polarity: 'dark',
    css: 'linear-gradient(135deg, #020617 0%, #1e3a8a 55%, #06b6d4 100%)',
    stops: [
      { offset: 0, color: '#020617' },
      { offset: 0.55, color: '#1e3a8a' },
      { offset: 1, color: '#06b6d4' },
    ],
  },
  {
    id: 'rose-quartz',
    name: 'Rose Quartz (Legacy)',
    polarity: 'light',
    css: 'linear-gradient(135deg, #fdf2f8 0%, #fbcfe8 48%, #ddd6fe 100%)',
    stops: [
      { offset: 0, color: '#fdf2f8' },
      { offset: 0.5, color: '#fbcfe8' },
      { offset: 1, color: '#ddd6fe' },
    ],
  },
  {
    id: 'graphite-steel',
    name: 'Graphite Steel (Legacy)',
    polarity: 'dark',
    css: 'linear-gradient(135deg, #09090b 0%, #27272a 50%, #3f3f46 100%)',
    stops: [
      { offset: 0, color: '#09090b' },
      { offset: 0.5, color: '#27272a' },
      { offset: 1, color: '#3f3f46' },
    ],
  },
  {
    id: 'crimson-glow',
    name: 'Crimson Glow (Legacy)',
    polarity: 'dark',
    css: 'linear-gradient(135deg, #1c1917 0%, #7f1d1d 55%, #ef4444 100%)',
    stops: [
      { offset: 0, color: '#1c1917' },
      { offset: 0.55, color: '#7f1d1d' },
      { offset: 1, color: '#ef4444' },
    ],
  },
  {
    id: 'mint-breeze',
    name: 'Mint Breeze (Legacy)',
    polarity: 'light',
    css: 'linear-gradient(135deg, #d1fae5 0%, #6ee7b7 50%, #3b82f6 100%)',
    stops: [
      { offset: 0, color: '#d1fae5' },
      { offset: 0.5, color: '#6ee7b7' },
      { offset: 1, color: '#3b82f6' },
    ],
  },
  {
    id: 'royal-amethyst',
    name: 'Royal Amethyst (Legacy)',
    polarity: 'dark',
    css: 'linear-gradient(135deg, #1e1b4b 0%, #581c87 55%, #c084fc 100%)',
    stops: [
      { offset: 0, color: '#1e1b4b' },
      { offset: 0.55, color: '#581c87' },
      { offset: 1, color: '#c084fc' },
    ],
  },
];

export function findGradientPreset(gradientId: string): GradientPreset {
  return (
    GRADIENT_PRESETS.find((g) => g.id === gradientId) ??
    LEGACY_GRADIENT_PRESETS.find((g) => g.id === gradientId) ??
    GRADIENT_PRESETS[2] // Obsidian Studio fallback
  );
}
