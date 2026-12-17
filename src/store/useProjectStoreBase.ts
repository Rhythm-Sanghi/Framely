import { create } from 'zustand';
import { temporal } from 'zundo';
import { getClipDurationMs } from '../engine/compositor/timelineMath';
import {
  clampCustomAspectRatio,
  DEFAULT_CUSTOM_ASPECT_RATIO,
  ensureProjectDefaults,
  type AnnotationSegment,
  type AudioConfig,
  type BrandWatermarkConfig,
  type CanvasStyle,
  type CaptionConfig,
  type ChapterMarker,
  type Clip,
  type ClipTransition,
  type CompositionLayoutMode,
  type CustomAspectRatio,
  type InspectorTab,
  type LayoutSegment,
  type LowerThirdConfig,
  type MusicTrackConfig,
  type PlaybackSpeed,
  type Project,
  type RetentionBarConfig,
  type SilenceRegion,
  type StageTransformConfig,
  type TitleCardSegment,
  type TrackId,
  type TrackState,
  type TranscriptWord,
  type VoiceoverClip,
  type WebcamConfig,
  type ZoomSegment,
} from '../types/project';
import {
  type CursorConfig,
  type KeystrokeHudConfig,
  type TelemetryTrack,
} from '../types/telemetry';
import {
  discardDemoMedia,
  duplicateProject,
  keepDemoMediaAndProject,
  loadMediaBlob,
  loadProject,
  saveProjectChecked,
  subscribeDbUpgradeBlocked,
} from '../db/database';
import { subscribeDataSync } from '../db/recordingSessionLocks';
import { requestPersistentStorageOnce } from '../engine/storage/storagePersistence';

export type AppView = 'landing' | 'recording-setup' | 'recording' | 'editor';

export interface ToastMessage {
  id: string;
  message: string;
  type: 'info' | 'success' | 'error';
  count?: number;
}

const MAX_VISIBLE_TOASTS = 2;
const toastTimers = new Map<string, ReturnType<typeof setTimeout>>();

function scheduleToastDismiss(id: string, durationMs: number, removeToast: (id: string) => void) {
  const prev = toastTimers.get(id);
  if (prev) clearTimeout(prev);
  toastTimers.set(
    id,
    setTimeout(() => {
      toastTimers.delete(id);
      removeToast(id);
    }, durationMs)
  );
}

export type CopiedPropertyKind = 'transform' | 'appearance' | 'crop' | 'audio' | 'clip' | 'all-style';

export interface CopiedPropertiesPayload {
  kind: CopiedPropertyKind;
  label: string;
  stageTransform?: StageTransformConfig;
  sourceCrop?: CanvasStyle['sourceCrop'];
  appearance?: Pick<
    CanvasStyle,
    'paddingPercent' | 'borderRadius' | 'shadowIntensity' | 'insetBorder' | 'tiltIntensity' | 'motionBlurEnabled'
  >;
  audio?: Pick<AudioConfig, 'volume' | 'fadeInMs' | 'fadeOutMs' | 'noiseReduction' | 'voiceEnhance' | 'autoLevel'>;
  clip?: Pick<Clip, 'speed' | 'volume' | 'transition' | 'transitionDurationMs'>;
}

export type SelectivePasteField = 'transform' | 'appearance' | 'crop' | 'audio' | 'clip';

export interface EditableProjectState {
  project: Project | null;
}

export interface UIAndPlaybackState {
  view: AppView;
  currentTimeMs: number;
  isPlaying: boolean;
  selectedClipId: string | null;
  selectedClipIds: string[];
  selectedClipAnchorId: string | null;
  selectedZoomId: string | null;
  selectedLayoutId: string | null;
  selectedAnnotationId: string | null;
  selectedTitleCardId: string | null;
  selectedCanvasItem: 'webcam' | 'lower-third' | null;
  shuttleSpeed: number;
  copiedProperties: CopiedPropertiesPayload | null;
  activeInspectorTab: InspectorTab;
  timelineZoom: number; // pixels per second (20..360)
  detectedSilences: SilenceRegion[];
  waveformPeaks: number[];
  isExportModalOpen: boolean;
  isShortcutsModalOpen: boolean;
  isExtensionModalOpen: boolean;
  isCommandPaletteOpen: boolean;
  isThumbnailModalOpen: boolean;
  isSupportModalOpen: boolean;
  isWalkthroughOpen: boolean;
  isAiModelsModalOpen: boolean;
  bypassAudioProcessing: boolean;
  previewQuality: 'auto' | '720p' | '480p';
  isCroppingSource: boolean;
  previewLookId: string | null;
  showSafeAreaGuides: boolean;
  saveStatus: 'idle' | 'saving' | 'saved' | 'error' | 'conflict';
  syncConflict: {
    projectId: string;
    reason: 'conflict' | 'deleted-remotely';
    localProject: Project;
    remoteProject: Project | null;
    detectedAt: number;
  } | null;
  isSyncConflictModalOpen: boolean;
  lastSavedAt: number | null;
  isDemo: boolean;
  activeOperations: {
    export: number;
    import: number;
    ai: number;
    recovery: number;
  };
  toasts: ToastMessage[];
}

export interface ProjectActions {
  setView: (view: AppView) => void;
  setProject: (project: Project | null, options?: { demo?: boolean }) => void;
  keepDemo: () => Promise<boolean>;
  replaceProjectAtomic: (nextProject: Project) => void;
  flushPendingSave: () => Promise<boolean>;
  updateTitle: (title: string) => void;
  updateCanvasStyle: (partial: Partial<CanvasStyle>) => void;
  updateWebcamConfig: (partial: Partial<WebcamConfig>) => void;
  updateAudioConfig: (partial: Partial<AudioConfig>) => void;
  updateCursorConfig: (partial: Partial<CursorConfig>) => void;
  updateKeystrokeHudConfig: (partial: Partial<KeystrokeHudConfig>) => void;
  updateCaptionConfig: (partial: Partial<CaptionConfig>) => void;
  updateMusicTrack: (partial: Partial<MusicTrackConfig>) => void;
  updateBrandWatermark: (partial: Partial<BrandWatermarkConfig>) => void;

  // Non-destructive Creative Composition & Reversible Look actions
  setPreviewLookId: (lookId: string | null) => void;
  setShowSafeAreaGuides: (show: boolean) => void;
  applyLook: (lookId: string) => void;
  removeLook: () => void;
  restorePreviousAppearance: () => void;
  resetVisualAppearance: () => void;
  setCompositionLayout: (mode: CompositionLayoutMode) => void;
  resetCameraPosition: () => void;
  resetCameraAppearance: () => void;
  recoverLegacyLayouts: (mode?: 'preset-only' | 'all') => void;
  resetCaptionStyling: () => void;
  applyPublishingPreset: (presetId: string, includeRecommendedComposition?: boolean) => void;

  // Playback & UI
  setCurrentTimeMs: (ms: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setShuttleSpeed: (rate: number) => void;
  togglePlay: () => void;
  setSelectedClipId: (id: string | null) => void;
  selectClip: (id: string | null, mode?: 'replace' | 'toggle' | 'range') => void;
  clearSelection: () => void;
  setSelectedZoomId: (id: string | null) => void;
  setSelectedLayoutId: (id: string | null) => void;
  setSelectedAnnotationId: (id: string | null) => void;
  setSelectedTitleCardId: (id: string | null) => void;
  setSelectedCanvasItem: (item: 'webcam' | 'lower-third' | null) => void;
  setActiveInspectorTab: (tab: InspectorTab) => void;
  setTimelineZoom: (pxPerSec: number) => void;
  setDetectedSilences: (silences: SilenceRegion[]) => void;
  setWaveformPeaks: (peaks: number[]) => void;
  setExportModalOpen: (open: boolean) => void;
  setShortcutsModalOpen: (open: boolean) => void;
  setExtensionModalOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setThumbnailModalOpen: (open: boolean) => void;
  setSupportModalOpen: (open: boolean) => void;
  setWalkthroughOpen: (open: boolean) => void;
  setAiModelsModalOpen: (open: boolean) => void;
  setBypassAudioProcessing: (bypass: boolean) => void;
  setSyncConflictModalOpen: (open: boolean) => void;
  reloadRemoteConflictVersion: () => Promise<boolean>;
  saveConflictAsCopy: () => Promise<Project | null>;
  overwriteWithLocalConflict: () => Promise<boolean>;
  discardRemoteDeletedProject: () => void;
  setPreviewQuality: (quality: 'auto' | '720p' | '480p') => void;
  setIsCroppingSource: (active: boolean) => void;
  addToast: (message: string, type?: ToastMessage['type']) => void;
  removeToast: (id: string) => void;
  beginBusyOperation: (kind: 'export' | 'import' | 'ai' | 'recovery') => void;
  endBusyOperation: (kind: 'export' | 'import' | 'ai' | 'recovery') => void;

  // Clip timeline mutations
  splitClipAt: (timelineMs: number) => void;
  insertFreezeFrameAt: (timelineMs: number, durationMs?: number) => void;
  deleteClip: (clipId: string) => void;
  deleteSelectedClips: (options?: { ripple?: boolean }) => void;
  duplicateSelectedClips: () => void;
  moveSelectedClips: (targetIndex: number) => void;
  trimClip: (clipId: string, sourceStartMs: number, sourceEndMs: number, options?: { ripple?: boolean }) => void;
  setClipSpeed: (clipId: string, speed: PlaybackSpeed) => void;
  setClipVolume: (clipId: string, volume: number) => void;
  setClipTransition: (clipId: string, transition: ClipTransition, durationMs?: number) => void;
  updateTrackSetting: (trackId: TrackId, partial: Partial<TrackState>) => void;
  setSnappingEnabled: (enabled: boolean) => void;
  setProjectFps: (fps: 30 | 60) => void;
  copyProperties: (kind: CopiedPropertyKind) => boolean;
  pasteProperties: (fields?: SelectivePasteField[]) => boolean;
  resetStageTransform: () => void;
  appendClip: (clip: Omit<Clip, 'id'>) => void;
  removeSilenceRegions: (silences: SilenceRegion[]) => void;
  removeTimelineRanges: (ranges: { startTimeMs: number; endTimeMs: number }[]) => void;
  resetActiveComposition: () => void;

  // Bounded project snapshots (metadata-only, no media duplication)
  createProjectSnapshot: (name?: string) => string | null;
  restoreProjectSnapshot: (snapshotId: string) => void;
  deleteProjectSnapshot: (snapshotId: string) => void;

  // Zoom keyframe mutations
  addZoomSegment: (segment: Omit<ZoomSegment, 'id'>) => string;
  updateZoomSegment: (id: string, partial: Partial<ZoomSegment>) => void;
  deleteZoomSegment: (id: string) => void;
  setZoomSegments: (segments: ZoomSegment[]) => void;
  applyZoomSuggestions: (segments: Omit<ZoomSegment, 'id'>[], replaceExisting?: boolean) => void;

  // Telemetry & Transcript
  setTelemetry: (telemetry: TelemetryTrack) => void;
  setTranscript: (words: TranscriptWord[]) => void;
  updateTranscriptWord: (id: string, partial: Partial<TranscriptWord>) => void;
  deleteTranscriptWordsAndCut: (wordIds: string[]) => void;

  // Scene Layout Track
  addLayoutSegment: (segment: Omit<LayoutSegment, 'id'>) => string;
  updateLayoutSegment: (id: string, partial: Partial<LayoutSegment>) => void;
  deleteLayoutSegment: (id: string) => void;

  // Overlays / Annotations Track
  addAnnotation: (ann: Omit<AnnotationSegment, 'id'>) => string;
  duplicateAnnotation: (id: string) => string | null;
  updateAnnotation: (id: string, partial: Partial<AnnotationSegment>) => void;
  deleteAnnotation: (id: string) => void;

  // Title Cards
  addTitleCard: (card: Omit<TitleCardSegment, 'id'>) => string;
  updateTitleCard: (id: string, partial: Partial<TitleCardSegment>) => void;
  deleteTitleCard: (id: string) => void;

  // Voiceover
  addVoiceoverClip: (clip: Omit<VoiceoverClip, 'id'>) => string;
  deleteVoiceoverClip: (id: string) => void;

  // Retention Progress Bar, Chapters & Lower-Third
  updateRetentionBar: (partial: Partial<RetentionBarConfig>) => void;
  updateLowerThird: (partial: Partial<LowerThirdConfig>) => void;
  addChapter: (timeMs: number, title?: string) => string;
  applyChapterSuggestions: (chapters: { timeMs: number; title: string }[], replaceExisting?: boolean) => void;
  updateChapter: (id: string, partial: Partial<ChapterMarker>) => void;
  deleteChapter: (id: string) => void;
}

export type ProjectStore = EditableProjectState & UIAndPlaybackState & ProjectActions;

let saveDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let pendingProjectToSave: Project | null = null;
let lastScheduledProject: Project | null = null;
let lastPersistedProject: Project | null = null;
let suppressAutoPersistProject: Project | null = null;
let activeSavePromise: Promise<boolean> | null = null;
let persistSeq = 0;
const lastKnownDbUpdatedAt = new Map<string, number>();

if (typeof window !== 'undefined') {
  subscribeDbUpgradeBlocked((blocked) => {
    if (blocked) {
      useProjectStoreBase
        .getState()
        .addToast('Close other open Framely tabs to finish updating local project storage.', 'error');
    }
  });

  subscribeDataSync((type) => {
    if (type !== 'projects-changed') return;
    const state = useProjectStoreBase.getState();
    const cur = state.project;
    if (!cur || state.isDemo || state.view !== 'editor') return;
    if (state.saveStatus === 'saving' || activeSavePromise) return;
    const known = lastKnownDbUpdatedAt.get(cur.id);
    if (known === undefined) return;
    void loadProject(cur.id)
      .then((remote) => {
        const latestState = useProjectStoreBase.getState();
        if (!latestState.project || latestState.project.id !== cur.id || latestState.isDemo) return;
        const stillKnown = lastKnownDbUpdatedAt.get(cur.id);
        if (stillKnown === undefined) return;
        if (!remote) {
          const alreadyOpen = latestState.syncConflict?.projectId === cur.id;
          useProjectStoreBase.setState({
            saveStatus: 'conflict',
            isSyncConflictModalOpen: alreadyOpen ? latestState.isSyncConflictModalOpen : true,
            syncConflict: {
              projectId: cur.id,
              reason: 'deleted-remotely',
              localProject: latestState.project,
              remoteProject: null,
              detectedAt: Date.now(),
            },
          });
          return;
        }
        if (remote.updatedAt > stillKnown) {
          const alreadyOpen = latestState.syncConflict?.projectId === cur.id;
          useProjectStoreBase.setState({
            saveStatus: 'conflict',
            isSyncConflictModalOpen: alreadyOpen ? latestState.isSyncConflictModalOpen : true,
            syncConflict: {
              projectId: cur.id,
              reason: 'conflict',
              localProject: latestState.project,
              remoteProject: remote,
              detectedAt: Date.now(),
            },
          });
        }
      })
      .catch(() => {});
  });
}

export function hasPendingProjectSave(): boolean {
  const state = useProjectStoreBase.getState();
  return Boolean(
    saveDebounceTimer ||
      activeSavePromise ||
      pendingProjectToSave ||
      state.saveStatus === 'error' ||
      state.saveStatus === 'conflict' ||
      state.syncConflict
  );
}

async function persistProjectNow(project: Project, forceOverwrite = false): Promise<boolean> {
  const existingConflict = useProjectStoreBase.getState().syncConflict;
  if (!forceOverwrite && existingConflict?.projectId === project.id) {
    pendingProjectToSave = project;
    return false;
  }

  const seq = persistSeq;
  pendingProjectToSave = null;
  if (useProjectStoreBase.getState().saveStatus !== 'saving') {
    useProjectStoreBase.setState({ saveStatus: 'saving' });
  }

  const run = (async () => {
    try {
      const known = forceOverwrite ? undefined : lastKnownDbUpdatedAt.get(project.id);
      const res = await saveProjectChecked(project, {
        expectedUpdatedAt: known,
        forceOverwrite,
      });
      if (!res.ok) {
        pendingProjectToSave = project;
        const alreadyOpen = useProjectStoreBase.getState().syncConflict?.projectId === project.id;
        useProjectStoreBase.setState({
          saveStatus: 'conflict',
          isSyncConflictModalOpen: alreadyOpen ? useProjectStoreBase.getState().isSyncConflictModalOpen : true,
          syncConflict: {
            projectId: project.id,
            reason: res.reason,
            localProject: project,
            remoteProject: res.remoteProject ?? null,
            detectedAt: Date.now(),
          },
        });
        return false;
      }

      lastKnownDbUpdatedAt.set(project.id, res.updatedAt);
      lastPersistedProject = project;
      if (pendingProjectToSave && pendingProjectToSave !== project) {
        return true;
      }
      if (seq === persistSeq || forceOverwrite) {
        useProjectStoreBase.setState({
          saveStatus: 'saved',
          lastSavedAt: Date.now(),
          syncConflict: null,
          isSyncConflictModalOpen: false,
        });
      }
      return true;
    } catch {
      useProjectStoreBase.setState({ saveStatus: 'error' });
      useProjectStoreBase
        .getState()
        .addToast('Failed to save changes locally (storage full or unavailable).', 'error');
      return false;
    } finally {
      activeSavePromise = null;
    }
  })();

  activeSavePromise = run;
  return run;
}

export function schedulePersist(project: Project | null): void {
  if (!project || useProjectStoreBase.getState().isDemo) return;
  const activeConflict = useProjectStoreBase.getState().syncConflict;
  if (activeConflict && activeConflict.projectId === project.id) {
    pendingProjectToSave = project;
    useProjectStoreBase.setState({
      saveStatus: 'conflict',
      syncConflict: {
        ...activeConflict,
        localProject: project,
      },
    });
    return;
  }
  persistSeq += 1;
  lastScheduledProject = project;
  pendingProjectToSave = project;
  if (useProjectStoreBase.getState().saveStatus !== 'saving') {
    useProjectStoreBase.setState({ saveStatus: 'saving' });
  }
  if (saveDebounceTimer) clearTimeout(saveDebounceTimer);
  saveDebounceTimer = setTimeout(() => {
    saveDebounceTimer = null;
    const toSave = pendingProjectToSave || useProjectStoreBase.getState().project;
    if (toSave) {
      void persistProjectNow(toSave);
    }
  }, 350);
}

export function getEditedDurationMs(clips: Clip[]): number {
  return clips.reduce((acc, clip) => acc + getClipDurationMs(clip), 0);
}

export function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function isTrackLocked(project: Project | null, trackId: TrackId): boolean {
  return Boolean(project?.trackSettings?.[trackId]?.locked);
}

export function clampCustomAspect(custom?: CustomAspectRatio): CustomAspectRatio {
  return clampCustomAspectRatio(custom ?? DEFAULT_CUSTOM_ASPECT_RATIO);
}

const noop = () => {};
const noopBool = () => false;
const noopNull = () => null;
const noopStr = () => '';

export const useProjectStoreBase = create<ProjectStore>()(
  temporal(
    (set, get) => ({
      project: null,
      view: 'landing',
      currentTimeMs: 0,
      isPlaying: false,
      selectedClipId: null,
      selectedClipIds: [],
      selectedClipAnchorId: null,
      selectedZoomId: null,
      selectedLayoutId: null,
      selectedAnnotationId: null,
      selectedTitleCardId: null,
      selectedCanvasItem: null,
      shuttleSpeed: 1,
      copiedProperties: null,
      activeInspectorTab: 'background',
      timelineZoom: 80,
      detectedSilences: [],
      waveformPeaks: [],
      isExportModalOpen: false,
      isShortcutsModalOpen: false,
      isExtensionModalOpen: false,
      isCommandPaletteOpen: false,
      isThumbnailModalOpen: false,
      isSupportModalOpen: false,
      isWalkthroughOpen: false,
      isAiModelsModalOpen: false,
      bypassAudioProcessing: false,
      previewQuality: 'auto',
      isCroppingSource: false,
      previewLookId: null,
      showSafeAreaGuides: false,
      saveStatus: 'saved',
      syncConflict: null,
      isSyncConflictModalOpen: false,
      lastSavedAt: null,
      isDemo: false,
      activeOperations: { export: 0, import: 0, ai: 0, recovery: 0 },
      toasts: [],

      setView: (view) => {
        if (view !== 'editor' && get().isDemo) {
          if (get().saveStatus === 'saving') return;
          get().setProject(null);
        }
        set({ view });
      },

      setProject: (rawProject, options) => {
        const prevProject = get().project;
        const wasDemo = get().isDemo;
        const isDemo = Boolean(rawProject && options?.demo);
        if (wasDemo && !isDemo) discardDemoMedia();
        const project = rawProject ? ensureProjectDefaults(rawProject) : null;
        if (saveDebounceTimer) {
          clearTimeout(saveDebounceTimer);
          saveDebounceTimer = null;
        }
        pendingProjectToSave = null;
        lastScheduledProject = project;
        lastPersistedProject = project;
        suppressAutoPersistProject = project;
        if (project && !isDemo) {
          lastKnownDbUpdatedAt.set(project.id, project.updatedAt);
        }
        set({
          project,
          isDemo,
          syncConflict: null,
          isSyncConflictModalOpen: false,
          ...(isDemo ? { activeInspectorTab: 'background' as const } : {}),
          currentTimeMs: 0,
          isPlaying: false,
          shuttleSpeed: 1,
          selectedClipId: project?.clips[0]?.id ?? null,
          selectedClipIds: project?.clips[0]?.id ? [project.clips[0].id] : [],
          selectedClipAnchorId: project?.clips[0]?.id ?? null,
          selectedZoomId: null,
          selectedLayoutId: null,
          selectedAnnotationId: null,
          selectedTitleCardId: null,
          detectedSilences: [],
          waveformPeaks: [],
          bypassAudioProcessing: false,
          isCroppingSource: false,
          previewLookId: null,
          saveStatus: isDemo ? 'idle' : 'saved',
        });
        if (wasDemo || isDemo || !project || (prevProject && prevProject.id !== project.id)) {
          useProjectStoreBase.temporal.getState().clear();
        }
      },

      keepDemo: async () => {
        const { project, isDemo, saveStatus } = get();
        if (!isDemo || !project || saveStatus === 'saving') return false;
        set({ saveStatus: 'saving' });
        try {
          const savedTs = await keepDemoMediaAndProject(project);
          lastKnownDbUpdatedAt.set(project.id, savedTs);
          lastPersistedProject = project;
          void requestPersistentStorageOnce();
          set({
            isDemo: false,
            saveStatus: 'saved',
            lastSavedAt: Date.now(),
            syncConflict: null,
            isSyncConflictModalOpen: false,
          });
          if (get().project !== project) schedulePersist(get().project);
          return true;
        } catch {
          set({ saveStatus: 'idle' });
          get().addToast('Could not keep a copy. Your demo is still open.', 'error');
          return false;
        }
      },

      flushPendingSave: async () => {
        if (get().isDemo) return true;
        if (saveDebounceTimer) {
          clearTimeout(saveDebounceTimer);
          saveDebounceTimer = null;
        }
        while (activeSavePromise) {
          await activeSavePromise;
        }
        const current = pendingProjectToSave || get().project;
        if (!current) return true;
        if (
          !pendingProjectToSave &&
          current === lastPersistedProject &&
          get().saveStatus === 'saved'
        ) {
          return true;
        }
        let ok = await persistProjectNow(current);
        while (pendingProjectToSave && !useProjectStoreBase.getState().syncConflict) {
          const next = pendingProjectToSave;
          ok = await persistProjectNow(next);
        }
        return ok;
      },

      setSyncConflictModalOpen: (open) => set({ isSyncConflictModalOpen: open }),

      reloadRemoteConflictVersion: async () => {
        const conflict = get().syncConflict;
        if (!conflict) return false;
        const fresh = await loadProject(conflict.projectId);
        if (!fresh) {
          set({
            syncConflict: {
              ...conflict,
              reason: 'deleted-remotely',
              remoteProject: null,
            },
          });
          get().addToast('The saved version no longer exists in storage.', 'error');
          return false;
        }
        get().setProject(fresh);
        get().addToast('Reloaded latest saved version from local storage.', 'info');
        return true;
      },

      saveConflictAsCopy: async () => {
        const current = get().syncConflict?.localProject ?? get().project;
        if (!current) return null;
        try {
          const primaryBlob = await loadMediaBlob(current.media.screenBlobId);
          if (!primaryBlob) {
            get().addToast(
              'Cannot save as copy because source media was removed when the other tab deleted this project.',
              'error'
            );
            return null;
          }
          const copy = await duplicateProject(
            current,
            `${(current.title || 'Untitled Project').trim()} (Conflict Copy)`
          );
          get().setProject(copy);
          get().addToast(`Saved your edits as "${copy.title}".`, 'success');
          return copy;
        } catch {
          get().addToast('Failed to save conflict copy locally.', 'error');
          return null;
        }
      },

      overwriteWithLocalConflict: async () => {
        const conflict = get().syncConflict;
        const current = conflict?.localProject ?? get().project;
        if (!current) return false;
        if (saveDebounceTimer) {
          clearTimeout(saveDebounceTimer);
          saveDebounceTimer = null;
        }
        const ok = await persistProjectNow(current, true);
        if (ok) {
          get().addToast('Saved this tab as the latest project revision.', 'success');
        }
        return ok;
      },

      discardRemoteDeletedProject: () => {
        if (saveDebounceTimer) {
          clearTimeout(saveDebounceTimer);
          saveDebounceTimer = null;
        }
        pendingProjectToSave = null;
        set({
          project: null,
          view: 'landing',
          saveStatus: 'idle',
          syncConflict: null,
          isSyncConflictModalOpen: false,
        });
      },

      replaceProjectAtomic: (nextProject) =>
        set((state) => {
          const updated = { ...nextProject, updatedAt: Date.now() };
          schedulePersist(updated);
          const newTotal = getEditedDurationMs(updated.clips);
          return {
            project: updated,
            selectedClipId: updated.clips[0]?.id ?? null,
            selectedClipIds: updated.clips[0]?.id ? [updated.clips[0].id] : [],
            selectedClipAnchorId: updated.clips[0]?.id ?? null,
            currentTimeMs: Math.min(state.currentTimeMs, newTotal),
            detectedSilences: [],
          };
        }),

      setPreviewLookId: (previewLookId) => set({ previewLookId }),
      setShowSafeAreaGuides: (showSafeAreaGuides) => set({ showSafeAreaGuides }),
      setCurrentTimeMs: (ms) => {
        const project = get().project;
        const maxMs = project ? getEditedDurationMs(project.clips) : 0;
        const clamped = Math.max(0, Math.min(ms, maxMs));
        set({ currentTimeMs: clamped });
      },
      setIsPlaying: (isPlaying) => set({ isPlaying, ...(isPlaying ? {} : { shuttleSpeed: 1 }) }),
      setShuttleSpeed: (shuttleSpeed) => set({ shuttleSpeed }),
      togglePlay: () => set((state) => ({ isPlaying: !state.isPlaying, shuttleSpeed: 1 })),
      setSelectedClipId: (selectedClipId) =>
        set({
          selectedClipId,
          selectedClipIds: selectedClipId ? [selectedClipId] : [],
          selectedClipAnchorId: selectedClipId,
        }),
      selectClip: (clipId, mode = 'replace') =>
        set((state) => {
          if (!clipId || !state.project) {
            return { selectedClipId: null, selectedClipIds: [], selectedClipAnchorId: null };
          }
          const clips = state.project.clips;
          if (!clips.some((c) => c.id === clipId)) return state;
          if (mode === 'replace') {
            return {
              selectedClipId: clipId,
              selectedClipIds: [clipId],
              selectedClipAnchorId: clipId,
            };
          }
          if (mode === 'toggle') {
            const exists = state.selectedClipIds.includes(clipId);
            const nextIds = exists
              ? state.selectedClipIds.filter((id) => id !== clipId)
              : [...state.selectedClipIds, clipId];
            return {
              selectedClipIds: nextIds,
              selectedClipId: nextIds.length > 0 ? nextIds[nextIds.length - 1] : null,
              selectedClipAnchorId: clipId,
            };
          }
          const anchorId = state.selectedClipAnchorId ?? state.selectedClipId ?? clipId;
          const aIdx = clips.findIndex((c) => c.id === anchorId);
          const bIdx = clips.findIndex((c) => c.id === clipId);
          if (aIdx < 0 || bIdx < 0) {
            return {
              selectedClipId: clipId,
              selectedClipIds: [clipId],
              selectedClipAnchorId: clipId,
            };
          }
          const lo = Math.min(aIdx, bIdx);
          const hi = Math.max(aIdx, bIdx);
          const rangeIds = clips.slice(lo, hi + 1).map((c) => c.id);
          return {
            selectedClipId: clipId,
            selectedClipIds: rangeIds,
            selectedClipAnchorId: anchorId,
          };
        }),
      clearSelection: () =>
        set({
          selectedClipId: null,
          selectedClipIds: [],
          selectedClipAnchorId: null,
          selectedZoomId: null,
          selectedLayoutId: null,
          selectedAnnotationId: null,
          selectedTitleCardId: null,
          selectedCanvasItem: null,
        }),
      setSelectedZoomId: (selectedZoomId) =>
        set((state) => ({
          selectedZoomId,
          selectedLayoutId: null,
          selectedAnnotationId: null,
          selectedTitleCardId: null,
          selectedCanvasItem: null,
          activeInspectorTab: selectedZoomId ? 'zoom' : state.activeInspectorTab,
        })),
      setSelectedLayoutId: (selectedLayoutId) =>
        set((state) => ({
          selectedLayoutId,
          selectedZoomId: null,
          selectedAnnotationId: null,
          selectedTitleCardId: null,
          selectedCanvasItem: null,
          activeInspectorTab: selectedLayoutId ? 'camera' : state.activeInspectorTab,
        })),
      setSelectedAnnotationId: (selectedAnnotationId) =>
        set((state) => ({
          selectedAnnotationId,
          selectedZoomId: null,
          selectedLayoutId: null,
          selectedTitleCardId: null,
          selectedCanvasItem: null,
          activeInspectorTab: selectedAnnotationId ? 'overlays' : state.activeInspectorTab,
        })),
      setSelectedTitleCardId: (selectedTitleCardId) =>
        set({
          selectedTitleCardId,
          selectedZoomId: null,
          selectedLayoutId: null,
          selectedAnnotationId: null,
          selectedCanvasItem: null,
        }),
      setSelectedCanvasItem: (selectedCanvasItem) =>
        set(
          selectedCanvasItem
            ? {
                selectedCanvasItem,
                selectedZoomId: null,
                selectedLayoutId: null,
                selectedAnnotationId: null,
                selectedTitleCardId: null,
              }
            : { selectedCanvasItem: null }
        ),
      setActiveInspectorTab: (activeInspectorTab) => set({ activeInspectorTab, previewLookId: null }),
      setTimelineZoom: (timelineZoom) =>
        set({ timelineZoom: Math.max(20, Math.min(360, timelineZoom)) }),
      setDetectedSilences: (detectedSilences) => set({ detectedSilences }),
      setWaveformPeaks: (waveformPeaks) => set({ waveformPeaks }),
      setExportModalOpen: (isExportModalOpen) => set({ isExportModalOpen, previewLookId: null }),
      setShortcutsModalOpen: (isShortcutsModalOpen) => set({ isShortcutsModalOpen }),
      setExtensionModalOpen: (isExtensionModalOpen) => set({ isExtensionModalOpen }),
      setCommandPaletteOpen: (isCommandPaletteOpen) => set({ isCommandPaletteOpen }),
      setThumbnailModalOpen: (isThumbnailModalOpen) => set({ isThumbnailModalOpen }),
      setSupportModalOpen: (isSupportModalOpen) => set({ isSupportModalOpen }),
      setWalkthroughOpen: (isWalkthroughOpen) => set({ isWalkthroughOpen }),
      setAiModelsModalOpen: (isAiModelsModalOpen) => set({ isAiModelsModalOpen }),
      setBypassAudioProcessing: (bypassAudioProcessing) => set({ bypassAudioProcessing }),
      setPreviewQuality: (previewQuality) => set({ previewQuality }),
      setIsCroppingSource: (isCroppingSource) => set({ isCroppingSource }),

      addToast: (message, type = 'info') => {
        const cleanMessage = message.trim();
        const existing = get().toasts.find((t) => t.message === cleanMessage && t.type === type);
        const id = existing?.id ?? createId('toast');
        const durationMs = type === 'error' ? 6000 : 3200;

        set((state) => {
          if (existing) {
            return {
              toasts: [
                ...state.toasts.filter((t) => t.id !== existing.id),
                { ...existing, count: (existing.count ?? 1) + 1 },
              ],
            };
          }
          const next = [...state.toasts, { id, message: cleanMessage, type, count: 1 }];
          while (next.length > MAX_VISIBLE_TOASTS) {
            // Prefer keeping unread errors visible over transient info/success toasts.
            const dropIdx = next.findIndex((t) => t.type !== 'error');
            const removed = next.splice(dropIdx >= 0 ? dropIdx : 0, 1)[0];
            if (removed) {
              const timer = toastTimers.get(removed.id);
              if (timer) {
                clearTimeout(timer);
                toastTimers.delete(removed.id);
              }
            }
          }
          return { toasts: next };
        });
        if (type !== 'error') {
          scheduleToastDismiss(id, durationMs, get().removeToast);
        } else {
          const prev = toastTimers.get(id);
          if (prev) {
            clearTimeout(prev);
            toastTimers.delete(id);
          }
        }
      },

      removeToast: (id) => {
        const timer = toastTimers.get(id);
        if (timer) {
          clearTimeout(timer);
          toastTimers.delete(id);
        }
        set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
      },

      beginBusyOperation: (kind) =>
        set((state) => ({
          activeOperations: {
            ...state.activeOperations,
            [kind]: state.activeOperations[kind] + 1,
          },
        })),

      endBusyOperation: (kind) =>
        set((state) => ({
          activeOperations: {
            ...state.activeOperations,
            [kind]: Math.max(0, state.activeOperations[kind] - 1),
          },
        })),

      // Studio-only actions registered synchronously when src/store/useProjectStore.ts loads.
      updateTitle: noop,
      updateCanvasStyle: noop,
      updateWebcamConfig: noop,
      updateAudioConfig: noop,
      updateCursorConfig: noop,
      updateKeystrokeHudConfig: noop,
      updateCaptionConfig: noop,
      updateMusicTrack: noop,
      updateBrandWatermark: noop,
      applyLook: noop,
      removeLook: noop,
      restorePreviousAppearance: noop,
      resetVisualAppearance: noop,
      setCompositionLayout: noop,
      resetCameraPosition: noop,
      resetCameraAppearance: noop,
      recoverLegacyLayouts: noop,
      resetCaptionStyling: noop,
      applyPublishingPreset: noop,
      splitClipAt: noop,
      insertFreezeFrameAt: noop,
      deleteClip: noop,
      deleteSelectedClips: noop,
      duplicateSelectedClips: noop,
      moveSelectedClips: noop,
      trimClip: noop,
      setClipSpeed: noop,
      setClipVolume: noop,
      setClipTransition: noop,
      updateTrackSetting: noop,
      setSnappingEnabled: noop,
      setProjectFps: noop,
      copyProperties: noopBool,
      pasteProperties: noopBool,
      resetStageTransform: noop,
      appendClip: noop,
      removeSilenceRegions: noop,
      removeTimelineRanges: noop,
      resetActiveComposition: noop,
      createProjectSnapshot: noopNull,
      restoreProjectSnapshot: noop,
      deleteProjectSnapshot: noop,
      addZoomSegment: noopStr,
      updateZoomSegment: noop,
      deleteZoomSegment: noop,
      setZoomSegments: noop,
      applyZoomSuggestions: noop,
      setTelemetry: noop,
      setTranscript: noop,
      updateTranscriptWord: noop,
      deleteTranscriptWordsAndCut: noop,
      addLayoutSegment: noopStr,
      updateLayoutSegment: noop,
      deleteLayoutSegment: noop,
      addAnnotation: noopStr,
      duplicateAnnotation: noopNull,
      updateAnnotation: noop,
      deleteAnnotation: noop,
      addTitleCard: noopStr,
      updateTitleCard: noop,
      deleteTitleCard: noop,
      addVoiceoverClip: noopStr,
      deleteVoiceoverClip: noop,
      updateRetentionBar: noop,
      updateLowerThird: noop,
      addChapter: noopStr,
      applyChapterSuggestions: noop,
      updateChapter: noop,
      deleteChapter: noop,
    }),
    {
      partialize: (state): EditableProjectState => ({
        project: state.project,
      }),
      equality: (past, current) => past.project === current.project,
      limit: 50,
    }
  )
);

// Automatically schedule IndexedDB persistence when Undo/Redo restores a previous Project snapshot.
let lastObservedProjectRef: Project | null = useProjectStoreBase.getState().project;
useProjectStoreBase.subscribe((state) => {
  const cur = state.project;
  if (cur === lastObservedProjectRef) return;
  lastObservedProjectRef = cur;
  if (!cur || cur === suppressAutoPersistProject || cur === lastScheduledProject) {
    suppressAutoPersistProject = null;
    return;
  }
  schedulePersist(cur);
});
