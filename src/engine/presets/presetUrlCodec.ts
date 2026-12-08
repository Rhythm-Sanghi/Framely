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
    const sanitizedCanvas: Partial<CanvasStyle> = {
      ...cs,
      paddingPercent:
        typeof cs.paddingPercent === 'number' && Number.isFinite(cs.paddingPercent)
          ? Math.max(0, Math.min(30, cs.paddingPercent))
          : undefined,
      borderRadius:
        typeof cs.borderRadius === 'number' && Number.isFinite(cs.borderRadius)
          ? Math.max(0, Math.min(48, cs.borderRadius))
          : undefined,
      shadowIntensity:
        typeof cs.shadowIntensity === 'number' && Number.isFinite(cs.shadowIntensity)
          ? Math.max(0, Math.min(1, cs.shadowIntensity))
          : undefined,
    };

    return {
      v: 1,
      name: parsed.name.slice(0, 64) || 'Shared Framely Look',
      canvasStyle: sanitizedCanvas,
      webcamConfig: parsed.webcamConfig ?? {},
      captionConfig: parsed.captionConfig ?? {},
      cursorConfig: parsed.cursorConfig ?? {},
      retentionBar: parsed.retentionBar,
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
