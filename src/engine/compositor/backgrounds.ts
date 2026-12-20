import type { CanvasStyle } from '../../types/project';
import {
  findGradientPreset,
  GRADIENT_PRESETS,
  type GradientPreset,
} from './gradientPresets';

export { findGradientPreset, GRADIENT_PRESETS, type GradientPreset };

function hexLuminance(hex: string): number {
  const m = hex.trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return 0.1;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function isLightSurface(style: CanvasStyle): boolean {
  if (style.backgroundType === 'solid') {
    return hexLuminance(style.solidColor || '#09090B') > 0.48;
  }
  if (style.backgroundType === 'image') {
    return false;
  }
  return findGradientPreset(style.gradientId).polarity === 'light';
}

export function getSurfaceChromePolarity(style: CanvasStyle): 'light' | 'dark' {
  if (style.chromeTone === 'light') return 'light';
  if (style.chromeTone === 'dark') return 'dark';
  return isLightSurface(style) ? 'light' : 'dark';
}

export function getSurfaceStyleMetadata(style: CanvasStyle): {
  isLight: boolean;
  shadowTint: string;
  borderColor: string;
} {
  if (style.backgroundType === 'gradient') {
    const preset = findGradientPreset(style.gradientId);
    const isLight = preset.polarity === 'light';
    return {
      isLight,
      shadowTint: preset.shadowTint ?? (isLight ? 'rgba(24, 24, 27,' : 'rgba(6, 7, 11,'),
      borderColor:
        preset.borderColor ?? (isLight ? 'rgba(20, 20, 22, 0.10)' : 'rgba(255, 255, 255, 0.16)'),
    };
  }
  const isLight = isLightSurface(style);
  return {
    isLight,
    shadowTint: isLight ? 'rgba(24, 24, 27,' : 'rgba(6, 7, 11,',
    borderColor: isLight ? 'rgba(20, 20, 22, 0.10)' : 'rgba(255, 255, 255, 0.15)',
  };
}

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
    // Ultra-restrained 4/255 micro-texture so surfaces never look noisy or banded
    data[i + 3] = 4;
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
    ctx.fillStyle = style.solidColor || '#09090B';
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
    const preset = findGradientPreset(style.gradientId);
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

    if (isAnim) {
      const g1 = preset.glow1 ?? {
        x: 0.25,
        y: 0.25,
        r: 0.9,
        color: 'rgba(89, 111, 201, 0.16)',
      };
      const g2 = preset.glow2 ?? {
        x: 0.78,
        y: 0.76,
        r: 0.85,
        color: 'rgba(143, 162, 242, 0.12)',
      };
      drawGlow(g1, Math.sin(phase) * 0.12, Math.cos(phase * 0.85) * 0.1);
      drawGlow(g2, Math.cos(phase * 0.9) * 0.11, Math.sin(phase * 1.15) * 0.1);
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
