import type { AspectRatio } from '../../types/project';
import type { CaptureMode } from './capabilities';
import type { RecordingQualityPreset } from './captureEngine';

export type RecordingWorkflowMode = 'screen' | 'screen-cam' | 'camera' | 'audio';
export type CountdownSeconds = 0 | 3 | 5 | 10;

export interface RecordingPreferences {
  workflowMode: RecordingWorkflowMode;
  qualityPreset: RecordingQualityPreset;
  countdown: CountdownSeconds;
  captureWebcam: boolean;
  captureMic: boolean;
  captureSystemAudio: boolean;
  echoCancellation: boolean;
  noiseSuppression: boolean;
  webcamDeviceId: string;
  micDeviceId: string;
  facingMode: 'user' | 'environment';
  preferredAspectRatio?: AspectRatio;
}

export interface RecordingPreset {
  id: string;
  name: string;
  description: string;
  builtIn: boolean;
  settings: Partial<RecordingPreferences>;
}

const PREFS_STORAGE_KEY = 'framely_recording_prefs_v1';
const CUSTOM_PRESETS_STORAGE_KEY = 'framely_recording_custom_presets_v1';
const COUNTDOWN_LEGACY_KEY = 'framely_countdown_seconds';

export const BUILTIN_RECORDING_PRESETS: RecordingPreset[] = [
  {
    id: 'quick-screen',
    name: 'Quick screen',
    description: '1080p · 30fps screen with system audio and crisp 3s start',
    builtIn: true,
    settings: {
      workflowMode: 'screen',
      qualityPreset: '1080p30',
      countdown: 3,
      captureWebcam: false,
      captureMic: false,
      captureSystemAudio: true,
      preferredAspectRatio: 'auto',
    },
  },
  {
    id: 'product-demo',
    name: 'Product demo',
    description: '1080p · 60fps screen + camera bubble + mic',
    builtIn: true,
    settings: {
      workflowMode: 'screen-cam',
      qualityPreset: '1080p60',
      countdown: 3,
      captureWebcam: true,
      captureMic: true,
      captureSystemAudio: true,
      echoCancellation: true,
      noiseSuppression: true,
      preferredAspectRatio: '16:9',
    },
  },
  {
    id: 'tutorial',
    name: 'Tutorial',
    description: 'Walkthrough with camera PiP, clear voice mic & 5s prep timer',
    builtIn: true,
    settings: {
      workflowMode: 'screen-cam',
      qualityPreset: '1080p30',
      countdown: 5,
      captureWebcam: true,
      captureMic: true,
      captureSystemAudio: true,
      echoCancellation: true,
      noiseSuppression: true,
      preferredAspectRatio: '16:9',
    },
  },
  {
    id: 'presentation',
    name: 'Presentation',
    description: 'Slides & voiceover focused setup with balanced audio',
    builtIn: true,
    settings: {
      workflowMode: 'screen-cam',
      qualityPreset: '1080p30',
      countdown: 5,
      captureWebcam: true,
      captureMic: true,
      captureSystemAudio: false,
      echoCancellation: true,
      noiseSuppression: true,
      preferredAspectRatio: '16:9',
    },
  },
  {
    id: 'camera-recording',
    name: 'Camera recording',
    description: 'Direct camera + microphone without screen sharing',
    builtIn: true,
    settings: {
      workflowMode: 'camera',
      qualityPreset: '1080p30',
      countdown: 3,
      captureWebcam: true,
      captureMic: true,
      captureSystemAudio: false,
      preferredAspectRatio: 'auto',
    },
  },
  {
    id: 'voice-recording',
    name: 'Voice recording',
    description: 'Microphone-only narration note with noise cleanup enabled',
    builtIn: true,
    settings: {
      workflowMode: 'audio',
      countdown: 3,
      captureMic: true,
      echoCancellation: true,
      noiseSuppression: true,
    },
  },
  {
    id: 'vertical-creator',
    name: 'Vertical creator',
    description: 'Camera or clip framed for 9:16 portrait Reels & Shorts',
    builtIn: true,
    settings: {
      workflowMode: 'camera',
      qualityPreset: '1080p30',
      countdown: 3,
      captureWebcam: true,
      captureMic: true,
      captureSystemAudio: false,
      preferredAspectRatio: '9:16',
    },
  },
];

const VALID_PRESETS = new Set<RecordingQualityPreset>([
  '720p30',
  '720p60',
  '1080p30',
  '1080p60',
  '1440p30',
  '1440p60',
  '2160p30',
  '2160p60',
]);

export function getDefaultRecordingPreferences(recommendedMode: CaptureMode | null): RecordingPreferences {
  let legacyCountdown: CountdownSeconds = 3;
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(COUNTDOWN_LEGACY_KEY);
      if (saved !== null) {
        const raw = Number(saved);
        if (raw === 0 || raw === 3 || raw === 5 || raw === 10) legacyCountdown = raw;
      }
    }
  } catch {
    // Ignore restricted storage
  }
  const workflowMode: RecordingWorkflowMode =
    recommendedMode === 'screen'
      ? 'screen'
      : recommendedMode === 'audio'
      ? 'audio'
      : 'camera';

  return {
    workflowMode,
    qualityPreset: '1080p30',
    countdown: legacyCountdown,
    captureWebcam: workflowMode === 'camera',
    captureMic: workflowMode === 'audio',
    captureSystemAudio: workflowMode === 'screen',
    echoCancellation: true,
    noiseSuppression: true,
    webcamDeviceId: '',
    micDeviceId: '',
    facingMode: 'user',
    preferredAspectRatio: undefined,
  };
}

function sanitizePartialPrefs(raw: unknown): Partial<RecordingPreferences> {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const out: Partial<RecordingPreferences> = {};

  if (
    obj.workflowMode === 'screen' ||
    obj.workflowMode === 'screen-cam' ||
    obj.workflowMode === 'camera' ||
    obj.workflowMode === 'audio'
  ) {
    out.workflowMode = obj.workflowMode;
  }
  if (typeof obj.qualityPreset === 'string' && VALID_PRESETS.has(obj.qualityPreset as RecordingQualityPreset)) {
    out.qualityPreset = obj.qualityPreset as RecordingQualityPreset;
  }
  if (obj.countdown === 0 || obj.countdown === 3 || obj.countdown === 5 || obj.countdown === 10) {
    out.countdown = obj.countdown;
  }
  if (typeof obj.captureWebcam === 'boolean') out.captureWebcam = obj.captureWebcam;
  if (typeof obj.captureMic === 'boolean') out.captureMic = obj.captureMic;
  if (typeof obj.captureSystemAudio === 'boolean') out.captureSystemAudio = obj.captureSystemAudio;
  if (typeof obj.echoCancellation === 'boolean') out.echoCancellation = obj.echoCancellation;
  if (typeof obj.noiseSuppression === 'boolean') out.noiseSuppression = obj.noiseSuppression;
  if (typeof obj.webcamDeviceId === 'string') out.webcamDeviceId = obj.webcamDeviceId.slice(0, 160);
  if (typeof obj.micDeviceId === 'string') out.micDeviceId = obj.micDeviceId.slice(0, 160);
  if (obj.facingMode === 'user' || obj.facingMode === 'environment') out.facingMode = obj.facingMode;
  if (
    obj.preferredAspectRatio === 'auto' ||
    obj.preferredAspectRatio === '16:9' ||
    obj.preferredAspectRatio === '9:16' ||
    obj.preferredAspectRatio === '4:5' ||
    obj.preferredAspectRatio === '1:1' ||
    obj.preferredAspectRatio === '4:3'
  ) {
    out.preferredAspectRatio = obj.preferredAspectRatio;
  }
  return out;
}

export function loadRecordingPreferences(recommendedMode: CaptureMode | null): RecordingPreferences {
  const defaults = getDefaultRecordingPreferences(recommendedMode);
  try {
    if (typeof localStorage === 'undefined') return defaults;
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = sanitizePartialPrefs(JSON.parse(raw));
    return { ...defaults, ...parsed };
  } catch {
    return defaults;
  }
}

export function saveRecordingPreferences(prefs: RecordingPreferences): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    localStorage.setItem(COUNTDOWN_LEGACY_KEY, String(prefs.countdown));
  } catch {
    // Ignore storage quota or restricted storage errors
  }
}

export function resetRecordingPreferences(recommendedMode: CaptureMode | null): RecordingPreferences {
  const defaults = getDefaultRecordingPreferences(recommendedMode);
  defaults.countdown = 3;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(PREFS_STORAGE_KEY);
      localStorage.setItem(COUNTDOWN_LEGACY_KEY, '3');
    }
  } catch {
    // Ignore
  }
  return defaults;
}

export function loadCustomRecordingPresets(): RecordingPreset[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is RecordingPreset => Boolean(item && typeof item.id === 'string' && typeof item.name === 'string'))
      .map((item) => ({
        id: item.id.slice(0, 64),
        name: item.name.trim().slice(0, 48) || 'Custom Setup',
        description:
          typeof item.description === 'string' && item.description.trim()
            ? item.description.trim().slice(0, 120)
            : 'Saved local recording preset',
        builtIn: false,
        settings: sanitizePartialPrefs(item.settings),
      }));
  } catch {
    return [];
  }
}

function persistCustomPresets(presets: RecordingPreset[]): RecordingPreset[] {
  const sanitized = presets.filter((p) => !p.builtIn).slice(0, 24);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CUSTOM_PRESETS_STORAGE_KEY, JSON.stringify(sanitized));
    }
  } catch {
    // Ignore restricted storage
  }
  return sanitized;
}

export function saveCustomRecordingPreset(
  name: string,
  prefs: RecordingPreferences,
  existingId?: string
): RecordingPreset[] {
  const cleanName = name.trim().slice(0, 48) || 'Custom Preset';
  const list = loadCustomRecordingPresets();
  const settings: Partial<RecordingPreferences> = {
    workflowMode: prefs.workflowMode,
    qualityPreset: prefs.qualityPreset,
    countdown: prefs.countdown,
    captureWebcam: prefs.captureWebcam,
    captureMic: prefs.captureMic,
    captureSystemAudio: prefs.captureSystemAudio,
    echoCancellation: prefs.echoCancellation,
    noiseSuppression: prefs.noiseSuppression,
    facingMode: prefs.facingMode,
    preferredAspectRatio: prefs.preferredAspectRatio,
  };
  const desc = `${prefs.workflowMode === 'screen-cam' ? 'Screen + Cam' : prefs.workflowMode} · ${prefs.qualityPreset} · ${prefs.countdown === 0 ? 'No countdown' : `${prefs.countdown}s`}`;
  if (existingId) {
    const updated = list.map((p) =>
      p.id === existingId ? { ...p, name: cleanName, description: desc, settings } : p
    );
    return persistCustomPresets(updated);
  }
  const next: RecordingPreset = {
    id: `rec_preset_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    description: desc,
    builtIn: false,
    settings,
  };
  return persistCustomPresets([next, ...list]);
}

export function renameCustomRecordingPreset(id: string, nextName: string): RecordingPreset[] {
  const trimmed = nextName.trim().slice(0, 48);
  if (!trimmed) return loadCustomRecordingPresets();
  return persistCustomPresets(
    loadCustomRecordingPresets().map((p) => (p.id === id ? { ...p, name: trimmed } : p))
  );
}

export function duplicateCustomRecordingPreset(id: string): RecordingPreset[] {
  const list = loadCustomRecordingPresets();
  const source = list.find((p) => p.id === id);
  if (!source) return list;
  const copy: RecordingPreset = {
    ...source,
    id: `rec_preset_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: `${source.name} (Copy)`.slice(0, 48),
    settings: { ...source.settings },
  };
  return persistCustomPresets([copy, ...list]);
}

export function deleteCustomRecordingPreset(id: string): RecordingPreset[] {
  return persistCustomPresets(loadCustomRecordingPresets().filter((p) => p.id !== id));
}

export function resolveReconciledDevicePreference(
  rememberedId: string,
  availableDevices: { deviceId: string; label: string }[]
): { deviceId: string; missingRemembered: boolean } {
  if (!rememberedId) return { deviceId: '', missingRemembered: false };
  // Browsers withhold deviceIds until permission is granted; only clear a remembered device
  // when actual non-empty enumerated deviceIds exist and the remembered one is absent.
  const enumeratedIds = availableDevices.map((d) => d.deviceId).filter(Boolean);
  if (enumeratedIds.length === 0) {
    return { deviceId: rememberedId, missingRemembered: false };
  }
  if (enumeratedIds.includes(rememberedId)) {
    return { deviceId: rememberedId, missingRemembered: false };
  }
  return { deviceId: '', missingRemembered: true };
}
