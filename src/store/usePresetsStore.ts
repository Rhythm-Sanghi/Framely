import { create } from 'zustand';
import {
  deleteBrandPreset,
  listBrandPresets,
  saveBrandPreset,
} from '../db/database';
import type { SharedPresetPayload } from '../engine/presets/presetUrlCodec';
import type { BrandPreset, Project } from '../types/project';

interface PresetsStoreState {
  presets: BrandPreset[];
  loaded: boolean;
  stagedSharedPreset: SharedPresetPayload | null;
  setStagedSharedPreset: (preset: SharedPresetPayload | null) => void;
  loadPresets: () => Promise<void>;
  saveFromProject: (name: string, project: Project) => Promise<BrandPreset>;
  removePreset: (id: string) => Promise<void>;
  importPresetJson: (jsonText: string) => Promise<BrandPreset>;
}

export const usePresetsStore = create<PresetsStoreState>((set) => ({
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
      name: name.trim() || 'Untitled Brand Kit',
      createdAt: Date.now(),
      canvasStyle: {
        backgroundType: project.canvasStyle.backgroundType,
        gradientId: project.canvasStyle.gradientId,
        solidColor: project.canvasStyle.solidColor,
        paddingPercent: project.canvasStyle.paddingPercent,
        borderRadius: project.canvasStyle.borderRadius,
        shadowIntensity: project.canvasStyle.shadowIntensity,
        insetBorder: project.canvasStyle.insetBorder,
        deviceFrame: project.canvasStyle.deviceFrame,
        tiltIntensity: project.canvasStyle.tiltIntensity,
        noiseEnabled: project.canvasStyle.noiseEnabled,
        springPhysics: project.canvasStyle.springPhysics,
      },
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
      brandWatermark: project.brandWatermark ? { ...project.brandWatermark } : undefined,
    };

    await saveBrandPreset(preset);
    const presets = await listBrandPresets();
    set({ presets });
    return preset;
  },

  removePreset: async (id) => {
    await deleteBrandPreset(id);
    const presets = await listBrandPresets();
    set({ presets });
  },

  importPresetJson: async (jsonText) => {
    const parsed = JSON.parse(jsonText) as BrandPreset;
    if (!parsed || !parsed.name || !parsed.canvasStyle) {
      throw new Error('Invalid brand preset JSON file.');
    }
    const preset: BrandPreset = {
      ...parsed,
      id: `preset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      createdAt: Date.now(),
    };
    await saveBrandPreset(preset);
    const presets = await listBrandPresets();
    set({ presets });
    return preset;
  },
}));
