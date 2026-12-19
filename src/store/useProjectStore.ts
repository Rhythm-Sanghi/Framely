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
  shiftVoiceoversForCuts,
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
  DEFAULT_LOWER_THIRD,
  DEFAULT_RETENTION_BAR,
  DEFAULT_STAGE_TRANSFORM,
  DEFAULT_WEBCAM_CONFIG,
  ensureProjectDefaults,
  MAX_PROJECT_SNAPSHOTS,
  type AnnotationSegment,
  type AspectCameraPlacement,
  type CanvasStyle,
  type ChapterMarker,
  type Clip,
  type LayoutSegment,
  type Project,
  type ProjectSnapshot,
  type TitleCardSegment,
  type TrackId,
  type VoiceoverClip,
  type WebcamConfig,
  type ZoomSegment,
} from '../types/project';
import {
  DEFAULT_CURSOR_CONFIG,
  DEFAULT_KEYSTROKE_HUD_CONFIG,
} from '../types/telemetry';
import {
  clampCustomAspect,
  createId,
  getEditedDurationMs,
  hasPendingProjectSave,
  isTrackLocked,
  schedulePersist,
  useProjectStoreBase,
  type AppView,
  type CopiedPropertiesPayload,
  type CopiedPropertyKind,
  type ProjectActions,
  type ProjectStore,
  type SelectivePasteField,
  type ToastMessage,
} from './useProjectStoreBase';

export {
  clampCustomAspect,
  getEditedDurationMs,
  hasPendingProjectSave,
  isTrackLocked,
  type AppView,
  type CopiedPropertiesPayload,
  type CopiedPropertyKind,
  type ProjectStore,
  type SelectivePasteField,
  type ToastMessage,
};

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
    voiceoverClips: isTrackLocked(project, 'audio')
      ? project.voiceoverClips
      : shiftVoiceoversForCuts(project.voiceoverClips, cutRanges, newTotal),
    chapters: shiftChaptersForCuts(project.chapters, cutRanges, newTotal),
    updatedAt: Date.now(),
  };
}

function getLockedCompanionTracks(project: Project | null): TrackId[] {
  if (!project) return [];
  const tracks: TrackId[] = ['audio', 'zoom', 'layout', 'overlays'];
  return tracks.filter((t) => isTrackLocked(project, t));
}

function notifyLockedCompanionRipple(project: Project | null, addToast: (m: string, t?: ToastMessage['type']) => void) {
  const locked = getLockedCompanionTracks(project);
  if (locked.length > 0) {
    addToast(`Ripple edit kept locked ${locked.join(', ')} track timing stationary.`, 'info');
  }
}

const set = useProjectStoreBase.setState;
const get = useProjectStoreBase.getState;

const studioActions: Partial<ProjectActions> = {
  updateTitle: (title) =>
    set((state) => {
      if (!state.project) return state;
      const updated = { ...state.project, title, updatedAt: Date.now() };
      schedulePersist(updated);
      return { project: updated };
    }),

  updateCanvasStyle: (partial) => {
    const cur = get().project;
    if (!cur) return;
    const videoLocked = isTrackLocked(cur, 'video');
    const sanitizedPartial = { ...partial };
    if (videoLocked && (partial.stageTransform !== undefined || partial.sourceCrop !== undefined)) {
      delete sanitizedPartial.stageTransform;
      delete sanitizedPartial.sourceCrop;
      const hasOtherKeys = Object.keys(sanitizedPartial).length > 0;
      if (!hasOtherKeys) {
        get().addToast('Video track is locked. Unlock it to transform or crop video.', 'info');
        return;
      }
      get().addToast('Kept video stage transform/crop fixed because Video track is locked.', 'info');
    }

    set((state) => {
      if (!state.project) return state;
      const prevCanvas = state.project.canvasStyle;
      const prevAspect = prevCanvas.aspectRatio;
      const nextAspect = sanitizedPartial.aspectRatio ?? prevAspect;
      const aspectChanged = nextAspect !== prevAspect;

      let nextWebcam = state.project.webcamConfig;
      const nextCompByAspect = {
        ...(prevCanvas.compositionByAspect ?? {}),
        ...(sanitizedPartial.compositionByAspect ?? {}),
      };

      if (aspectChanged) {
        const currentPlacement = resolveAspectCameraPlacement(state.project);
        const placements = {
          ...(nextWebcam.aspectPlacements ?? {}),
          [prevAspect]: currentPlacement,
        };
        const prevPlacement = placements[nextAspect];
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
        ? sanitizedPartial.compositionLayout ?? nextCompByAspect[nextAspect] ?? 'floating'
        : sanitizedPartial.compositionLayout ?? prevCanvas.compositionLayout ?? 'floating';

      if (sanitizedPartial.compositionLayout) {
        nextCompByAspect[nextAspect] = sanitizedPartial.compositionLayout;
      }

      const nextCanvas: CanvasStyle = {
        ...prevCanvas,
        ...sanitizedPartial,
        ...(sanitizedPartial.customAspectRatio
          ? { customAspectRatio: clampCustomAspect(sanitizedPartial.customAspectRatio) }
          : {}),
        ...(sanitizedPartial.stageTransform
          ? {
              stageTransform: {
                ...DEFAULT_STAGE_TRANSFORM,
                ...prevCanvas.stageTransform,
                ...sanitizedPartial.stageTransform,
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
    });
  },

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

  updateAudioConfig: (partial) => {
    if (isTrackLocked(get().project, 'audio')) {
      get().addToast('Audio track is locked. Unlock it to adjust audio.', 'info');
      return;
    }
    set((state) => {
      if (!state.project) return state;
      const mergedAudio = { ...state.project.audioConfig, ...partial };
      if ('voiceEnhanceIntensity' in partial && !('voiceEnhance' in partial)) {
        mergedAudio.voiceEnhance = partial.voiceEnhanceIntensity !== 'off';
      } else if ('voiceEnhance' in partial && !('voiceEnhanceIntensity' in partial)) {
        mergedAudio.voiceEnhanceIntensity = partial.voiceEnhance ? 'standard' : 'off';
      }
      const updated: Project = {
        ...state.project,
        audioConfig: mergedAudio,
        updatedAt: Date.now(),
      };
      schedulePersist(updated);
      return { project: updated };
    });
  },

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
          ...DEFAULT_CAPTION_CONFIG,
          ...state.project.captionConfig,
          ...partial,
        },
        updatedAt: Date.now(),
      };
      schedulePersist(updated);
      return { project: updated };
    }),

  updateMusicTrack: (partial) => {
    if (isTrackLocked(get().project, 'audio')) {
      get().addToast('Audio track is locked. Unlock it to adjust music.', 'info');
      return;
    }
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
    });
  },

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
              volume: clip.volume,
              transition: clip.transition,
              transitionDurationMs: clip.transitionDurationMs,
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
    const prevProject = get().project;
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
                  volume: clip.volume,
                  transition: clip.transition,
                  transitionDurationMs: clip.transitionDurationMs,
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
        zoomSegments: isTrackLocked(state.project, 'zoom')
          ? state.project.zoomSegments
          : shiftRange(state.project.zoomSegments),
        layoutSegments: isTrackLocked(state.project, 'layout') || !state.project.layoutSegments
          ? state.project.layoutSegments
          : shiftRange(state.project.layoutSegments),
        annotations: isTrackLocked(state.project, 'overlays') || !state.project.annotations
          ? state.project.annotations
          : shiftRange(state.project.annotations),
        titleCards: isTrackLocked(state.project, 'overlays') || !state.project.titleCards
          ? state.project.titleCards
          : shiftRange(state.project.titleCards),
        voiceoverClips: isTrackLocked(state.project, 'audio') || !state.project.voiceoverClips
          ? state.project.voiceoverClips
          : state.project.voiceoverClips.map((v) =>
              v.startTimeMs >= timelineMs ? { ...v, startTimeMs: v.startTimeMs + safeDur } : v
            ),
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
        selectedClipIds: freezeClipId ? [freezeClipId] : state.selectedClipIds,
      };
    });
    notifyLockedCompanionRipple(prevProject, get().addToast);
  },

  deleteClip: (clipId) => {
    if (isTrackLocked(get().project, 'video')) {
      get().addToast('Video track is locked. Unlock it to delete clips.', 'info');
      return;
    }
    const prevProject = get().project;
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
    notifyLockedCompanionRipple(prevProject, get().addToast);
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
    const ripple = options?.ripple !== false;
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
      const lockAudio = isTrackLocked(state.project, 'audio');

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
        voiceoverClips: lockAudio
          ? state.project.voiceoverClips
          : ripple
          ? shiftVoiceoversForCuts(state.project.voiceoverClips, cutRanges, newTotal)
          : state.project.voiceoverClips?.filter((v) => v.startTimeMs < newTotal),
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
    if (ripple) notifyLockedCompanionRipple(pre.project, get().addToast);
  },

  duplicateSelectedClips: () => {
    if (isTrackLocked(get().project, 'video')) {
      get().addToast('Video track is locked. Unlock it to duplicate clips.', 'info');
      return;
    }
    const prevProject = get().project;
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
        voiceoverClips: isTrackLocked(state.project, 'audio')
          ? state.project.voiceoverClips
          : state.project.voiceoverClips?.map((v) =>
              v.startTimeMs >= insertPointMs ? { ...v, startTimeMs: v.startTimeMs + addedDurationMs } : v
            ),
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
    notifyLockedCompanionRipple(prevProject, get().addToast);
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
      if (!state.project || isTrackLocked(state.project, 'video')) return state;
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
      let nextVoiceovers = state.project.voiceoverClips;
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
          if (!isTrackLocked(state.project, 'audio') && nextVoiceovers) {
            if (delta < 0) {
              nextVoiceovers = shiftVoiceoversForCuts(
                nextVoiceovers,
                [{ startTimeMs: newBounds.endMs, endTimeMs: oldBounds.endMs }],
                newTotal
              );
            } else {
            if (delta > 0) {
              nextVoiceovers = nextVoiceovers.map((v) =>
                v.startTimeMs >= oldBounds.endMs - 5
                  ? { ...v, startTimeMs: Math.max(0, Math.min(Math.max(0, newTotal - 50), Math.round(v.startTimeMs + delta))) }
                  : v
              );
            }
            }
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
        voiceoverClips: nextVoiceovers,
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

  resetStageTransform: () => {
    if (isTrackLocked(get().project, 'video')) {
      get().addToast('Video track is locked. Unlock it to reset stage transform.', 'info');
      return;
    }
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
    });
  },

  copyProperties: (kind) => {
    const state = get();
    const proj = state.project;
    if (!proj) return false;
    const selClip = proj.clips.find((c) => c.id === state.selectedClipId) ?? proj.clips[0];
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
    const videoLocked = isTrackLocked(proj, 'video');
    const audioLocked = isTrackLocked(proj, 'audio');
    let nextCanvas = { ...proj.canvasStyle };
    let nextAudio = { ...proj.audioConfig };
    let nextClips = proj.clips;
    let appliedCount = 0;
    let skippedLockedCount = 0;

    if (allowField('transform') && cp.stageTransform) {
      if (videoLocked) {
        skippedLockedCount++;
      } else {
        nextCanvas = { ...nextCanvas, stageTransform: { ...cp.stageTransform } };
        appliedCount++;
      }
    }
    if (allowField('appearance') && cp.appearance) {
      nextCanvas = { ...nextCanvas, ...cp.appearance };
      appliedCount++;
    }
    if (allowField('crop') && cp.sourceCrop) {
      if (videoLocked) {
        skippedLockedCount++;
      } else {
        nextCanvas = { ...nextCanvas, sourceCrop: { ...cp.sourceCrop } };
        appliedCount++;
      }
    }
    if (allowField('audio') && cp.audio) {
      if (audioLocked) {
        skippedLockedCount++;
      } else {
        nextAudio = { ...nextAudio, ...cp.audio };
        appliedCount++;
      }
    }
    if (allowField('clip') && cp.clip) {
      if (videoLocked) {
        skippedLockedCount++;
      } else {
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
              ...(audioLocked ? {} : { volume: cp.clip!.volume }),
              ...(isFirst && cp.clip!.transition !== 'fade-from-black'
                ? {}
                : {
                    transition: cp.clip!.transition,
                    transitionDurationMs: cp.clip!.transitionDurationMs,
                  }),
            };
          });
          appliedCount++;
        }
      }
    }

    if (appliedCount === 0) {
      if (skippedLockedCount > 0) {
        state.addToast('Target track is locked. Unlock it to paste properties.', 'info');
      }
      return false;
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
    state.addToast(
      skippedLockedCount > 0
        ? `Pasted unlocked properties (${skippedLockedCount} skipped by track lock).`
        : `Pasted ${cp.label}.`,
      skippedLockedCount > 0 ? 'info' : 'success'
    );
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
    const prevProject = get().project;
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
    notifyLockedCompanionRipple(prevProject, get().addToast);
  },

  removeTimelineRanges: (ranges) => {
    if (isTrackLocked(get().project, 'video')) {
      get().addToast('Video track is locked. Unlock it to cut timeline ranges.', 'info');
      return;
    }
    const prevProject = get().project;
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
    notifyLockedCompanionRipple(prevProject, get().addToast);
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
      name:
        name?.trim() ||
        `Snapshot ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
      createdAt: Date.now(),
      clips: JSON.parse(JSON.stringify(cur.clips)) as Clip[],
      zoomSegments: JSON.parse(JSON.stringify(cur.zoomSegments)),
      canvasStyle: JSON.parse(JSON.stringify(cur.canvasStyle)),
      webcamConfig: JSON.parse(JSON.stringify(cur.webcamConfig)),
      audioConfig: JSON.parse(JSON.stringify(cur.audioConfig)),
      appliedLook: cur.appliedLook ? JSON.parse(JSON.stringify(cur.appliedLook)) : null,
      cursorConfig: cur.cursorConfig ? JSON.parse(JSON.stringify(cur.cursorConfig)) : undefined,
      keystrokeHudConfig: cur.keystrokeHudConfig
        ? JSON.parse(JSON.stringify(cur.keystrokeHudConfig))
        : undefined,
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
        cursorConfig: snap.cursorConfig
          ? JSON.parse(JSON.stringify(snap.cursorConfig))
          : state.project.cursorConfig,
        keystrokeHudConfig: snap.keystrokeHudConfig
          ? JSON.parse(JSON.stringify(snap.keystrokeHudConfig))
          : state.project.keystrokeHudConfig,
        captionConfig: snap.captionConfig
          ? JSON.parse(JSON.stringify(snap.captionConfig))
          : state.project.captionConfig,
        layoutSegments: snap.layoutSegments
          ? JSON.parse(JSON.stringify(snap.layoutSegments))
          : state.project.layoutSegments,
        annotations: snap.annotations
          ? JSON.parse(JSON.stringify(snap.annotations))
          : state.project.annotations,
        titleCards: snap.titleCards ? JSON.parse(JSON.stringify(snap.titleCards)) : state.project.titleCards,
        chapters: snap.chapters ? JSON.parse(JSON.stringify(snap.chapters)) : state.project.chapters,
        lowerThird: snap.lowerThird
          ? JSON.parse(JSON.stringify(snap.lowerThird))
          : state.project.lowerThird,
        retentionBar: snap.retentionBar
          ? JSON.parse(JSON.stringify(snap.retentionBar))
          : state.project.retentionBar,
        updatedAt: Date.now(),
      });
      const newTotal = getEditedDurationMs(updated.clips);
      schedulePersist(updated);
      return {
        project: updated,
        currentTimeMs: Math.min(state.currentTimeMs, newTotal),
        selectedClipId: updated.clips[0]?.id ?? null,
        selectedClipIds: updated.clips[0]?.id ? [updated.clips[0].id] : [],
        selectedClipAnchorId: updated.clips[0]?.id ?? null,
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

  setZoomSegments: (zoomSegments) => {
    if (isTrackLocked(get().project, 'zoom')) {
      get().addToast('Zoom track is locked. Unlock it to update zoom regions.', 'info');
      return;
    }
    set((state) => {
      if (!state.project) return state;
      const updated: Project = {
        ...state.project,
        zoomSegments: [...zoomSegments].sort((a, b) => a.startTimeMs - b.startTimeMs),
        updatedAt: Date.now(),
      };
      schedulePersist(updated);
      return { project: updated };
    });
  },

  applyZoomSuggestions: (suggestions, replaceExisting = false) => {
    if (isTrackLocked(get().project, 'zoom')) {
      get().addToast('Zoom track is locked. Unlock it to apply smart zoom suggestions.', 'info');
      return;
    }
    set((state) => {
      if (!state.project || suggestions.length === 0) return state;
      const total = getEditedDurationMs(state.project.clips);
      const nextNew: ZoomSegment[] = suggestions.map((s) => {
        const startTimeMs = Math.max(0, Math.min(s.startTimeMs, Math.max(0, total - 300)));
        const endTimeMs = Math.min(total, Math.max(startTimeMs + 300, s.endTimeMs));
        return {
          ...s,
          id: createId('zoom'),
          startTimeMs,
          endTimeMs,
          scale: Math.max(1.15, Math.min(3.0, s.scale)),
          targetX: Math.max(0, Math.min(1, s.targetX)),
          targetY: Math.max(0, Math.min(1, s.targetY)),
        };
      });
      const combined = replaceExisting
        ? nextNew
        : [...state.project.zoomSegments, ...nextNew];
      const updated: Project = {
        ...state.project,
        zoomSegments: combined.sort((a, b) => a.startTimeMs - b.startTimeMs),
        updatedAt: Date.now(),
      };
      schedulePersist(updated);
      return { project: updated };
    });
  },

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

  deleteTranscriptWordsAndCut: (wordIds) => {
    if (isTrackLocked(get().project, 'video')) {
      get().addToast('Video track is locked. Unlock it to cut transcript words.', 'info');
      return;
    }
    const prevProject = get().project;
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
    });
    notifyLockedCompanionRipple(prevProject, get().addToast);
  },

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
    if (isTrackLocked(cur, 'overlays')) {
      get().addToast('Overlays track is locked. Unlock it to duplicate overlays.', 'info');
      return null;
    }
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
    if (isTrackLocked(get().project, 'overlays')) {
      get().addToast('Overlays track is locked. Unlock it to add title cards.', 'info');
      return '';
    }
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
      if (!state.project || isTrackLocked(state.project, 'overlays')) return state;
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
      if (!state.project || isTrackLocked(state.project, 'overlays')) return state;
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
    if (isTrackLocked(get().project, 'audio')) {
      get().addToast('Audio track is locked. Unlock it to add voiceovers.', 'info');
      return '';
    }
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

  deleteVoiceoverClip: (id) => {
    if (isTrackLocked(get().project, 'audio')) {
      get().addToast('Audio track is locked. Unlock it to delete voiceovers.', 'info');
      return;
    }
    set((state) => {
      if (!state.project) return state;
      const updated: Project = {
        ...state.project,
        voiceoverClips: (state.project.voiceoverClips ?? []).filter((v) => v.id !== id),
        updatedAt: Date.now(),
      };
      schedulePersist(updated);
      return { project: updated };
    });
  },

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

  applyChapterSuggestions: (candidates, replaceExisting = false) =>
    set((state) => {
      if (!state.project || candidates.length === 0) return state;
      const total = getEditedDurationMs(state.project.clips);
      const base = replaceExisting ? [] : [...(state.project.chapters ?? [])];
      for (const c of candidates) {
        const clamped = Math.max(0, Math.min(Math.round(c.timeMs), total));
        if (base.some((ex) => Math.abs(ex.timeMs - clamped) < 1500)) continue;
        base.push({
          id: createId('chap'),
          timeMs: clamped,
          title: c.title.trim() || `Section ${base.length + 1}`,
        });
      }
      const updated: Project = {
        ...state.project,
        chapters: base.sort((a, b) => a.timeMs - b.timeMs),
        updatedAt: Date.now(),
      };
      schedulePersist(updated);
      return { project: updated };
    }),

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
};

// Register Studio actions synchronously into the singleton Zustand store before Studio renders.
const temporalApi = useProjectStoreBase.temporal.getState();
const wasTracking = temporalApi.isTracking;
if (wasTracking) temporalApi.pause();
set(studioActions);
if (wasTracking) temporalApi.resume();

export const useProjectStore = useProjectStoreBase;
