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
    const preset: BrandPreset = {
      id: `preset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: parsed.name.trim().slice(0, 64) || 'Imported Style',
      createdAt: Date.now(),
      canvasStyle: pickBrandStyleCanvas(parsed.canvasStyle),
      webcamConfig: pickBrandWebcam(parsed.webcamConfig),
      captionConfig: parsed.captionConfig && typeof parsed.captionConfig === 'object' ? { ...parsed.captionConfig } : {},
      cursorConfig: parsed.cursorConfig && typeof parsed.cursorConfig === 'object' ? { ...parsed.cursorConfig } : {},
      brandWatermark:
        parsed.brandWatermark && typeof parsed.brandWatermark === 'object'
          ? {
              enabled: Boolean(parsed.brandWatermark.enabled),
              corner: parsed.brandWatermark.corner ?? 'top-right',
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
