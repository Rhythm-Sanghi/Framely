import { useEffect } from 'react';
import { resolveAspectCameraPlacement } from '../engine/compositor/cameraLayout';
import { useProjectStore } from '../store/useProjectStore';

export function useKeyboardShortcuts() {
  const view = useProjectStore((s) => s.view);

  useEffect(() => {
    if (view !== 'editor') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const state = useProjectStore.getState();

      // Command Palette toggle (works everywhere in editor, including inputs)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        state.setCommandPaletteOpen(!state.isCommandPaletteOpen);
        return;
      }

      // Explicit local save shortcut (Ctrl/Cmd+S) — flush immediately & prevent browser save dialog or clip split
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (state.isDemo) {
          state.addToast('Choose Keep a copy to save this demo to Projects.', 'info');
          return;
        }
        void state.flushPendingSave().then((ok) => {
          if (ok) state.addToast('Saved project locally', 'success');
        });
        return;
      }

      if (state.isCommandPaletteOpen) {
        return;
      }

      const target = e.target as HTMLElement | null;
      const isTextInput =
        target &&
        ((target instanceof HTMLInputElement &&
          !['checkbox', 'radio', 'range', 'color', 'button', 'file'].includes(target.type)) ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isTextInput || (e.key === ' ' && target?.closest('button, [role=menuitem], [role=option]'))) {
        return;
      }
      if (target instanceof HTMLInputElement && target.type === 'range' &&
        (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End' ||
          e.key === 'PageUp' || e.key === 'PageDown')) {
        return;
      }

      // Undo / Redo
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          useProjectStore.temporal.getState().redo();
        } else {
          useProjectStore.temporal.getState().undo();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        useProjectStore.temporal.getState().redo();
        return;
      }

      const nudgeDelta = e.shiftKey ? 0.02 : 0.005;
      const tryNudgeCanvas = (dx: number, dy: number): boolean => {
        if (state.isPlaying || !state.project) return false;
        if (state.selectedAnnotationId) {
          const ann = (state.project.annotations ?? []).find(
            (a) => a.id === state.selectedAnnotationId
          );
          if (ann) {
            state.updateAnnotation(ann.id, {
              x: Math.max(0, Math.min(1 - ann.width, ann.x + dx)),
              y: Math.max(0, Math.min(1 - ann.height, ann.y + dy)),
            });
            return true;
          }
        }
        if (state.selectedZoomId && state.activeInspectorTab === 'zoom') {
          const zoom = state.project.zoomSegments.find((z) => z.id === state.selectedZoomId);
          if (zoom) {
            state.updateZoomSegment(zoom.id, {
              targetX: Math.max(0.05, Math.min(0.95, zoom.targetX + dx)),
              targetY: Math.max(0.05, Math.min(0.95, zoom.targetY + dy)),
            });
            return true;
          }
        }
        if (state.selectedCanvasItem === 'webcam' && state.project.webcamConfig.enabled) {
          const placement = resolveAspectCameraPlacement(state.project);
          const baseX =
            placement.corner === 'custom'
              ? placement.customX
              : placement.corner.includes('left')
              ? 0.14
              : 0.86;
          const baseY =
            placement.corner === 'custom'
              ? placement.customY
              : placement.corner.includes('top')
              ? 0.16
              : 0.84;
          state.updateWebcamConfig({
            corner: 'custom',
            customX: Math.max(0.06, Math.min(0.94, baseX + dx)),
            customY: Math.max(0.06, Math.min(0.94, baseY + dy)),
          });
          return true;
        }
        return false;
      };

      switch (e.key) {
        case ' ':
          e.preventDefault();
          state.togglePlay();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          if (!tryNudgeCanvas(-nudgeDelta, 0)) {
            state.setIsPlaying(false);
            state.setCurrentTimeMs(state.currentTimeMs - 33.33);
          }
          break;
        case 'ArrowRight':
          e.preventDefault();
          if (!tryNudgeCanvas(nudgeDelta, 0)) {
            state.setIsPlaying(false);
            state.setCurrentTimeMs(state.currentTimeMs + 33.33);
          }
          break;
        case 'ArrowUp':
          if (tryNudgeCanvas(0, -nudgeDelta)) {
            e.preventDefault();
          }
          break;
        case 'ArrowDown':
          if (tryNudgeCanvas(0, nudgeDelta)) {
            e.preventDefault();
          }
          break;
        case 'Escape':
          state.setSelectedAnnotationId(null);
          state.setSelectedZoomId(null);
          state.setSelectedLayoutId(null);
          state.setSelectedCanvasItem(null);
          state.setIsCroppingSource(false);
          break;
        case 's':
        case 'S':
          if (e.ctrlKey || e.metaKey || e.altKey) break;
          e.preventDefault();
          state.splitClipAt(state.currentTimeMs);
          break;
        case 'z':
        case 'Z':
          if (e.ctrlKey || e.metaKey || e.altKey) break;
          e.preventDefault();
          state.addZoomSegment({
            startTimeMs: state.currentTimeMs,
            endTimeMs: state.currentTimeMs + 2200,
            scale: 1.8,
            targetX: 0.5,
            targetY: 0.5,
            preset: 'snappy',
          });
          break;
        case 'm':
        case 'M':
          if (e.ctrlKey || e.metaKey || e.altKey) break;
          e.preventDefault();
          state.addChapter(state.currentTimeMs);
          state.addToast('Added chapter marker at playhead', 'success');
          break;
        case 'f':
        case 'F':
          if (e.ctrlKey || e.metaKey || e.altKey) break;
          e.preventDefault();
          state.insertFreezeFrameAt(state.currentTimeMs, 2000);
          state.addToast('Inserted 2s Freeze Frame at playhead', 'success');
          break;
        case 'Backspace':
        case 'Delete':
          if (state.selectedAnnotationId) {
            e.preventDefault();
            state.deleteAnnotation(state.selectedAnnotationId);
          } else if (state.selectedLayoutId) {
            e.preventDefault();
            state.deleteLayoutSegment(state.selectedLayoutId);
          } else if (state.selectedZoomId) {
            e.preventDefault();
            state.deleteZoomSegment(state.selectedZoomId);
          } else if (state.selectedCanvasItem === 'webcam') {
            e.preventDefault();
            state.updateWebcamConfig({ enabled: false });
            state.setSelectedCanvasItem(null);
          } else if (state.selectedCanvasItem === 'lower-third') {
            e.preventDefault();
            state.updateLowerThird({ enabled: false });
            state.setSelectedCanvasItem(null);
          } else if (state.selectedClipId && (state.project?.clips.length ?? 0) > 1) {
            e.preventDefault();
            state.deleteClip(state.selectedClipId);
          }
          break;
        case '?':
          e.preventDefault();
          state.setShortcutsModalOpen(!state.isShortcutsModalOpen);
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [view]);
}
