import { create } from 'zustand';
import {
  deleteBrandPreset,
  listBrandPresets,
  saveBrandPreset,
} from '../db/database';
import type { SharedPresetPayload } from '../engine/presets/presetUrlCodec';
import type { BrandPreset, CanvasStyle, Project, WebcamConfig } from '../types/project';

function pickBrandStyleCanvas(cs: Partial<CanvasStyle> | undefined): Partial<CanvasStyle> {
  if (!cs || typeof cs !== 'object') return {};
  return {
    ...(cs.backgroundType ? { backgroundType: cs.backgroundType } : {}),
    ...(typeof cs.gradientId === 'string' ? { gradientId: cs.gradientId } : {}),
    ...(typeof cs.solidColor === 'string' ? { solidColor: cs.solidColor } : {}),
    ...(typeof cs.paddingPercent === 'number' && Number.isFinite(cs.paddingPercent)
      ? { paddingPercent: Math.max(0, Math.min(20, cs.paddingPercent)) }
      : {}),
    ...(typeof cs.borderRadius === 'number' && Number.isFinite(cs.borderRadius)
      ? { borderRadius: Math.max(0, Math.min(32, cs.borderRadius)) }
      : {}),
    ...(typeof cs.shadowIntensity === 'number' && Number.isFinite(cs.shadowIntensity)
      ? { shadowIntensity: Math.max(0, Math.min(1, cs.shadowIntensity)) }
      : {}),
    ...(typeof cs.insetBorder === 'boolean' ? { insetBorder: cs.insetBorder } : {}),
    ...(cs.deviceFrame ? { deviceFrame: cs.deviceFrame } : {}),
    ...(typeof cs.tiltIntensity === 'number' && Number.isFinite(cs.tiltIntensity)
      ? { tiltIntensity: Math.max(0, Math.min(1, cs.tiltIntensity)) }
      : {}),
    ...(typeof cs.noiseEnabled === 'boolean' ? { noiseEnabled: cs.noiseEnabled } : {}),
    ...(typeof cs.animatedBackground === 'boolean'
      ? { animatedBackground: cs.animatedBackground }
      : {}),
    ...(cs.springPhysics ? { springPhysics: { ...cs.springPhysics } } : {}),
    // Preserve asset reference only when it's a clean ID (never arbitrary script/URL)
    ...(typeof cs.customImageId === 'string' && /^[a-zA-Z0-9_-]{3,80}$/.test(cs.customImageId)
      ? { customImageId: cs.customImageId }
      : {}),
  };
}

function pickBrandWebcam(wc: Partial<WebcamConfig> | undefined): Partial<WebcamConfig> {
  if (!wc || typeof wc !== 'object') return {};
  return {
    ...(wc.corner ? { corner: wc.corner } : {}),
    ...(wc.shape ? { shape: wc.shape } : {}),
    ...(typeof wc.sizePercent === 'number' && Number.isFinite(wc.sizePercent)
      ? { sizePercent: Math.max(10, Math.min(42, wc.sizePercent)) }
      : {}),
    ...(typeof wc.borderWidth === 'number' && Number.isFinite(wc.borderWidth)
      ? { borderWidth: Math.max(0, Math.min(8, wc.borderWidth)) }
      : {}),
    ...(typeof wc.borderColor === 'string' ? { borderColor: wc.borderColor.slice(0, 40) } : {}),
    ...(wc.bgMode ? { bgMode: wc.bgMode } : {}),
  };
}

interface PresetsStoreState {
  presets: BrandPreset[];
  loaded: boolean;
  stagedSharedPreset: SharedPresetPayload | null;
  setStagedSharedPreset: (preset: SharedPresetPayload | null) => void;
  loadPresets: () => Promise<void>;
  saveFromProject: (name: string, project: Project) => Promise<BrandPreset>;
  renamePreset: (id: string, nextName: string) => Promise<void>;
  duplicatePreset: (id: string) => Promise<BrandPreset | null>;
  removePreset: (id: string) => Promise<void>;
  importPresetJson: (jsonText: string) => Promise<BrandPreset>;
}

export const usePresetsStore = create<PresetsStoreState>((set, get) => ({
  presets: [],
  loaded: false,
  stagedSharedPreset: null,
  setStagedSharedPreset: (stagedSharedPreset) => set({ stagedSharedPreset }),

  loadPresets: async () => {
    const presets = await listBrandPresets();
    set({ presets, loaded: true });
  },

  saveFromProject: async (name, project) => {
    const preset: BrandPreset = {
      id: `preset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: name.trim().slice(0, 64) || 'Untitled Style',
      createdAt: Date.now(),
      canvasStyle: {
        ...pickBrandStyleCanvas(project.canvasStyle),
      },
      webcamConfig: {
        ...pickBrandWebcam(project.webcamConfig),
      },
      captionConfig: project.captionConfig ? { ...project.captionConfig } : {},
      cursorConfig: project.cursorConfig ? { ...project.cursorConfig } : {},
      brandWatermark: project.brandWatermark ? { ...project.brandWatermark } : undefined,
    };

    await saveBrandPreset(preset);
    const presets = await listBrandPresets();
    set({ presets });
    return preset;
  },

  renamePreset: async (id, nextName) => {
    const existing = get().presets.find((p) => p.id === id);
    const trimmed = nextName.trim().slice(0, 64);
    if (!existing || !trimmed) return;
    await saveBrandPreset({ ...existing, name: trimmed });
    const presets = await listBrandPresets();
    set({ presets });
  },

  duplicatePreset: async (id) => {
    const existing = get().presets.find((p) => p.id === id);
    if (!existing) return null;
    const copy: BrandPreset = {
      ...JSON.parse(JSON.stringify(existing)),
      id: `preset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: `${existing.name} (Copy)`.slice(0, 64),
      createdAt: Date.now(),
    };
    await saveBrandPreset(copy);
    const presets = await listBrandPresets();
    set({ presets });
    return copy;
  },

  removePreset: async (id) => {
    await deleteBrandPreset(id);
    const presets = await listBrandPresets();
    set({ presets });
  },

  importPresetJson: async (jsonText) => {
    if (jsonText.length > 64 * 1024) {
      throw new Error('Preset JSON exceeds 64 KB limit.');
    }
    const parsed = JSON.parse(jsonText, (k, v) =>
      k === '__proto__' || k === 'constructor' || k === 'prototype' ? undefined : v
    ) as BrandPreset;
    if (!parsed || typeof parsed.name !== 'string' || !parsed.canvasStyle || typeof parsed.canvasStyle !== 'object') {
      throw new Error('Invalid brand preset JSON file.');
    }
    const validWatermarkCorners = new Set(['top-left', 'top-right', 'bottom-left', 'bottom-right']);
    const rawCc = parsed.captionConfig && typeof parsed.captionConfig === 'object' ? parsed.captionConfig : {};
    const rawCur = parsed.cursorConfig && typeof parsed.cursorConfig === 'object' ? parsed.cursorConfig : {};

    const preset: BrandPreset = {
      id: `preset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: parsed.name.trim().slice(0, 64) || 'Imported Style',
      createdAt: Date.now(),
      canvasStyle: pickBrandStyleCanvas(parsed.canvasStyle),
      webcamConfig: pickBrandWebcam(parsed.webcamConfig),
      captionConfig: {
        ...(typeof rawCc.enabled === 'boolean' ? { enabled: rawCc.enabled } : {}),
        ...(typeof rawCc.fontSize === 'number' && Number.isFinite(rawCc.fontSize)
          ? { fontSize: Math.max(16, Math.min(64, rawCc.fontSize)) }
          : {}),
        ...(typeof rawCc.verticalPosition === 'number' && Number.isFinite(rawCc.verticalPosition)
          ? { verticalPosition: Math.max(10, Math.min(90, rawCc.verticalPosition)) }
          : {}),
        ...(typeof rawCc.maxWordsPerLine === 'number' && Number.isFinite(rawCc.maxWordsPerLine)
          ? { maxWordsPerLine: Math.max(2, Math.min(8, rawCc.maxWordsPerLine)) }
          : {}),
        ...(typeof rawCc.textColor === 'string' ? { textColor: rawCc.textColor.slice(0, 40) } : {}),
        ...(typeof rawCc.highlightColor === 'string'
          ? { highlightColor: rawCc.highlightColor.slice(0, 40) }
          : {}),
        ...(typeof rawCc.preset === 'string' && /^[a-z0-9-]{2,32}$/i.test(rawCc.preset)
          ? { preset: rawCc.preset }
          : {}),
        ...(typeof rawCc.fontFamily === 'string' && /^[a-z0-9-]{2,32}$/i.test(rawCc.fontFamily)
          ? { fontFamily: rawCc.fontFamily }
          : {}),
      },
      cursorConfig: {
        ...(typeof rawCur.enabled === 'boolean' ? { enabled: rawCur.enabled } : {}),
        ...(typeof rawCur.theme === 'string' && /^[a-z0-9-]{2,32}$/i.test(rawCur.theme)
          ? { theme: rawCur.theme }
          : {}),
        ...(typeof rawCur.scale === 'number' && Number.isFinite(rawCur.scale)
          ? { scale: Math.max(0.5, Math.min(3.0, rawCur.scale)) }
          : {}),
        ...(typeof rawCur.smoothing === 'number' && Number.isFinite(rawCur.smoothing)
          ? { smoothing: Math.max(0, Math.min(1, rawCur.smoothing)) }
          : {}),
        ...(typeof rawCur.hideWhenIdle === 'boolean' ? { hideWhenIdle: rawCur.hideWhenIdle } : {}),
        ...(typeof rawCur.clickRipples === 'boolean' ? { clickRipples: rawCur.clickRipples } : {}),
        ...(typeof rawCur.rippleColor === 'string' ? { rippleColor: rawCur.rippleColor.slice(0, 40) } : {}),
      },
      brandWatermark:
        parsed.brandWatermark && typeof parsed.brandWatermark === 'object'
          ? {
              enabled: Boolean(parsed.brandWatermark.enabled),
              corner: validWatermarkCorners.has(String(parsed.brandWatermark.corner))
                ? parsed.brandWatermark.corner
                : 'top-right',
              sizePx: Math.max(20, Math.min(120, Number(parsed.brandWatermark.sizePx) || 44)),
              opacity: Math.max(0.1, Math.min(1, Number(parsed.brandWatermark.opacity) || 0.85)),
            }
          : undefined,
    };
    await saveBrandPreset(preset);
    const presets = await listBrandPresets();
    set({ presets });
    return preset;
  },
}));
