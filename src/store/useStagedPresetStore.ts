import { create } from 'zustand';
import type { SharedPresetPayload } from '../engine/presets/presetUrlCodec';

interface StagedPresetState {
  stagedSharedPreset: SharedPresetPayload | null;
  setStagedSharedPreset: (preset: SharedPresetPayload | null) => void;
}

export const useStagedPresetStore = create<StagedPresetState>((set) => ({
  stagedSharedPreset: null,
  setStagedSharedPreset: (stagedSharedPreset) => set({ stagedSharedPreset }),
}));
