import type { CanvasStyle } from '../../types/project';

export interface GradientPreset {
  id: string;
  name: string;
  css: string;
  stops: { offset: number; color: string }[];
  glow1?: { x: number; y: number; r: number; color: string };
  glow2?: { x: number; y: number; r: number; color: string };
}

export const GRADIENT_PRESETS: GradientPreset[] = [
  {
    id: 'obsidian-aurora',
    name: 'Obsidian Aurora',
    css: 'radial-gradient(at 20% 20%, #4f46e5 0%, transparent 55%), radial-gradient(at 80% 80%, #9333ea 0%, transparent 55%), linear-gradient(135deg, #09090b 0%, #1e1b4b 100%)',
    stops: [
      { offset: 0, color: '#09090b' },
      { offset: 1, color: '#1e1b4b' },
    ],
    glow1: { x: 0.2, y: 0.2, r: 0.75, color: 'rgba(99, 102, 241, 0.55)' },
    glow2: { x: 0.82, y: 0.8, r: 0.7, color: 'rgba(168, 85, 247, 0.45)' },
  },
  {
    id: 'indigo-velvet',
    name: 'Indigo Velvet',
    css: 'linear-gradient(135deg, #312e81 0%, #6366f1 50%, #a855f7 100%)',
    stops: [
      { offset: 0, color: '#312e81' },
      { offset: 0.5, color: '#6366f1' },
      { offset: 1, color: '#a855f7' },
    ],
    glow1: { x: 0.25, y: 0.25, r: 0.65, color: 'rgba(199, 210, 254, 0.28)' },
  },
  {
    id: 'sunset-peach',
    name: 'Sunset Peach',
    css: 'linear-gradient(135deg, #ff7e5f 0%, #feb47b 50%, #ff5e62 100%)',
    stops: [
      { offset: 0, color: '#f97316' },
      { offset: 0.5, color: '#fb7185' },
      { offset: 1, color: '#9333ea' },
    ],
    glow1: { x: 0.2, y: 0.15, r: 0.6, color: 'rgba(253, 224, 71, 0.35)' },
  },
  {
    id: 'emerald-mist',
    name: 'Emerald Mist',
    css: 'linear-gradient(135deg, #064e3b 0%, #0d9488 55%, #38bdf8 100%)',
    stops: [
      { offset: 0, color: '#064e3b' },
      { offset: 0.55, color: '#0d9488' },
      { offset: 1, color: '#38bdf8' },
    ],
    glow2: { x: 0.8, y: 0.2, r: 0.6, color: 'rgba(110, 231, 183, 0.35)' },
  },
  {
    id: 'cyber-magenta',
    name: 'Cyber Magenta',
    css: 'linear-gradient(135deg, #0f172a 0%, #831843 55%, #ec4899 100%)',
    stops: [
      { offset: 0, color: '#0f172a' },
      { offset: 0.55, color: '#831843' },
      { offset: 1, color: '#ec4899' },
    ],
    glow1: { x: 0.15, y: 0.85, r: 0.7, color: 'rgba(56, 189, 248, 0.35)' },
  },
  {
    id: 'nordic-ice',
    name: 'Nordic Ice',
    css: 'linear-gradient(135deg, #cbd5e1 0%, #93c5fd 50%, #c4b5fd 100%)',
    stops: [
      { offset: 0, color: '#e2e8f0' },
      { offset: 0.5, color: '#93c5fd' },
      { offset: 1, color: '#c4b5fd' },
    ],
  },
  {
    id: 'amber-dusk',
    name: 'Amber Dusk',
    css: 'linear-gradient(135deg, #18181b 0%, #7c2d12 55%, #f59e0b 100%)',
    stops: [
      { offset: 0, color: '#18181b' },
      { offset: 0.55, color: '#7c2d12' },
      { offset: 1, color: '#f59e0b' },
    ],
  },
  {
    id: 'midnight-ocean',
    name: 'Midnight Ocean',
    css: 'linear-gradient(135deg, #020617 0%, #1e3a8a 55%, #06b6d4 100%)',
    stops: [
      { offset: 0, color: '#020617' },
      { offset: 0.55, color: '#1e3a8a' },
      { offset: 1, color: '#06b6d4' },
    ],
    glow1: { x: 0.75, y: 0.25, r: 0.65, color: 'rgba(56, 189, 248, 0.4)' },
  },
  {
    id: 'rose-quartz',
    name: 'Rose Quartz',
    css: 'linear-gradient(135deg, #fdf2f8 0%, #fbcfe8 48%, #ddd6fe 100%)',
    stops: [
      { offset: 0, color: '#fdf2f8' },
      { offset: 0.5, color: '#fbcfe8' },
      { offset: 1, color: '#ddd6fe' },
    ],
  },
  {
    id: 'graphite-steel',
    name: 'Graphite Steel',
    css: 'linear-gradient(135deg, #18181b 0%, #27272a 50%, #3f3f46 100%)',
    stops: [
      { offset: 0, color: '#09090b' },
      { offset: 0.5, color: '#27272a' },
      { offset: 1, color: '#3f3f46' },
    ],
    glow1: { x: 0.5, y: 0.1, r: 0.7, color: 'rgba(255, 255, 255, 0.08)' },
  },
  {
    id: 'crimson-glow',
    name: 'Crimson Glow',
    css: 'linear-gradient(135deg, #1c1917 0%, #7f1d1d 55%, #ef4444 100%)',
    stops: [
      { offset: 0, color: '#1c1917' },
      { offset: 0.55, color: '#7f1d1d' },
      { offset: 1, color: '#ef4444' },
    ],
  },
  {
    id: 'mint-breeze',
    name: 'Mint Breeze',
    css: 'linear-gradient(135deg, #d1fae5 0%, #6ee7b7 50%, #3b82f6 100%)',
    stops: [
      { offset: 0, color: '#d1fae5' },
      { offset: 0.5, color: '#6ee7b7' },
      { offset: 1, color: '#3b82f6' },
    ],
  },
  {
    id: 'royal-amethyst',
    name: 'Royal Amethyst',
    css: 'linear-gradient(135deg, #1e1b4b 0%, #581c87 55%, #c084fc 100%)',
    stops: [
      { offset: 0, color: '#1e1b4b' },
      { offset: 0.55, color: '#581c87' },
      { offset: 1, color: '#c084fc' },
    ],
  },
];

const patternByCtx = new WeakMap<
  CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  CanvasPattern
>();

let noiseSourceCanvas: HTMLCanvasElement | OffscreenCanvas | null = null;
function getNoiseCanvas(): HTMLCanvasElement | OffscreenCanvas {
  if (noiseSourceCanvas) return noiseSourceCanvas;
  const size = 128;
  noiseSourceCanvas =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(size, size)
      : Object.assign(document.createElement('canvas'), { width: size, height: size });
  const nCtx = noiseSourceCanvas.getContext('2d') as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D
    | null;
  if (!nCtx) return noiseSourceCanvas;

  const imgData = nCtx.createImageData(size, size);
  const data = imgData.data;
  let seed = 1337;
  for (let i = 0; i < data.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    const val = (seed & 0xff) > 128 ? 255 : 0;
    data[i] = val;
    data[i + 1] = val;
    data[i + 2] = val;
    data[i + 3] = 10;
  }
  nCtx.putImageData(imgData, 0, 0);
  return noiseSourceCanvas;
}

function getNoisePattern(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
): CanvasPattern | null {
  const existing = patternByCtx.get(ctx);
  if (existing) return existing;
  const created = ctx.createPattern(getNoiseCanvas(), 'repeat');
  if (created) patternByCtx.set(ctx, created);
  return created;
}

let staticBgCanvas: HTMLCanvasElement | OffscreenCanvas | null = null;
let staticBgKey = '';
let staticBgCustomImageRef: CanvasImageSource | null | undefined = undefined;

function renderBackgroundRaw(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  style: CanvasStyle,
  customImage?: CanvasImageSource | null,
  timeMs = 0
): void {
  if (style.backgroundType === 'solid') {
    ctx.fillStyle = style.solidColor || '#111827';
    ctx.fillRect(0, 0, width, height);
  } else if (style.backgroundType === 'image' && customImage) {
    ctx.save();
    if (style.customImageBlur > 0) {
      ctx.filter = `blur(${style.customImageBlur}px)`;
    }
    const imgW =
      customImage instanceof HTMLImageElement
        ? customImage.naturalWidth
        : (customImage as ImageBitmap).width;
    const imgH =
      customImage instanceof HTMLImageElement
        ? customImage.naturalHeight
        : (customImage as ImageBitmap).height;

    const scale = Math.max(width / Math.max(1, imgW), height / Math.max(1, imgH)) * 1.06;
    const drawW = imgW * scale;
    const drawH = imgH * scale;
    ctx.drawImage(customImage, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
    ctx.restore();
  } else {
    const preset =
      GRADIENT_PRESETS.find((g) => g.id === style.gradientId) ?? GRADIENT_PRESETS[0];
    const grad = ctx.createLinearGradient(0, 0, width, height);
    for (const stop of preset.stops) {
      grad.addColorStop(stop.offset, stop.color);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    const drawGlow = (glow?: { x: number; y: number; r: number; color: string }, dx = 0, dy = 0) => {
      if (!glow) return;
      const gx = (glow.x + dx) * width;
      const gy = (glow.y + dy) * height;
      const gr = glow.r * Math.max(width, height);
      const rad = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
      rad.addColorStop(0, glow.color);
      rad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rad;
      ctx.fillRect(0, 0, width, height);
    };

    const isAnim = Boolean(style.animatedBackground);
    const speed = style.animationSpeed ?? 1.0;
    const phase = isAnim ? (timeMs / 1000) * speed * 0.65 : 0;

    const glow1 = preset.glow1 ?? {
      x: 0.25,
      y: 0.25,
      r: 0.65,
      color: 'rgba(99, 102, 241, 0.42)',
    };
    const glow2 = preset.glow2 ?? {
      x: 0.78,
      y: 0.76,
      r: 0.62,
      color: 'rgba(168, 85, 247, 0.32)',
    };

    if (isAnim) {
      drawGlow(glow1, Math.sin(phase) * 0.16, Math.cos(phase * 0.85) * 0.14);
      drawGlow(glow2, Math.cos(phase * 0.9) * 0.15, Math.sin(phase * 1.15) * 0.13);
    } else {
      drawGlow(preset.glow1);
      drawGlow(preset.glow2);
    }
  }

  if (style.noiseEnabled) {
    const pattern = getNoisePattern(ctx);
    if (pattern) {
      ctx.save();
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }
}

export function drawBackground(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  style: CanvasStyle,
  customImage?: CanvasImageSource | null,
  timeMs = 0
): void {
  if (style.animatedBackground && style.backgroundType === 'gradient') {
    renderBackgroundRaw(ctx, width, height, style, customImage, timeMs);
    return;
  }

  const key = `${width}x${height}|${style.backgroundType}|${style.gradientId}|${style.solidColor}|${style.customImageId ?? ''}|${style.customImageBlur}|${style.noiseEnabled}`;
  if (
    !staticBgCanvas ||
    staticBgCanvas.width !== width ||
    staticBgCanvas.height !== height ||
    staticBgKey !== key ||
    staticBgCustomImageRef !== customImage
  ) {
    staticBgCanvas =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(width, height)
        : Object.assign(document.createElement('canvas'), { width, height });
    staticBgKey = key;
    staticBgCustomImageRef = customImage;
    const bgCtx = staticBgCanvas.getContext('2d') as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D
      | null;
    if (bgCtx) {
      bgCtx.clearRect(0, 0, width, height);
      renderBackgroundRaw(bgCtx, width, height, style, customImage, timeMs);
    }
  }

  if (staticBgCanvas) {
    ctx.drawImage(staticBgCanvas, 0, 0);
  } else {
    renderBackgroundRaw(ctx, width, height, style, customImage, timeMs);
  }
}
