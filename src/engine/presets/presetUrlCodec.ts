import type {
  BrandPreset,
  CanvasStyle,
  CaptionConfig,
  Project,
  RetentionBarConfig,
  WebcamConfig,
} from '../../types/project';
import type { CursorConfig } from '../../types/telemetry';

export interface SharedPresetPayload {
  v: 1;
  name: string;
  canvasStyle: Partial<CanvasStyle>;
  webcamConfig: Partial<WebcamConfig>;
  captionConfig: Partial<CaptionConfig>;
  cursorConfig: Partial<CursorConfig>;
  retentionBar?: Partial<RetentionBarConfig>;
}

const HASH_PREFIX = '#preset=v1.';
const MAX_HASH_LENGTH = 4096;

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function extractShareablePreset(project: Project, customName?: string): SharedPresetPayload {
  const { customImageId: _omitBg, ...safeCanvasStyle } = project.canvasStyle;
  return {
    v: 1,
    name: (customName || project.title || 'Shared Framely Look').slice(0, 64),
    canvasStyle: safeCanvasStyle,
    webcamConfig: {
      corner: project.webcamConfig.corner,
      shape: project.webcamConfig.shape,
      sizePercent: project.webcamConfig.sizePercent,
      borderWidth: project.webcamConfig.borderWidth,
      borderColor: project.webcamConfig.borderColor,
      bgMode: project.webcamConfig.bgMode,
    },
    captionConfig: project.captionConfig ? { ...project.captionConfig } : {},
    cursorConfig: project.cursorConfig ? { ...project.cursorConfig } : {},
    retentionBar: project.retentionBar ? { ...project.retentionBar } : undefined,
  };
}

export function encodePresetToHash(project: Project, customName?: string): string {
  const payload = extractShareablePreset(project, customName);
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const hash = `${HASH_PREFIX}${toBase64Url(bytes)}`;
  if (hash.length > MAX_HASH_LENGTH) {
    throw new Error('Preset configuration exceeds 4 KB URL share limit.');
  }
  return hash;
}

export function buildShareablePresetUrl(project: Project, customName?: string): string {
  const hash = encodePresetToHash(project, customName);
  if (typeof window === 'undefined') return hash;
  return `${window.location.origin}${window.location.pathname}${hash}`;
}

const VALID_ASPECT_RATIOS = new Set(['16:9', '9:16', '1:1', '4:3', '4:5', 'auto']);
const VALID_BG_TYPES = new Set(['gradient', 'solid', 'mesh', 'image']);
const VALID_DEVICE_FRAMES = new Set(['none', 'macos-dark', 'macos-light', 'browser-minimal', 'iphone-16-pro', 'macbook-pro', 'glass-bezel']);
const VALID_WEBCAM_CORNERS = new Set(['top-left', 'top-right', 'bottom-left', 'bottom-right']);
const VALID_WEBCAM_SHAPES = new Set(['circle', 'rounded', 'square']);
const VALID_WEBCAM_BG_MODES = new Set(['original', 'blur', 'cutout', 'color']);
const SAFE_COLOR_RE = /^(?:#[0-9a-fA-F]{3,8}|rgba?\([\d.,\s%]+\)|transparent)$/;

function cleanColor(v: unknown, fallback?: string): string | undefined {
  if (typeof v !== 'string') return fallback;
  const t = v.trim().slice(0, 40);
  return SAFE_COLOR_RE.test(t) ? t : fallback;
}

function clampFinite(v: unknown, min: number, max: number): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : undefined;
}

export function decodePresetFromHash(hash: string): SharedPresetPayload | null {
  try {
    if (!hash || !hash.startsWith(HASH_PREFIX) || hash.length > MAX_HASH_LENGTH) {
      return null;
    }
    const token = hash.slice(HASH_PREFIX.length);
    if (!/^[A-Za-z0-9_-]+$/.test(token)) return null;

    const bytes = fromBase64Url(token);
    const parsed = JSON.parse(new TextDecoder().decode(bytes), (key, val) =>
      key === '__proto__' || key === 'constructor' || key === 'prototype' ? undefined : val
    ) as Partial<SharedPresetPayload>;
    if (
      !parsed ||
      parsed.v !== 1 ||
      typeof parsed.name !== 'string' ||
      !parsed.canvasStyle ||
      typeof parsed.canvasStyle !== 'object'
    ) {
      return null;
    }

    const cs = parsed.canvasStyle;
    const rawBgType = cs.backgroundType === 'image' ? 'gradient' : cs.backgroundType;
    const sanitizedCanvas: Partial<CanvasStyle> = {
      ...(VALID_ASPECT_RATIOS.has(String(cs.aspectRatio)) ? { aspectRatio: cs.aspectRatio } : {}),
      ...(VALID_BG_TYPES.has(String(rawBgType)) ? { backgroundType: rawBgType } : {}),
      ...(typeof cs.gradientId === 'string' && /^[a-z0-9-]{2,40}$/i.test(cs.gradientId)
        ? { gradientId: cs.gradientId }
        : {}),
      ...(cleanColor(cs.solidColor) ? { solidColor: cleanColor(cs.solidColor) } : {}),
      ...(clampFinite(cs.paddingPercent, 0, 30) !== undefined
        ? { paddingPercent: clampFinite(cs.paddingPercent, 0, 30) }
        : {}),
      ...(clampFinite(cs.borderRadius, 0, 48) !== undefined
        ? { borderRadius: clampFinite(cs.borderRadius, 0, 48) }
        : {}),
      ...(clampFinite(cs.shadowIntensity, 0, 1) !== undefined
        ? { shadowIntensity: clampFinite(cs.shadowIntensity, 0, 1) }
        : {}),
      ...(typeof cs.insetBorder === 'boolean' ? { insetBorder: cs.insetBorder } : {}),
      ...(VALID_DEVICE_FRAMES.has(String(cs.deviceFrame)) ? { deviceFrame: cs.deviceFrame } : {}),
      ...(typeof cs.macWindowChrome === 'boolean' ? { macWindowChrome: cs.macWindowChrome } : {}),
      ...(clampFinite(cs.tiltIntensity, 0, 1) !== undefined
        ? { tiltIntensity: clampFinite(cs.tiltIntensity, 0, 1) }
        : {}),
      ...(typeof cs.noiseEnabled === 'boolean' ? { noiseEnabled: cs.noiseEnabled } : {}),
      ...(typeof cs.animatedBackground === 'boolean'
        ? { animatedBackground: cs.animatedBackground }
        : {}),
    };

    const wc = parsed.webcamConfig && typeof parsed.webcamConfig === 'object' ? parsed.webcamConfig : {};
    const sanitizedWebcam: Partial<WebcamConfig> = {
      ...(VALID_WEBCAM_CORNERS.has(String(wc.corner)) ? { corner: wc.corner } : {}),
      ...(VALID_WEBCAM_SHAPES.has(String(wc.shape)) ? { shape: wc.shape } : {}),
      ...(clampFinite(wc.sizePercent, 10, 42) !== undefined
        ? { sizePercent: clampFinite(wc.sizePercent, 10, 42) }
        : {}),
      ...(clampFinite(wc.borderWidth, 0, 8) !== undefined
        ? { borderWidth: clampFinite(wc.borderWidth, 0, 8) }
        : {}),
      ...(cleanColor(wc.borderColor) ? { borderColor: cleanColor(wc.borderColor) } : {}),
      ...(VALID_WEBCAM_BG_MODES.has(String(wc.bgMode)) ? { bgMode: wc.bgMode } : {}),
    };

    const cc = parsed.captionConfig && typeof parsed.captionConfig === 'object' ? parsed.captionConfig : {};
    const sanitizedCaption: Partial<CaptionConfig> = {
      ...(typeof cc.enabled === 'boolean' ? { enabled: cc.enabled } : {}),
      ...(clampFinite(cc.fontSize, 16, 64) !== undefined
        ? { fontSize: clampFinite(cc.fontSize, 16, 64) }
        : {}),
      ...(clampFinite(cc.verticalPosition, 10, 90) !== undefined
        ? { verticalPosition: clampFinite(cc.verticalPosition, 10, 90) }
        : {}),
      ...(clampFinite(cc.maxWordsPerLine, 2, 8) !== undefined
        ? { maxWordsPerLine: clampFinite(cc.maxWordsPerLine, 2, 8) }
        : {}),
      ...(cleanColor(cc.textColor) ? { textColor: cleanColor(cc.textColor) } : {}),
      ...(cleanColor(cc.highlightColor) ? { highlightColor: cleanColor(cc.highlightColor) } : {}),
      ...(typeof cc.preset === 'string' && /^[a-z0-9-]{2,32}$/i.test(cc.preset)
        ? { preset: cc.preset as CaptionConfig['preset'] }
        : {}),
      ...(typeof cc.fontFamily === 'string' && /^[a-z0-9-]{2,32}$/i.test(cc.fontFamily)
        ? { fontFamily: cc.fontFamily as CaptionConfig['fontFamily'] }
        : {}),
    };

    const cur = parsed.cursorConfig && typeof parsed.cursorConfig === 'object' ? parsed.cursorConfig : {};
    const sanitizedCursor: Partial<CursorConfig> = {
      ...(typeof cur.enabled === 'boolean' ? { enabled: cur.enabled } : {}),
      ...(typeof cur.theme === 'string' && /^[a-z0-9-]{2,32}$/i.test(cur.theme)
        ? { theme: cur.theme as CursorConfig['theme'] }
        : {}),
      ...(clampFinite(cur.scale, 0.5, 3.0) !== undefined
        ? { scale: clampFinite(cur.scale, 0.5, 3.0) }
        : {}),
      ...(clampFinite(cur.smoothing, 0, 1) !== undefined
        ? { smoothing: clampFinite(cur.smoothing, 0, 1) }
        : {}),
      ...(typeof cur.hideWhenIdle === 'boolean' ? { hideWhenIdle: cur.hideWhenIdle } : {}),
      ...(typeof cur.clickRipples === 'boolean' ? { clickRipples: cur.clickRipples } : {}),
      ...(cleanColor(cur.rippleColor) ? { rippleColor: cleanColor(cur.rippleColor) } : {}),
    };

    const rb = parsed.retentionBar && typeof parsed.retentionBar === 'object' ? parsed.retentionBar : undefined;
    const sanitizedRetention: Partial<RetentionBarConfig> | undefined = rb
      ? {
          ...(typeof rb.enabled === 'boolean' ? { enabled: rb.enabled } : {}),
          ...(rb.position === 'top' || rb.position === 'bottom' ? { position: rb.position } : {}),
          ...(clampFinite(rb.heightPx, 2, 16) !== undefined
            ? { heightPx: clampFinite(rb.heightPx, 2, 16) }
            : {}),
          ...(cleanColor(rb.color) ? { color: cleanColor(rb.color) } : {}),
        }
      : undefined;

    return {
      v: 1,
      name: parsed.name.slice(0, 64) || 'Shared Framely Look',
      canvasStyle: sanitizedCanvas,
      webcamConfig: sanitizedWebcam,
      captionConfig: sanitizedCaption,
      cursorConfig: sanitizedCursor,
      retentionBar: sanitizedRetention,
    };
  } catch {
    return null;
  }
}

export function sharedPresetToBrandPreset(shared: SharedPresetPayload): BrandPreset {
  return {
    id: `shared_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: shared.name,
    createdAt: Date.now(),
    canvasStyle: shared.canvasStyle,
    webcamConfig: shared.webcamConfig,
    captionConfig: shared.captionConfig,
    cursorConfig: shared.cursorConfig,
  };
}

export function applySharedPresetToProject(project: Project, shared: SharedPresetPayload): Project {
  return {
    ...project,
    canvasStyle: { ...project.canvasStyle, ...shared.canvasStyle },
    webcamConfig: { ...project.webcamConfig, ...shared.webcamConfig },
    captionConfig: project.captionConfig
      ? { ...project.captionConfig, ...shared.captionConfig }
      : undefined,
    cursorConfig: project.cursorConfig
      ? { ...project.cursorConfig, ...shared.cursorConfig }
      : undefined,
    retentionBar:
      shared.retentionBar && project.retentionBar
        ? { ...project.retentionBar, ...shared.retentionBar }
        : project.retentionBar,
    updatedAt: Date.now(),
  };
}
