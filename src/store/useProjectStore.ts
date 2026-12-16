import { create } from 'zustand';
import { temporal } from 'zundo';
import {
  isPresetOriginLayoutSegment,
  resolveAspectCameraPlacement,
  resolveCompositionLayoutForAspect,
} from '../engine/compositor/cameraLayout';
import {
  getClipDurationMs,
  getClipTimelineBounds,
  shiftChaptersForCuts,
  shiftSegmentsForCuts,
} from '../engine/compositor/timelineMath';
import {
  applyLookRecipe,
  findLookRecipe,
  isAppearanceCustomizedFromLook,
  removeLookFromProject,
  resetVisualAppearance as resetProjectVisualAppearance,
  restorePreviousAppearance as restoreProjectPreviousAppearance,
} from '../engine/presets/lookRecipes';
import { PUBLISHING_EXPORT_PRESETS } from '../engine/presets/exportPresets';
import {
  clampWebcamSize,
  createPlacementFromWebcam,
  DEFAULT_CAPTION_CONFIG,
  DEFAULT_CUSTOM_ASPECT_RATIO,
  DEFAULT_LOWER_THIRD,
  DEFAULT_RETENTION_BAR,
  DEFAULT_STAGE_TRANSFORM,
  DEFAULT_WEBCAM_CONFIG,
  clampCustomAspectRatio,
  ensureProjectDefaults,
  MAX_PROJECT_SNAPSHOTS,
  type AnnotationSegment,
  type AspectCameraPlacement,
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
  type ProjectSnapshot,
  type RetentionBarConfig,
  type SilenceRegion,
  type StageTransformConfig,
  type TrackId,
  type TrackState,
  type TitleCardSegment,
  type TranscriptWord,
  type VoiceoverClip,
  type WebcamConfig,
  type ZoomSegment,
} from '../types/project';
import {
  DEFAULT_CURSOR_CONFIG,
  DEFAULT_KEYSTROKE_HUD_CONFIG,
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

interface EditableProjectState {
  project: Project | null;
}

interface UIAndPlaybackState {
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
  timelineZoom: number; // pixels per second (20..240)
  detectedSilences: SilenceRegion[];
  waveformPeaks: number[];
  isExportModalOpen: boolean;
  isShortcutsModalOpen: boolean;
  isExtensionModalOpen: boolean;
  isCommandPaletteOpen: boolean;
  isThumbnailModalOpen: boolean;
  isSupportModalOpen: boolean;
  isWalkthroughOpen: boolean;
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

interface ProjectActions {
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
      useProjectStore
        .getState()
        .addToast('Close other open Framely tabs to finish updating local project storage.', 'error');
    }
  });

  subscribeDataSync((type) => {
    if (type !== 'projects-changed') return;
    const state = useProjectStore.getState();
    const cur = state.project;
    if (!cur || state.isDemo || state.view !== 'editor') return;
    if (state.saveStatus === 'saving' || activeSavePromise) return;
    const known = lastKnownDbUpdatedAt.get(cur.id);
    if (known === undefined) return;
    void loadProject(cur.id)
      .then((remote) => {
        const latestState = useProjectStore.getState();
        if (!latestState.project || latestState.project.id !== cur.id || latestState.isDemo) return;
        const stillKnown = lastKnownDbUpdatedAt.get(cur.id);
        if (stillKnown === undefined) return;
        if (!remote) {
          const alreadyOpen = latestState.syncConflict?.projectId === cur.id;
          useProjectStore.setState({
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
          useProjectStore.setState({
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
  const state = useProjectStore.getState();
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
  const existingConflict = useProjectStore.getState().syncConflict;
  if (!forceOverwrite && existingConflict?.projectId === project.id) {
    pendingProjectToSave = project;
    return false;
  }

  const seq = persistSeq;
  pendingProjectToSave = null;
  if (useProjectStore.getState().saveStatus !== 'saving') {
    useProjectStore.setState({ saveStatus: 'saving' });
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
        const alreadyOpen = useProjectStore.getState().syncConflict?.projectId === project.id;
        useProjectStore.setState({
          saveStatus: 'conflict',
          isSyncConflictModalOpen: alreadyOpen ? useProjectStore.getState().isSyncConflictModalOpen : true,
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
        useProjectStore.setState({
          saveStatus: 'saved',
          lastSavedAt: Date.now(),
          syncConflict: null,
          isSyncConflictModalOpen: false,
        });
      }
      return true;
    } catch {
      useProjectStore.setState({ saveStatus: 'error' });
      useProjectStore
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

function schedulePersist(project: Project | null) {
  if (!project || useProjectStore.getState().isDemo) return;
  const activeConflict = useProjectStore.getState().syncConflict;
  if (activeConflict && activeConflict.projectId === project.id) {
    pendingProjectToSave = project;
    useProjectStore.setState({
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
  if (useProjectStore.getState().saveStatus !== 'saving') {
    useProjectStore.setState({ saveStatus: 'saving' });
  }
  if (saveDebounceTimer) clearTimeout(saveDebounceTimer);
  saveDebounceTimer = setTimeout(() => {
    saveDebounceTimer = null;
    const toSave = pendingProjectToSave || useProjectStore.getState().project;
    if (toSave) {
      void persistProjectNow(toSave);
    }
  }, 350);
}

export function getEditedDurationMs(clips: Clip[]): number {
  return clips.reduce((acc, clip) => acc + getClipDurationMs(clip), 0);
}

function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function cutRangesFromClips(
  clips: Clip[],
  ranges: { startTimeMs: number; endTimeMs: number }[]
): Clip[] {
  const sorted = [...ranges]
    .filter((r) => r.endTimeMs > r.startTimeMs)
    .sort((a, b) => a.startTimeMs - b.startTimeMs);
  if (sorted.length === 0) return clips;

  let timelineCursor = 0;
  const nextClips: Clip[] = [];

  for (const clip of clips) {
    const clipDuration = getClipDurationMs(clip);
    const clipStart = timelineCursor;
    const clipEnd = clipStart + clipDuration;

    if (clip.isFreeze) {
      let remaining = clipDuration;
      for (const r of sorted) {
        if (r.endTimeMs <= clipStart || r.startTimeMs >= clipEnd) continue;
        remaining -= Math.min(r.endTimeMs, clipEnd) - Math.max(r.startTimeMs, clipStart);
      }
      if (remaining > 180) {
        nextClips.push({ ...clip, freezeDurationMs: Math.round(remaining) });
      }
      timelineCursor = clipEnd;
      continue;
    }

    let localStart = clipStart;
    for (const r of sorted) {
      if (r.endTimeMs <= localStart || r.startTimeMs >= clipEnd) continue;
      const cutStart = Math.max(r.startTimeMs, localStart);
      const cutEnd = Math.min(r.endTimeMs, clipEnd);

      if (cutStart - localStart > 120) {
        const segSourceStart = clip.sourceStartMs + (localStart - clipStart) * clip.speed;
        const segSourceEnd = clip.sourceStartMs + (cutStart - clipStart) * clip.speed;
        nextClips.push({
          id: createId('clip'),
          sourceBlobId: clip.sourceBlobId,
          sourceStartMs: Math.round(segSourceStart),
          sourceEndMs: Math.round(segSourceEnd),
          speed: clip.speed,
          transition: clip.transition,
        });
      }
      localStart = cutEnd;
    }

    if (clipEnd - localStart > 120) {
      const segSourceStart = clip.sourceStartMs + (localStart - clipStart) * clip.speed;
      nextClips.push({
        id: createId('clip'),
        sourceBlobId: clip.sourceBlobId,
        sourceStartMs: Math.round(segSourceStart),
        sourceEndMs: clip.sourceEndMs,
        speed: clip.speed,
        transition: clip.transition,
      });
    }

    timelineCursor = clipEnd;
  }

  return nextClips.length > 0 ? nextClips : clips;
}

export function isTrackLocked(project: Project | null, trackId: TrackId): boolean {
  return Boolean(project?.trackSettings?.[trackId]?.locked);
}

export function clampCustomAspect(custom?: CustomAspectRatio): CustomAspectRatio {
  return clampCustomAspectRatio(custom ?? DEFAULT_CUSTOM_ASPECT_RATIO);
}

function applyCutShiftsToProject(
  project: Project,
  nextClips: Clip[],
  cutRanges: { startTimeMs: number; endTimeMs: number }[],
  extra?: Partial<Project>
): Project {
  const newTotal = getEditedDurationMs(nextClips);
  return {
    ...project,
    ...extra,
    clips: nextClips,
    zoomSegments: isTrackLocked(project, 'zoom')
      ? project.zoomSegments
      : shiftSegmentsForCuts(project.zoomSegments, cutRanges, newTotal, 250) ?? [],
    layoutSegments: isTrackLocked(project, 'layout')
      ? project.layoutSegments
      : shiftSegmentsForCuts(project.layoutSegments, cutRanges, newTotal, 200),
    annotations: isTrackLocked(project, 'overlays')
      ? project.annotations
      : shiftSegmentsForCuts(project.annotations, cutRanges, newTotal, 200),
    titleCards: isTrackLocked(project, 'overlays')
      ? project.titleCards
      : shiftSegmentsForCuts(project.titleCards, cutRanges, newTotal, 200),
    chapters: shiftChaptersForCuts(project.chapters, cutRanges, newTotal),
    updatedAt: Date.now(),
  };
}

export const useProjectStore = create<ProjectStore>()(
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
          isCroppingSource: false,
          previewLookId: null,
          saveStatus: isDemo ? 'idle' : 'saved',
        });
        if (wasDemo || isDemo || !project || (prevProject && prevProject.id !== project.id)) {
          useProjectStore.temporal.getState().clear();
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
          set({ isDemo: false, saveStatus: 'saved', lastSavedAt: Date.now(), syncConflict: null, isSyncConflictModalOpen: false });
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
        while (pendingProjectToSave && !useProjectStore.getState().syncConflict) {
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

      updateTitle: (title) =>
        set((state) => {
          if (!state.project) return state;
          const updated = { ...state.project, title, updatedAt: Date.now() };
          schedulePersist(updated);
          return { project: updated };
        }),

      updateCanvasStyle: (partial) =>
        set((state) => {
          if (!state.project) return state;
          const prevCanvas = state.project.canvasStyle;
          const prevAspect = prevCanvas.aspectRatio;
          const nextAspect = partial.aspectRatio ?? prevAspect;
          const aspectChanged = nextAspect !== prevAspect;

          let nextWebcam = state.project.webcamConfig;
          const nextCompByAspect = { ...(prevCanvas.compositionByAspect ?? {}), ...(partial.compositionByAspect ?? {}) };

          if (aspectChanged) {
            const currentPlacement = resolveAspectCameraPlacement(state.project);
            const placements = {
              ...(nextWebcam.aspectPlacements ?? {}),
              [prevAspect]: currentPlacement,
            };
            const prevPlacement =
              placements[nextAspect];
            const restoredPlacement: AspectCameraPlacement =
              prevPlacement ?? {
                ...currentPlacement,
                sizePercent:
                  nextAspect === '9:16' || nextAspect === '4:5'
                    ? clampWebcamSize(Math.min(currentPlacement.sizePercent, 24))
                    : currentPlacement.sizePercent,
              };
            placements[nextAspect] = restoredPlacement;

            nextWebcam = {
              ...nextWebcam,
              enabled: restoredPlacement.visible,
              corner: restoredPlacement.corner,
              customX: restoredPlacement.customX,
              customY: restoredPlacement.customY,
              sizePercent: restoredPlacement.sizePercent,
              shape: restoredPlacement.shape,
              aspectPlacements: placements,
            };

            const prevComp = resolveCompositionLayoutForAspect(state.project, prevAspect);
            if (!nextCompByAspect[prevAspect]) {
              nextCompByAspect[prevAspect] = prevComp;
            }
          }

          const nextCompositionLayout = aspectChanged
            ? partial.compositionLayout ?? nextCompByAspect[nextAspect] ?? 'floating'
            : partial.compositionLayout ?? prevCanvas.compositionLayout ?? 'floating';

          if (partial.compositionLayout) {
            nextCompByAspect[nextAspect] = partial.compositionLayout;
          }

          const nextCanvas: CanvasStyle = {
            ...prevCanvas,
            ...partial,
            ...(partial.customAspectRatio
              ? { customAspectRatio: clampCustomAspect(partial.customAspectRatio) }
              : {}),
            ...(partial.stageTransform
              ? {
                  stageTransform: {
                    ...DEFAULT_STAGE_TRANSFORM,
                    ...prevCanvas.stageTransform,
                    ...partial.stageTransform,
                  },
                }
              : {}),
            compositionLayout: nextCompositionLayout,
            compositionByAspect: nextCompByAspect,
          };

          let nextAppliedLook = state.project.appliedLook ?? null;
          if (nextAppliedLook) {
            const recipe = findLookRecipe(nextAppliedLook.lookId);
            if (recipe) {
              nextAppliedLook = {
                ...nextAppliedLook,
                customized: isAppearanceCustomizedFromLook(nextCanvas, recipe),
              };
            }
          }

          const updated: Project = {
            ...state.project,
            canvasStyle: nextCanvas,
            webcamConfig: nextWebcam,
            appliedLook: nextAppliedLook,
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      updateWebcamConfig: (partial) =>
        set((state) => {
          if (!state.project) return state;
          const activeAspect = state.project.canvasStyle.aspectRatio;
          const prevWc = state.project.webcamConfig;
          const merged: WebcamConfig = {
            ...prevWc,
            ...partial,
            sizePercent: clampWebcamSize(partial.sizePercent ?? prevWc.sizePercent),
            cropZoom: Math.max(1, Math.min(1.6, partial.cropZoom ?? prevWc.cropZoom ?? 1)),
            cropOffsetY: Math.max(-0.25, Math.min(0.25, partial.cropOffsetY ?? prevWc.cropOffsetY ?? 0)),
          };
          const placement = createPlacementFromWebcam(merged);
          merged.aspectPlacements = {
            ...(prevWc.aspectPlacements ?? {}),
            ...(partial.aspectPlacements ?? {}),
            [activeAspect]: placement,
          };

          const updated: Project = {
            ...state.project,
            webcamConfig: merged,
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      setPreviewLookId: (previewLookId) => set({ previewLookId }),
      setShowSafeAreaGuides: (showSafeAreaGuides) => set({ showSafeAreaGuides }),

      applyLook: (lookId) =>
        set((state) => {
          if (!state.project) return { previewLookId: null };
          const recipe = findLookRecipe(lookId);
          if (!recipe) return { previewLookId: null };
          const updated = applyLookRecipe(state.project, recipe);
          schedulePersist(updated);
          return { project: updated, previewLookId: null };
        }),

      removeLook: () =>
        set((state) => {
          if (!state.project) return { previewLookId: null };
          const updated = removeLookFromProject(state.project);
          schedulePersist(updated);
          return { project: updated, previewLookId: null };
        }),

      restorePreviousAppearance: () =>
        set((state) => {
          if (!state.project) return { previewLookId: null };
          const updated = restoreProjectPreviousAppearance(state.project);
          schedulePersist(updated);
          return { project: updated, previewLookId: null };
        }),

      resetVisualAppearance: () =>
        set((state) => {
          if (!state.project) return { previewLookId: null };
          const updated = resetProjectVisualAppearance(state.project);
          schedulePersist(updated);
          return { project: updated, previewLookId: null };
        }),

      setCompositionLayout: (mode) =>
        set((state) => {
          if (!state.project) return state;
          const activeAspect = state.project.canvasStyle.aspectRatio;
          const updated: Project = {
            ...state.project,
            canvasStyle: {
              ...state.project.canvasStyle,
              compositionLayout: mode,
              compositionByAspect: {
                ...(state.project.canvasStyle.compositionByAspect ?? {}),
                [activeAspect]: mode,
              },
            },
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      resetCameraPosition: () =>
        set((state) => {
          if (!state.project) return state;
          const activeAspect = state.project.canvasStyle.aspectRatio;
          const prevWc = state.project.webcamConfig;
          const nextWc: WebcamConfig = {
            ...prevWc,
            corner: DEFAULT_WEBCAM_CONFIG.corner,
            customX: DEFAULT_WEBCAM_CONFIG.customX,
            customY: DEFAULT_WEBCAM_CONFIG.customY,
            sizePercent: DEFAULT_WEBCAM_CONFIG.sizePercent,
          };
          nextWc.aspectPlacements = {
            ...(prevWc.aspectPlacements ?? {}),
            [activeAspect]: createPlacementFromWebcam(nextWc),
          };
          const updated: Project = {
            ...state.project,
            webcamConfig: nextWc,
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      resetCameraAppearance: () =>
        set((state) => {
          if (!state.project) return state;
          const prevWc = state.project.webcamConfig;
          const activeAspect = state.project.canvasStyle.aspectRatio;
          const nextWc: WebcamConfig = {
            ...prevWc,
            shape: DEFAULT_WEBCAM_CONFIG.shape,
            cornerRadius: DEFAULT_WEBCAM_CONFIG.cornerRadius,
            borderWidth: DEFAULT_WEBCAM_CONFIG.borderWidth,
            borderColor: DEFAULT_WEBCAM_CONFIG.borderColor,
            shadowEnabled: DEFAULT_WEBCAM_CONFIG.shadowEnabled,
            mirrored: DEFAULT_WEBCAM_CONFIG.mirrored,
            autoShrinkOnZoom: DEFAULT_WEBCAM_CONFIG.autoShrinkOnZoom,
            cropZoom: DEFAULT_WEBCAM_CONFIG.cropZoom,
            cropOffsetY: DEFAULT_WEBCAM_CONFIG.cropOffsetY,
            bgMode: DEFAULT_WEBCAM_CONFIG.bgMode,
            bgBlurStrength: DEFAULT_WEBCAM_CONFIG.bgBlurStrength,
            bgBackdropColor: DEFAULT_WEBCAM_CONFIG.bgBackdropColor,
          };
          nextWc.aspectPlacements = {
            ...(prevWc.aspectPlacements ?? {}),
            [activeAspect]: createPlacementFromWebcam(nextWc),
          };
          const updated: Project = {
            ...state.project,
            webcamConfig: nextWc,
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      recoverLegacyLayouts: (mode = 'preset-only') =>
        set((state) => {
          if (!state.project) return state;
          const nextSegments =
            mode === 'all'
              ? []
              : (state.project.layoutSegments ?? []).filter((s) => !isPresetOriginLayoutSegment(s));
          const updated: Project = {
            ...state.project,
            layoutSegments: nextSegments,
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated, selectedLayoutId: null };
        }),

      resetCaptionStyling: () =>
        set((state) => {
          if (!state.project) return state;
          const prevEnabled = state.project.captionConfig?.enabled ?? DEFAULT_CAPTION_CONFIG.enabled;
          const updated: Project = {
            ...state.project,
            captionConfig: {
              ...DEFAULT_CAPTION_CONFIG,
              enabled: prevEnabled,
            },
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      applyPublishingPreset: (presetId, includeRecommendedComposition = false) => {
        const preset = PUBLISHING_EXPORT_PRESETS.find((p) => p.id === presetId);
        if (!preset) return;
        get().updateCanvasStyle({
          aspectRatio: preset.aspectRatio,
          ...(includeRecommendedComposition && preset.recommendedComposition
            ? { compositionLayout: preset.recommendedComposition }
            : {}),
        });
      },

      updateAudioConfig: (partial) =>
        set((state) => {
          if (!state.project) return state;
          const updated: Project = {
            ...state.project,
            audioConfig: { ...state.project.audioConfig, ...partial },
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      updateCursorConfig: (partial) =>
        set((state) => {
          if (!state.project) return state;
          const updated: Project = {
            ...state.project,
            cursorConfig: {
              ...DEFAULT_CURSOR_CONFIG,
              ...state.project.cursorConfig,
              ...partial,
            },
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      updateKeystrokeHudConfig: (partial) =>
        set((state) => {
          if (!state.project) return state;
          const updated: Project = {
            ...state.project,
            keystrokeHudConfig: {
              ...DEFAULT_KEYSTROKE_HUD_CONFIG,
              ...state.project.keystrokeHudConfig,
              ...partial,
            },
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      updateCaptionConfig: (partial) =>
        set((state) => {
          if (!state.project) return state;
          const updated: Project = {
            ...state.project,
            captionConfig: {
              enabled: true,
              preset: 'creator-pop',
              fontSize: 32,
              verticalPosition: 82,
              maxWordsPerLine: 4,
              textColor: '#ffffff',
              highlightColor: '#6366f1',
              ...state.project.captionConfig,
              ...partial,
            },
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      updateMusicTrack: (partial) =>
        set((state) => {
          if (!state.project) return state;
          const updated: Project = {
            ...state.project,
            musicTrack: {
              enabled: false,
              sourceType: 'synth',
              synthPreset: 'lofi-chill',
              title: 'Lo-Fi Ambient Bed',
              volume: 0.22,
              autoDuck: true,
              ...state.project.musicTrack,
              ...partial,
            },
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      updateBrandWatermark: (partial) =>
        set((state) => {
          if (!state.project) return state;
          const updated: Project = {
            ...state.project,
            brandWatermark: {
              enabled: false,
              corner: 'top-right',
              sizePx: 44,
              opacity: 0.85,
              ...state.project.brandWatermark,
              ...partial,
            },
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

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
      setPreviewQuality: (previewQuality) => set({ previewQuality }),
      setIsCroppingSource: (isCroppingSource) => set({ isCroppingSource }),

      addToast: (message, type = 'info') => {
        const id = createId('toast');
        // Replace any identical active toast so fast repeat actions do not stack duplicates
        set((state) => ({
          toasts: [
            ...state.toasts.filter((t) => !(t.message === message && t.type === type)),
            { id, message, type },
          ],
        }));
        setTimeout(() => {
          get().removeToast(id);
        }, 3500);
      },

      removeToast: (id) =>
        set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),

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

      splitClipAt: (timelineMs) => {
        if (isTrackLocked(get().project, 'video')) {
          get().addToast('Video track is locked. Unlock it to split clips.', 'info');
          return;
        }
        set((state) => {
          if (!state.project) return state;
          let cursor = 0;
          const nextClips: Clip[] = [];
          let splitHappened = false;

          for (const clip of state.project.clips) {
            const clipDuration = getClipDurationMs(clip);
            const clipEnd = cursor + clipDuration;

            if (!splitHappened && timelineMs > cursor + 150 && timelineMs < clipEnd - 150) {
              if (clip.isFreeze) {
                const firstDur = Math.round(timelineMs - cursor);
                const secondDur = Math.max(200, Math.round(clipDuration - firstDur));
                nextClips.push({ ...clip, freezeDurationMs: firstDur });
                nextClips.push({ ...clip, id: createId('clip'), freezeDurationMs: secondDur });
                splitHappened = true;
              } else {
                const offsetSourceMs = (timelineMs - cursor) * clip.speed;
                const splitSourceMs = Math.round(clip.sourceStartMs + offsetSourceMs);
                nextClips.push({
                  ...clip,
                  sourceEndMs: splitSourceMs,
                });
                nextClips.push({
                  id: createId('clip'),
                  sourceBlobId: clip.sourceBlobId,
                  sourceStartMs: splitSourceMs,
                  sourceEndMs: clip.sourceEndMs,
                  speed: clip.speed,
                  transition: clip.transition,
                });
                splitHappened = true;
              }
            } else {
              nextClips.push(clip);
            }
            cursor = clipEnd;
          }

          if (!splitHappened) return state;
          const updated: Project = {
            ...state.project,
            clips: nextClips,
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        });
      },

      insertFreezeFrameAt: (timelineMs, durationMs = 2000) => {
        if (isTrackLocked(get().project, 'video')) {
          get().addToast('Video track is locked. Unlock it to insert a freeze frame.', 'info');
          return;
        }
        set((state) => {
          if (!state.project || state.project.clips.length === 0) return state;
          const safeDur = Math.max(300, Math.round(durationMs));
          const nextClips: Clip[] = [];
          let cursor = 0;
          let inserted = false;
          let freezeClipId: string | null = null;

          for (let i = 0; i < state.project.clips.length; i++) {
            const clip = state.project.clips[i];
            const clipDuration = getClipDurationMs(clip);
            const clipEnd = cursor + clipDuration;
            const isLast = i === state.project.clips.length - 1;

            if (!inserted && (timelineMs <= clipEnd + 1 || isLast)) {
              if (clip.isFreeze) {
                freezeClipId = clip.id;
                nextClips.push({
                  ...clip,
                  freezeDurationMs: clipDuration + safeDur,
                });
              } else {
                const localOffset = Math.max(0, Math.min(clipDuration, timelineMs - cursor));
                const splitSourceMs = Math.round(
                  Math.min(clip.sourceEndMs, clip.sourceStartMs + localOffset * clip.speed)
                );
                const freezeClip: Clip = {
                  id: createId('clip'),
                  sourceBlobId: clip.sourceBlobId,
                  sourceStartMs: splitSourceMs,
                  sourceEndMs: splitSourceMs,
                  speed: 1,
                  transition: 'cut',
                  isFreeze: true,
                  freezeDurationMs: safeDur,
                };
                freezeClipId = freezeClip.id;

                if (localOffset <= 120) {
                  nextClips.push(freezeClip, clip);
                } else if (clipDuration - localOffset <= 120) {
                  nextClips.push(clip, freezeClip);
                } else {
                  nextClips.push(
                    { ...clip, sourceEndMs: splitSourceMs },
                    freezeClip,
                    {
                      id: createId('clip'),
                      sourceBlobId: clip.sourceBlobId,
                      sourceStartMs: splitSourceMs,
                      sourceEndMs: clip.sourceEndMs,
                      speed: clip.speed,
                      transition: clip.transition,
                    }
                  );
                }
              }
              inserted = true;
            } else {
              nextClips.push(clip);
            }
            cursor = clipEnd;
          }

          if (!inserted) return state;

          const shiftRange = <T extends { startTimeMs: number; endTimeMs: number }>(arr: T[]) =>
            arr.map((seg) => {
              if (seg.startTimeMs >= timelineMs) {
                return {
                  ...seg,
                  startTimeMs: seg.startTimeMs + safeDur,
                  endTimeMs: seg.endTimeMs + safeDur,
                };
              }
              if (seg.endTimeMs > timelineMs) {
                return { ...seg, endTimeMs: seg.endTimeMs + safeDur };
              }
              return seg;
            });

          const updated: Project = {
            ...state.project,
            clips: nextClips,
            zoomSegments: shiftRange(state.project.zoomSegments),
            layoutSegments: state.project.layoutSegments
              ? shiftRange(state.project.layoutSegments)
              : undefined,
            annotations: state.project.annotations
              ? shiftRange(state.project.annotations)
              : undefined,
            titleCards: state.project.titleCards
              ? shiftRange(state.project.titleCards)
              : undefined,
            chapters: state.project.chapters
              ? state.project.chapters.map((ch) =>
                  ch.timeMs >= timelineMs ? { ...ch, timeMs: ch.timeMs + safeDur } : ch
                )
              : undefined,
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return {
            project: updated,
            selectedClipId: freezeClipId ?? state.selectedClipId,
          };
        });
      },

      deleteClip: (clipId) => {
        if (isTrackLocked(get().project, 'video')) {
          get().addToast('Video track is locked. Unlock it to delete clips.', 'info');
          return;
        }
        set((state) => {
          if (!state.project || state.project.clips.length <= 1) return state;
          const idx = state.project.clips.findIndex((c) => c.id === clipId);
          if (idx < 0) return state;
          const bounds = getClipTimelineBounds(state.project.clips, idx);
          const cutRanges = [{ startTimeMs: bounds.startMs, endTimeMs: bounds.endMs }];
          const nextClips = state.project.clips.filter((c) => c.id !== clipId);
          const newTotal = getEditedDurationMs(nextClips);
          const updated = applyCutShiftsToProject(state.project, nextClips, cutRanges);
          schedulePersist(updated);
          const fallbackId = nextClips[Math.min(idx, nextClips.length - 1)]?.id ?? null;
          return {
            project: updated,
            selectedClipId: fallbackId,
            selectedClipIds: fallbackId ? [fallbackId] : [],
            selectedClipAnchorId: fallbackId,
            currentTimeMs: Math.min(state.currentTimeMs, newTotal),
          };
        });
      },

      deleteSelectedClips: (options) => {
        if (isTrackLocked(get().project, 'video')) {
          get().addToast('Video track is locked. Unlock it to delete clips.', 'info');
          return;
        }
        const pre = get();
        const preTargets =
          pre.selectedClipIds.length > 0
            ? pre.selectedClipIds
            : pre.selectedClipId
            ? [pre.selectedClipId]
            : [];
        if (pre.project && preTargets.length > 0) {
          const targetSet = new Set(preTargets);
          if (pre.project.clips.filter((c) => !targetSet.has(c.id)).length === 0) {
            get().addToast('Keep at least one clip on the timeline.', 'info');
            return;
          }
        }
        set((state) => {
          if (!state.project) return state;
          const targets =
            state.selectedClipIds.length > 0
              ? state.selectedClipIds
              : state.selectedClipId
              ? [state.selectedClipId]
              : [];
          if (targets.length === 0) return state;
          const targetSet = new Set(targets);
          const nextClips = state.project.clips.filter((c) => !targetSet.has(c.id));
          if (nextClips.length === 0 || nextClips.length === state.project.clips.length) return state;

          const ripple = options?.ripple !== false;
          const cutRanges: { startTimeMs: number; endTimeMs: number }[] = [];
          if (ripple) {
            state.project.clips.forEach((c, ci) => {
              if (targetSet.has(c.id)) {
                const b = getClipTimelineBounds(state.project!.clips, ci);
                cutRanges.push({ startTimeMs: b.startMs, endTimeMs: b.endMs });
              }
            });
          }

          const newTotal = getEditedDurationMs(nextClips);
          const lockZoom = isTrackLocked(state.project, 'zoom');
          const lockLayout = isTrackLocked(state.project, 'layout');
          const lockOverlays = isTrackLocked(state.project, 'overlays');

          const clampSegments = <T extends { startTimeMs: number; endTimeMs: number }>(
            segs: T[] | undefined,
            minDur: number
          ) =>
            segs
              ?.filter((s) => s.startTimeMs < newTotal - 80)
              .map((s) => ({
                ...s,
                endTimeMs: Math.min(newTotal, Math.max(s.startTimeMs + minDur, s.endTimeMs)),
              }));

          const updated: Project = {
            ...state.project,
            clips: nextClips,
            zoomSegments: lockZoom
              ? state.project.zoomSegments
              : ripple
              ? shiftSegmentsForCuts(state.project.zoomSegments, cutRanges, newTotal, 250) ?? []
              : clampSegments(state.project.zoomSegments, 250) ?? [],
            layoutSegments: lockLayout
              ? state.project.layoutSegments
              : ripple
              ? shiftSegmentsForCuts(state.project.layoutSegments, cutRanges, newTotal, 200)
              : clampSegments(state.project.layoutSegments, 200),
            annotations: lockOverlays
              ? state.project.annotations
              : ripple
              ? shiftSegmentsForCuts(state.project.annotations, cutRanges, newTotal, 200)
              : clampSegments(state.project.annotations, 200),
            titleCards: lockOverlays
              ? state.project.titleCards
              : ripple
              ? shiftSegmentsForCuts(state.project.titleCards, cutRanges, newTotal, 200)
              : clampSegments(state.project.titleCards, 200),
            chapters: ripple
              ? shiftChaptersForCuts(state.project.chapters, cutRanges, newTotal)
              : state.project.chapters?.filter((ch) => ch.timeMs <= newTotal),
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          const nextSel = nextClips[0]?.id ?? null;
          return {
            project: updated,
            selectedClipId: nextSel,
            selectedClipIds: nextSel ? [nextSel] : [],
            selectedClipAnchorId: nextSel,
            currentTimeMs: Math.min(state.currentTimeMs, newTotal),
          };
        });
      },

      duplicateSelectedClips: () => {
        if (isTrackLocked(get().project, 'video')) {
          get().addToast('Video track is locked. Unlock it to duplicate clips.', 'info');
          return;
        }
        set((state) => {
          if (!state.project) return state;
          const selSet = new Set(
            state.selectedClipIds.length > 0
              ? state.selectedClipIds
              : state.selectedClipId
              ? [state.selectedClipId]
              : []
          );
          if (selSet.size === 0) return state;
          let lastSelectedIdx = -1;
          const clones: Clip[] = [];
          let addedDurationMs = 0;
          state.project.clips.forEach((c, idx) => {
            if (selSet.has(c.id)) {
              lastSelectedIdx = idx;
              clones.push({ ...c, id: createId('clip') });
              addedDurationMs += getClipDurationMs(c);
            }
          });
          if (clones.length === 0 || lastSelectedIdx < 0) return state;

          const insertPointMs = getClipTimelineBounds(state.project.clips, lastSelectedIdx).endMs;
          const nextClips = [
            ...state.project.clips.slice(0, lastSelectedIdx + 1),
            ...clones,
            ...state.project.clips.slice(lastSelectedIdx + 1),
          ];

          const shiftAfter = <T extends { startTimeMs: number; endTimeMs: number }>(
            arr: T[] | undefined
          ) =>
            arr?.map((seg) =>
              seg.startTimeMs >= insertPointMs
                ? {
                    ...seg,
                    startTimeMs: seg.startTimeMs + addedDurationMs,
                    endTimeMs: seg.endTimeMs + addedDurationMs,
                  }
                : seg
            );

          const updated: Project = {
            ...state.project,
            clips: nextClips,
            zoomSegments: isTrackLocked(state.project, 'zoom')
              ? state.project.zoomSegments
              : shiftAfter(state.project.zoomSegments) ?? [],
            layoutSegments: isTrackLocked(state.project, 'layout')
              ? state.project.layoutSegments
              : shiftAfter(state.project.layoutSegments),
            annotations: isTrackLocked(state.project, 'overlays')
              ? state.project.annotations
              : shiftAfter(state.project.annotations),
            titleCards: isTrackLocked(state.project, 'overlays')
              ? state.project.titleCards
              : shiftAfter(state.project.titleCards),
            chapters: state.project.chapters?.map((ch) =>
              ch.timeMs >= insertPointMs ? { ...ch, timeMs: ch.timeMs + addedDurationMs } : ch
            ),
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          const cloneIds = clones.map((c) => c.id);
          return {
            project: updated,
            selectedClipId: cloneIds[0] ?? null,
            selectedClipIds: cloneIds,
            selectedClipAnchorId: cloneIds[0] ?? null,
          };
        });
      },

      moveSelectedClips: (targetIndex) => {
        if (isTrackLocked(get().project, 'video')) {
          get().addToast('Video track is locked. Unlock it to reorder clips.', 'info');
          return;
        }
        set((state) => {
          if (!state.project) return state;
          const clips = state.project.clips;
          const selSet = new Set(
            state.selectedClipIds.length > 0
              ? state.selectedClipIds
              : state.selectedClipId
              ? [state.selectedClipId]
              : []
          );
          if (selSet.size === 0 || clips.length < 2) return state;
          const moving = clips.filter((c) => selSet.has(c.id));
          const remaining = clips.filter((c) => !selSet.has(c.id));
          const clampedIdx = Math.max(0, Math.min(remaining.length, targetIndex));
          const nextClips = [
            ...remaining.slice(0, clampedIdx),
            ...moving,
            ...remaining.slice(clampedIdx),
          ];
          const unchanged = nextClips.every((c, idx) => c.id === clips[idx].id);
          if (unchanged) return state;
          const updated: Project = {
            ...state.project,
            clips: nextClips,
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        });
      },

      trimClip: (clipId, sourceStartMs, sourceEndMs, options) =>
        set((state) => {
          if (!state.project) return state;
          if (isTrackLocked(state.project, 'video')) return state;
          const idx = state.project.clips.findIndex((c) => c.id === clipId);
          const oldBounds = idx >= 0 ? getClipTimelineBounds(state.project.clips, idx) : null;
          const nextClips = state.project.clips.map((c) => {
            if (c.id !== clipId) return c;
            const safeStart = Math.max(0, Math.min(sourceStartMs, sourceEndMs - 200));
            const maxEnd = c.sourceBlobId ? Math.max(sourceEndMs, safeStart + 200) : state.project!.media.durationMs;
            const safeEnd = Math.min(maxEnd, Math.max(sourceEndMs, safeStart + 200));
            return { ...c, sourceStartMs: safeStart, sourceEndMs: safeEnd };
          });
          const newTotal = getEditedDurationMs(nextClips);
          const ripple = options?.ripple !== false;
          let nextZoom = state.project.zoomSegments;
          let nextLayout = state.project.layoutSegments;
          let nextAnns = state.project.annotations;
          let nextCards = state.project.titleCards;
          let nextChapters = state.project.chapters;

          if (oldBounds && idx >= 0) {
            const newBounds = getClipTimelineBounds(nextClips, idx);
            const delta = newBounds.endMs - oldBounds.endMs;
            if (ripple && Math.abs(delta) > 1) {
              const shiftDownstream = <T extends { startTimeMs: number; endTimeMs: number }>(
                segs: T[],
                minDur: number
              ) =>
                segs
                  .map((seg) => {
                    if (seg.startTimeMs >= oldBounds.endMs - 5) {
                      const s = Math.max(0, Math.round(seg.startTimeMs + delta));
                      const e = Math.min(newTotal, Math.max(s + minDur, Math.round(seg.endTimeMs + delta)));
                      return { ...seg, startTimeMs: s, endTimeMs: e };
                    }
                    return {
                      ...seg,
                      endTimeMs: Math.min(newTotal, Math.max(seg.startTimeMs + minDur, seg.endTimeMs)),
                    };
                  })
                  .filter((seg) => seg.endTimeMs - seg.startTimeMs >= minDur && seg.startTimeMs < newTotal);

              if (!isTrackLocked(state.project, 'zoom')) {
                nextZoom = shiftDownstream(nextZoom, 250);
              }
              if (!isTrackLocked(state.project, 'layout') && nextLayout) {
                nextLayout = shiftDownstream(nextLayout, 200);
              }
              if (!isTrackLocked(state.project, 'overlays')) {
                if (nextAnns) nextAnns = shiftDownstream(nextAnns, 200);
                if (nextCards) nextCards = shiftDownstream(nextCards, 200);
              }
              if (nextChapters) {
                nextChapters = nextChapters.map((ch) =>
                  ch.timeMs >= oldBounds.endMs - 5
                    ? { ...ch, timeMs: Math.max(0, Math.min(newTotal, Math.round(ch.timeMs + delta))) }
                    : { ...ch, timeMs: Math.min(newTotal, ch.timeMs) }
                );
              }
            }
          }
          const updated: Project = {
            ...state.project,
            clips: nextClips,
            zoomSegments: nextZoom,
            layoutSegments: nextLayout,
            annotations: nextAnns,
            titleCards: nextCards,
            chapters: nextChapters,
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return {
            project: updated,
            currentTimeMs: Math.min(state.currentTimeMs, newTotal),
          };
        }),

      setClipSpeed: (clipId, speed) =>
        set((state) => {
          if (!state.project || isTrackLocked(state.project, 'video')) return state;
          const nextClips = state.project.clips.map((c) =>
            c.id === clipId ? { ...c, speed } : c
          );
          const updated: Project = { ...state.project, clips: nextClips, updatedAt: Date.now() };
          schedulePersist(updated);
          return { project: updated };
        }),

      setClipVolume: (clipId, volume) =>
        set((state) => {
          if (!state.project || isTrackLocked(state.project, 'audio')) return state;
          const safeVol = Math.max(0, Math.min(1.5, volume));
          const nextClips = state.project.clips.map((c) =>
            c.id === clipId ? { ...c, volume: safeVol } : c
          );
          const updated: Project = { ...state.project, clips: nextClips, updatedAt: Date.now() };
          schedulePersist(updated);
          return { project: updated };
        }),

      setClipTransition: (clipId, transition, durationMs) =>
        set((state) => {
          if (!state.project || isTrackLocked(state.project, 'video')) return state;
          const safeDur =
            typeof durationMs === 'number'
              ? Math.max(120, Math.min(2000, Math.round(durationMs)))
              : undefined;
          const nextClips = state.project.clips.map((c) =>
            c.id === clipId
              ? {
                  ...c,
                  transition,
                  ...(safeDur !== undefined ? { transitionDurationMs: safeDur } : {}),
                }
              : c
          );
          const updated: Project = { ...state.project, clips: nextClips, updatedAt: Date.now() };
          schedulePersist(updated);
          return { project: updated };
        }),

      updateTrackSetting: (trackId, partial) =>
        set((state) => {
          if (!state.project) return state;
          const prev = state.project.trackSettings ?? {};
          const nextTrack = {
            ...prev[trackId],
            ...partial,
          };
          const updated: Project = {
            ...state.project,
            trackSettings: {
              ...prev,
              [trackId]: nextTrack,
            },
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      setSnappingEnabled: (enabled) =>
        set((state) => {
          if (!state.project) return state;
          const updated: Project = {
            ...state.project,
            snappingEnabled: enabled,
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      setProjectFps: (fps) =>
        set((state) => {
          if (!state.project) return state;
          const updated: Project = {
            ...state.project,
            fps,
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      resetStageTransform: () =>
        set((state) => {
          if (!state.project) return state;
          const updated: Project = {
            ...state.project,
            canvasStyle: {
              ...state.project.canvasStyle,
              stageTransform: { ...DEFAULT_STAGE_TRANSFORM },
            },
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      copyProperties: (kind) => {
        const state = get();
        const proj = state.project;
        if (!proj) return false;
        const selClip =
          proj.clips.find((c) => c.id === state.selectedClipId) ?? proj.clips[0];
        const cs = proj.canvasStyle;
        const ac = proj.audioConfig;
        const payload: CopiedPropertiesPayload = {
          kind,
          label:
            kind === 'transform'
              ? 'Stage Transform'
              : kind === 'appearance'
              ? 'Frame Appearance'
              : kind === 'crop'
              ? 'Source Crop'
              : kind === 'audio'
              ? 'Audio Settings'
              : kind === 'clip'
              ? 'Clip Settings'
              : 'Stage Style & Audio',
        };
        if (kind === 'transform' || kind === 'all-style') {
          payload.stageTransform = {
            ...DEFAULT_STAGE_TRANSFORM,
            ...cs.stageTransform,
          };
        }
        if (kind === 'appearance' || kind === 'all-style') {
          payload.appearance = {
            paddingPercent: cs.paddingPercent,
            borderRadius: cs.borderRadius,
            shadowIntensity: cs.shadowIntensity,
            insetBorder: cs.insetBorder,
            tiltIntensity: cs.tiltIntensity,
            motionBlurEnabled: cs.motionBlurEnabled,
          };
        }
        if (kind === 'crop' || kind === 'all-style') {
          payload.sourceCrop = cs.sourceCrop ? { ...cs.sourceCrop } : { top: 0, right: 0, bottom: 0, left: 0 };
        }
        if (kind === 'audio' || kind === 'all-style') {
          payload.audio = {
            volume: ac.volume,
            fadeInMs: ac.fadeInMs,
            fadeOutMs: ac.fadeOutMs,
            noiseReduction: ac.noiseReduction,
            voiceEnhance: ac.voiceEnhance,
            autoLevel: ac.autoLevel,
          };
        }
        if ((kind === 'clip' || kind === 'all-style') && selClip) {
          payload.clip = {
            speed: selClip.speed,
            volume: selClip.volume ?? 1,
            transition: selClip.transition ?? 'cut',
            transitionDurationMs: selClip.transitionDurationMs ?? 350,
          };
        }
        set({ copiedProperties: payload });
        state.addToast(`Copied ${payload.label}.`, 'info');
        return true;
      },

      pasteProperties: (fields) => {
        const state = get();
        const proj = state.project;
        const cp = state.copiedProperties;
        if (!proj || !cp) return false;
        const allowField = (f: SelectivePasteField) => !fields || fields.includes(f);
        let nextCanvas = { ...proj.canvasStyle };
        let nextAudio = { ...proj.audioConfig };
        let nextClips = proj.clips;

        if (allowField('transform') && cp.stageTransform) {
          nextCanvas = { ...nextCanvas, stageTransform: { ...cp.stageTransform } };
        }
        if (allowField('appearance') && cp.appearance) {
          nextCanvas = { ...nextCanvas, ...cp.appearance };
        }
        if (allowField('crop') && cp.sourceCrop) {
          nextCanvas = { ...nextCanvas, sourceCrop: { ...cp.sourceCrop } };
        }
        if (allowField('audio') && cp.audio && !isTrackLocked(proj, 'audio')) {
          nextAudio = { ...nextAudio, ...cp.audio };
        }
        if (allowField('clip') && cp.clip && !isTrackLocked(proj, 'video')) {
          const targetSet = new Set(
            state.selectedClipIds.length > 0
              ? state.selectedClipIds
              : state.selectedClipId
              ? [state.selectedClipId]
              : []
          );
          if (targetSet.size > 0) {
            nextClips = proj.clips.map((c) => {
              if (!targetSet.has(c.id)) return c;
              const isFirst = proj.clips[0]?.id === c.id;
              return {
                ...c,
                ...(c.isFreeze ? {} : { speed: cp.clip!.speed }),
                volume: cp.clip!.volume,
                ...(isFirst && cp.clip!.transition !== 'fade-from-black'
                  ? {}
                  : {
                      transition: cp.clip!.transition,
                      transitionDurationMs: cp.clip!.transitionDurationMs,
                    }),
              };
            });
          }
        }

        const updated: Project = {
          ...proj,
          canvasStyle: nextCanvas,
          audioConfig: nextAudio,
          clips: nextClips,
          updatedAt: Date.now(),
        };
        schedulePersist(updated);
        set({ project: updated });
        state.addToast(`Pasted ${cp.label}.`, 'success');
        return true;
      },

      appendClip: (clip) => {
        if (isTrackLocked(get().project, 'video')) {
          get().addToast('Video track is locked. Unlock it to append clips.', 'info');
          return;
        }
        set((state) => {
          if (!state.project) return state;
          const newClip: Clip = { ...clip, id: createId('clip') };
          const updated: Project = {
            ...state.project,
            clips: [...state.project.clips, newClip],
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return {
            project: updated,
            selectedClipId: newClip.id,
            selectedClipIds: [newClip.id],
            selectedClipAnchorId: newClip.id,
          };
        });
      },

      removeSilenceRegions: (silences) => {
        if (isTrackLocked(get().project, 'video')) {
          get().addToast('Video track is locked. Unlock it to remove silences.', 'info');
          return;
        }
        set((state) => {
          if (!state.project || silences.length === 0) return state;
          const nextClips = cutRangesFromClips(state.project.clips, silences);
          const newTotal = getEditedDurationMs(nextClips);
          const updated = applyCutShiftsToProject(state.project, nextClips, silences);
          schedulePersist(updated);
          const firstId = nextClips[0]?.id ?? null;
          return {
            project: updated,
            detectedSilences: [],
            currentTimeMs: Math.min(state.currentTimeMs, newTotal),
            selectedClipId: firstId,
            selectedClipIds: firstId ? [firstId] : [],
            selectedClipAnchorId: firstId,
          };
        });
      },

      removeTimelineRanges: (ranges) => {
        if (isTrackLocked(get().project, 'video')) {
          get().addToast('Video track is locked. Unlock it to cut timeline ranges.', 'info');
          return;
        }
        set((state) => {
          if (!state.project || ranges.length === 0) return state;
          const nextClips = cutRangesFromClips(state.project.clips, ranges);
          const newTotal = getEditedDurationMs(nextClips);
          const updated = applyCutShiftsToProject(state.project, nextClips, ranges);
          schedulePersist(updated);
          const firstId = nextClips[0]?.id ?? null;
          return {
            project: updated,
            currentTimeMs: Math.min(state.currentTimeMs, newTotal),
            selectedClipId: firstId,
            selectedClipIds: firstId ? [firstId] : [],
            selectedClipAnchorId: firstId,
          };
        });
      },

      resetActiveComposition: () =>
        set((state) => {
          if (!state.project) return state;
          const activeAspect = state.project.canvasStyle.aspectRatio;
          const updated: Project = {
            ...state.project,
            canvasStyle: {
              ...state.project.canvasStyle,
              compositionLayout: 'floating',
              compositionByAspect: {
                ...(state.project.canvasStyle.compositionByAspect ?? {}),
                [activeAspect]: 'floating',
              },
            },
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      createProjectSnapshot: (name) => {
        const cur = get().project;
        if (!cur) return null;
        const id = createId('snap');
        const snap: ProjectSnapshot = {
          id,
          name: name?.trim() || `Snapshot ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
          createdAt: Date.now(),
          clips: JSON.parse(JSON.stringify(cur.clips)) as Clip[],
          zoomSegments: JSON.parse(JSON.stringify(cur.zoomSegments)),
          canvasStyle: JSON.parse(JSON.stringify(cur.canvasStyle)),
          webcamConfig: JSON.parse(JSON.stringify(cur.webcamConfig)),
          audioConfig: JSON.parse(JSON.stringify(cur.audioConfig)),
          appliedLook: cur.appliedLook ? JSON.parse(JSON.stringify(cur.appliedLook)) : null,
          cursorConfig: cur.cursorConfig ? JSON.parse(JSON.stringify(cur.cursorConfig)) : undefined,
          keystrokeHudConfig: cur.keystrokeHudConfig ? JSON.parse(JSON.stringify(cur.keystrokeHudConfig)) : undefined,
          captionConfig: cur.captionConfig ? JSON.parse(JSON.stringify(cur.captionConfig)) : undefined,
          layoutSegments: cur.layoutSegments ? JSON.parse(JSON.stringify(cur.layoutSegments)) : undefined,
          annotations: cur.annotations ? JSON.parse(JSON.stringify(cur.annotations)) : undefined,
          titleCards: cur.titleCards ? JSON.parse(JSON.stringify(cur.titleCards)) : undefined,
          chapters: cur.chapters ? JSON.parse(JSON.stringify(cur.chapters)) : undefined,
          lowerThird: cur.lowerThird ? JSON.parse(JSON.stringify(cur.lowerThird)) : undefined,
          retentionBar: cur.retentionBar ? JSON.parse(JSON.stringify(cur.retentionBar)) : undefined,
        };
        set((state) => {
          if (!state.project) return state;
          const nextSnaps = [snap, ...(state.project.snapshots ?? [])].slice(0, MAX_PROJECT_SNAPSHOTS);
          const updated: Project = {
            ...state.project,
            snapshots: nextSnaps,
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        });
        return id;
      },

      restoreProjectSnapshot: (snapshotId) =>
        set((state) => {
          if (!state.project) return state;
          const snap = (state.project.snapshots ?? []).find((s) => s.id === snapshotId);
          if (!snap) return state;
          const updated: Project = ensureProjectDefaults({
            ...state.project,
            clips: JSON.parse(JSON.stringify(snap.clips)),
            zoomSegments: JSON.parse(JSON.stringify(snap.zoomSegments)),
            canvasStyle: JSON.parse(JSON.stringify(snap.canvasStyle)),
            webcamConfig: JSON.parse(JSON.stringify(snap.webcamConfig)),
            audioConfig: JSON.parse(JSON.stringify(snap.audioConfig)),
            appliedLook: snap.appliedLook ? JSON.parse(JSON.stringify(snap.appliedLook)) : null,
            cursorConfig: snap.cursorConfig ? JSON.parse(JSON.stringify(snap.cursorConfig)) : state.project.cursorConfig,
            keystrokeHudConfig: snap.keystrokeHudConfig ? JSON.parse(JSON.stringify(snap.keystrokeHudConfig)) : state.project.keystrokeHudConfig,
            captionConfig: snap.captionConfig ? JSON.parse(JSON.stringify(snap.captionConfig)) : state.project.captionConfig,
            layoutSegments: snap.layoutSegments ? JSON.parse(JSON.stringify(snap.layoutSegments)) : state.project.layoutSegments,
            annotations: snap.annotations ? JSON.parse(JSON.stringify(snap.annotations)) : state.project.annotations,
            titleCards: snap.titleCards ? JSON.parse(JSON.stringify(snap.titleCards)) : state.project.titleCards,
            chapters: snap.chapters ? JSON.parse(JSON.stringify(snap.chapters)) : state.project.chapters,
            lowerThird: snap.lowerThird ? JSON.parse(JSON.stringify(snap.lowerThird)) : state.project.lowerThird,
            retentionBar: snap.retentionBar ? JSON.parse(JSON.stringify(snap.retentionBar)) : state.project.retentionBar,
            updatedAt: Date.now(),
          });
          const newTotal = getEditedDurationMs(updated.clips);
          schedulePersist(updated);
          return {
            project: updated,
            currentTimeMs: Math.min(state.currentTimeMs, newTotal),
            selectedClipId: updated.clips[0]?.id ?? null,
          };
        }),

      deleteProjectSnapshot: (snapshotId) =>
        set((state) => {
          if (!state.project) return state;
          const updated: Project = {
            ...state.project,
            snapshots: (state.project.snapshots ?? []).filter((s) => s.id !== snapshotId),
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      addZoomSegment: (segment) => {
        if (isTrackLocked(get().project, 'zoom')) {
          get().addToast('Zoom track is locked. Unlock it to add zoom regions.', 'info');
          return '';
        }
        const id = createId('zoom');
        set((state) => {
          if (!state.project) return state;
          const total = getEditedDurationMs(state.project.clips);
          const startTimeMs = Math.max(0, Math.min(segment.startTimeMs, Math.max(0, total - 400)));
          const endTimeMs = Math.min(total, Math.max(startTimeMs + 400, segment.endTimeMs));
          const newZoom: ZoomSegment = { ...segment, id, startTimeMs, endTimeMs };
          const updated: Project = {
            ...state.project,
            zoomSegments: [...state.project.zoomSegments, newZoom].sort(
              (a, b) => a.startTimeMs - b.startTimeMs
            ),
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return {
            project: updated,
            selectedZoomId: id,
            activeInspectorTab: 'zoom',
          };
        });
        return id;
      },

      updateZoomSegment: (id, partial) =>
        set((state) => {
          if (!state.project || isTrackLocked(state.project, 'zoom')) return state;
          const total = getEditedDurationMs(state.project.clips);
          const nextZooms = state.project.zoomSegments
            .map((z) => {
              if (z.id !== id) return z;
              const merged = { ...z, ...partial };
              const startTimeMs = Math.max(0, Math.min(merged.startTimeMs, total - 250));
              const endTimeMs = Math.min(total, Math.max(startTimeMs + 250, merged.endTimeMs));
              return {
                ...merged,
                startTimeMs,
                endTimeMs,
                scale: Math.max(1.15, Math.min(3.0, merged.scale)),
                targetX: Math.max(0, Math.min(1, merged.targetX)),
                targetY: Math.max(0, Math.min(1, merged.targetY)),
              };
            })
            .sort((a, b) => a.startTimeMs - b.startTimeMs);

          const updated: Project = {
            ...state.project,
            zoomSegments: nextZooms,
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      deleteZoomSegment: (id) =>
        set((state) => {
          if (!state.project || isTrackLocked(state.project, 'zoom')) return state;
          const updated: Project = {
            ...state.project,
            zoomSegments: state.project.zoomSegments.filter((z) => z.id !== id),
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return {
            project: updated,
            selectedZoomId: state.selectedZoomId === id ? null : state.selectedZoomId,
          };
        }),

      setZoomSegments: (zoomSegments) =>
        set((state) => {
          if (!state.project) return state;
          const updated: Project = {
            ...state.project,
            zoomSegments: [...zoomSegments].sort((a, b) => a.startTimeMs - b.startTimeMs),
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      setTelemetry: (telemetry) =>
        set((state) => {
          if (!state.project) return state;
          const updated: Project = {
            ...state.project,
            telemetry,
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      setTranscript: (transcript) =>
        set((state) => {
          if (!state.project) return state;
          const updated: Project = {
            ...state.project,
            transcript,
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      updateTranscriptWord: (id, partial) =>
        set((state) => {
          if (!state.project) return state;
          const next = (state.project.transcript ?? []).map((w) =>
            w.id === id ? { ...w, ...partial } : w
          );
          const updated: Project = {
            ...state.project,
            transcript: next,
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      deleteTranscriptWordsAndCut: (wordIds) =>
        set((state) => {
          if (!state.project || wordIds.length === 0) return state;
          const idSet = new Set(wordIds);
          const words = state.project.transcript ?? [];
          const ranges = words
            .filter((w) => idSet.has(w.id) && !w.deleted)
            .map((w) => ({ startTimeMs: w.startMs, endTimeMs: w.endMs }));

          const nextTranscript = words.map((w) =>
            idSet.has(w.id) ? { ...w, deleted: true } : w
          );
          const nextClips = cutRangesFromClips(state.project.clips, ranges);
          const newTotal = getEditedDurationMs(nextClips);
          const updated = applyCutShiftsToProject(state.project, nextClips, ranges, {
            transcript: nextTranscript,
          });
          schedulePersist(updated);
          return {
            project: updated,
            currentTimeMs: Math.min(state.currentTimeMs, newTotal),
          };
        }),

      addLayoutSegment: (segment) => {
        if (isTrackLocked(get().project, 'layout')) {
          get().addToast('Layout track is locked. Unlock it to edit layouts.', 'info');
          return '';
        }
        const id = createId('layout');
        set((state) => {
          if (!state.project) return state;
          const total = getEditedDurationMs(state.project.clips);
          const startTimeMs = Math.max(0, Math.min(segment.startTimeMs, Math.max(0, total - 300)));
          const endTimeMs = Math.min(total, Math.max(startTimeMs + 300, segment.endTimeMs));
          const seg: LayoutSegment = { ...segment, id, startTimeMs, endTimeMs };
          const updated: Project = {
            ...state.project,
            layoutSegments: [...(state.project.layoutSegments ?? []), seg].sort(
              (a, b) => a.startTimeMs - b.startTimeMs
            ),
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated, selectedLayoutId: id };
        });
        return id;
      },

      updateLayoutSegment: (id, partial) =>
        set((state) => {
          if (!state.project || isTrackLocked(state.project, 'layout')) return state;
          const total = getEditedDurationMs(state.project.clips);
          const next = (state.project.layoutSegments ?? [])
            .map((l) => {
              if (l.id !== id) return l;
              const merged = { ...l, ...partial };
              const startTimeMs = Math.max(0, Math.min(merged.startTimeMs, total - 200));
              const endTimeMs = Math.min(total, Math.max(startTimeMs + 200, merged.endTimeMs));
              return { ...merged, startTimeMs, endTimeMs };
            })
            .sort((a, b) => a.startTimeMs - b.startTimeMs);
          const updated: Project = {
            ...state.project,
            layoutSegments: next,
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      deleteLayoutSegment: (id) =>
        set((state) => {
          if (!state.project || isTrackLocked(state.project, 'layout')) return state;
          const updated: Project = {
            ...state.project,
            layoutSegments: (state.project.layoutSegments ?? []).filter((l) => l.id !== id),
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return {
            project: updated,
            selectedLayoutId: state.selectedLayoutId === id ? null : state.selectedLayoutId,
          };
        }),

      addAnnotation: (ann) => {
        if (isTrackLocked(get().project, 'overlays')) {
          get().addToast('Overlays track is locked. Unlock it to edit overlays.', 'info');
          return '';
        }
        const id = createId('ann');
        set((state) => {
          if (!state.project) return state;
          const total = getEditedDurationMs(state.project.clips);
          const startTimeMs = Math.max(0, Math.min(ann.startTimeMs, Math.max(0, total - 300)));
          const endTimeMs = Math.min(total, Math.max(startTimeMs + 300, ann.endTimeMs));
          const created: AnnotationSegment = { ...ann, id, startTimeMs, endTimeMs };
          const updated: Project = {
            ...state.project,
            annotations: [...(state.project.annotations ?? []), created].sort(
              (a, b) => a.startTimeMs - b.startTimeMs
            ),
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return {
            project: updated,
            selectedAnnotationId: id,
            activeInspectorTab: 'overlays',
          };
        });
        return id;
      },

      duplicateAnnotation: (id) => {
        const cur = get().project;
        const src = cur?.annotations?.find((a) => a.id === id);
        if (!cur || !src) return null;
        const total = getEditedDurationMs(cur.clips);
        const offsetX = src.x + 0.04 <= 0.85 ? src.x + 0.04 : Math.max(0.02, src.x - 0.04);
        const offsetY = src.y + 0.04 <= 0.85 ? src.y + 0.04 : Math.max(0.02, src.y - 0.04);
        const dur = Math.max(300, src.endTimeMs - src.startTimeMs);
        const nextStart = Math.min(src.startTimeMs, Math.max(0, total - 300));
        return get().addAnnotation({
          ...src,
          x: offsetX,
          y: offsetY,
          startTimeMs: nextStart,
          endTimeMs: Math.min(total, nextStart + dur),
        });
      },

      updateAnnotation: (id, partial) =>
        set((state) => {
          if (!state.project || isTrackLocked(state.project, 'overlays')) return state;
          const total = getEditedDurationMs(state.project.clips);
          const next = (state.project.annotations ?? []).map((a) => {
            if (a.id !== id) return a;
            const merged = { ...a, ...partial };
            const startTimeMs = Math.max(0, Math.min(merged.startTimeMs, total - 200));
            const endTimeMs = Math.min(total, Math.max(startTimeMs + 200, merged.endTimeMs));
            return { ...merged, startTimeMs, endTimeMs };
          });
          const updated: Project = {
            ...state.project,
            annotations: next,
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      deleteAnnotation: (id) =>
        set((state) => {
          if (!state.project || isTrackLocked(state.project, 'overlays')) return state;
          const updated: Project = {
            ...state.project,
            annotations: (state.project.annotations ?? []).filter((a) => a.id !== id),
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return {
            project: updated,
            selectedAnnotationId:
              state.selectedAnnotationId === id ? null : state.selectedAnnotationId,
          };
        }),

      addTitleCard: (card) => {
        const id = createId('title');
        set((state) => {
          if (!state.project) return state;
          const total = getEditedDurationMs(state.project.clips);
          const startTimeMs = Math.max(0, Math.min(card.startTimeMs, Math.max(0, total - 300)));
          const endTimeMs = Math.min(total, Math.max(startTimeMs + 300, card.endTimeMs));
          const created: TitleCardSegment = { ...card, id, startTimeMs, endTimeMs };
          const updated: Project = {
            ...state.project,
            titleCards: [...(state.project.titleCards ?? []), created].sort(
              (a, b) => a.startTimeMs - b.startTimeMs
            ),
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated, selectedTitleCardId: id };
        });
        return id;
      },

      updateTitleCard: (id, partial) =>
        set((state) => {
          if (!state.project) return state;
          const total = getEditedDurationMs(state.project.clips);
          const next = (state.project.titleCards ?? []).map((c) => {
            if (c.id !== id) return c;
            const merged = { ...c, ...partial };
            return {
              ...merged,
              startTimeMs: Math.max(0, Math.min(merged.startTimeMs, total - 200)),
              endTimeMs: Math.min(total, Math.max(merged.startTimeMs + 200, merged.endTimeMs)),
            };
          });
          const updated: Project = {
            ...state.project,
            titleCards: next,
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      deleteTitleCard: (id) =>
        set((state) => {
          if (!state.project) return state;
          const updated: Project = {
            ...state.project,
            titleCards: (state.project.titleCards ?? []).filter((c) => c.id !== id),
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return {
            project: updated,
            selectedTitleCardId:
              state.selectedTitleCardId === id ? null : state.selectedTitleCardId,
          };
        }),

      addVoiceoverClip: (clip) => {
        const id = createId('vo');
        set((state) => {
          if (!state.project) return state;
          const created: VoiceoverClip = { ...clip, id };
          const updated: Project = {
            ...state.project,
            voiceoverClips: [...(state.project.voiceoverClips ?? []), created],
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        });
        return id;
      },

      deleteVoiceoverClip: (id) =>
        set((state) => {
          if (!state.project) return state;
          const updated: Project = {
            ...state.project,
            voiceoverClips: (state.project.voiceoverClips ?? []).filter((v) => v.id !== id),
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      updateRetentionBar: (partial) =>
        set((state) => {
          if (!state.project) return state;
          const updated: Project = {
            ...state.project,
            retentionBar: {
              ...DEFAULT_RETENTION_BAR,
              ...state.project.retentionBar,
              ...partial,
            },
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      updateLowerThird: (partial) =>
        set((state) => {
          if (!state.project) return state;
          const updated: Project = {
            ...state.project,
            lowerThird: {
              ...DEFAULT_LOWER_THIRD,
              ...state.project.lowerThird,
              ...partial,
            },
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      addChapter: (timeMs, title) => {
        const id = createId('chap');
        set((state) => {
          if (!state.project) return state;
          const existing = state.project.chapters ?? [];
          const total = getEditedDurationMs(state.project.clips);
          const clamped = Math.max(0, Math.min(Math.round(timeMs), total));
          const ch: ChapterMarker = {
            id,
            timeMs: clamped,
            title: title?.trim() || `Section ${existing.length + 1}`,
          };
          const updated: Project = {
            ...state.project,
            chapters: [...existing, ch].sort((a, b) => a.timeMs - b.timeMs),
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        });
        return id;
      },

      updateChapter: (id, partial) =>
        set((state) => {
          if (!state.project) return state;
          const updated: Project = {
            ...state.project,
            chapters: (state.project.chapters ?? [])
              .map((c) => (c.id === id ? { ...c, ...partial } : c))
              .sort((a, b) => a.timeMs - b.timeMs),
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),

      deleteChapter: (id) =>
        set((state) => {
          if (!state.project) return state;
          const updated: Project = {
            ...state.project,
            chapters: (state.project.chapters ?? []).filter((c) => c.id !== id),
            updatedAt: Date.now(),
          };
          schedulePersist(updated);
          return { project: updated };
        }),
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
let lastObservedProjectRef: Project | null = useProjectStore.getState().project;
useProjectStore.subscribe((state) => {
  const cur = state.project;
  if (cur === lastObservedProjectRef) return;
  lastObservedProjectRef = cur;
  if (!cur || cur === suppressAutoPersistProject || cur === lastScheduledProject) {
    suppressAutoPersistProject = null;
    return;
  }
  schedulePersist(cur);
});
