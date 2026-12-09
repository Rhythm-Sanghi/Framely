import { useEffect, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  Undo2,
  Redo2,
  Download,
  Keyboard,
  Wand2,
  Loader2,
  Archive,
  PanelRightClose,
  PanelRightOpen,
  Check,
  Search,
} from 'lucide-react';
import { useStore } from 'zustand';
import { computeMagicPolish } from '../../engine/automation/magicPolish';
import { clearFilmstripCache } from '../../engine/analysis/thumbnailStrip';
import { disposeClickAudioContext } from '../../engine/audio/clickSoundSynthesizer';
import { exportFramelyArchive } from '../../engine/storage/projectArchive';
import { disposeTiltGL } from '../../engine/compositor/deviceFrameRenderer';
import { disposeCameraSegmenter } from '../../engine/vision/cameraSegmenter';
import { hasPendingProjectSave, useProjectStore } from '../../store/useProjectStore';
import type { AspectRatio } from '../../types/project';
import { BrandIcon } from '../brand';
import { PreviewStage } from './PreviewStage';
import { InspectorSidebar } from './InspectorSidebar';

const ASPECT_RATIOS: { value: AspectRatio; label: string }[] = [
  { value: '16:9', label: '16:9' },
  { value: '9:16', label: '9:16' },
  { value: '1:1', label: '1:1' },
  { value: '4:3', label: '4:3' },
  { value: 'auto', label: 'Auto' },
];

export function EditorWorkspace({
  timelineSlot,
  exportModalSlot,
  onScreenVideoReady,
}: {
  timelineSlot?: ReactNode;
  exportModalSlot?: ReactNode;
  onScreenVideoReady?: (video: HTMLVideoElement | null) => void;
}) {
  const project = useProjectStore((s) => s.project);
  const setView = useProjectStore((s) => s.setView);
  const updateTitle = useProjectStore((s) => s.updateTitle);
  const updateCanvasStyle = useProjectStore((s) => s.updateCanvasStyle);
  const setExportModalOpen = useProjectStore((s) => s.setExportModalOpen);
  const setShortcutsModalOpen = useProjectStore((s) => s.setShortcutsModalOpen);
  const setCommandPaletteOpen = useProjectStore((s) => s.setCommandPaletteOpen);
  const replaceProjectAtomic = useProjectStore((s) => s.replaceProjectAtomic);
  const flushPendingSave = useProjectStore((s) => s.flushPendingSave);
  const selectedClipId = useProjectStore((s) => s.selectedClipId);
  const selectedZoomId = useProjectStore((s) => s.selectedZoomId);
  const isCroppingSource = useProjectStore((s) => s.isCroppingSource);
  const saveStatus = useProjectStore((s) => s.saveStatus);
  const addToast = useProjectStore((s) => s.addToast);

  const pastStates = useStore(useProjectStore.temporal, (s) => s.pastStates);
  const futureStates = useStore(useProjectStore.temporal, (s) => s.futureStates);
  const { undo, redo } = useProjectStore.temporal.getState();

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [isPolishing, setIsPolishing] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [isReturning, setIsReturning] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 900 : true
  );
  const [timelineHeightPx, setTimelineHeightPx] = useState(() =>
    typeof window !== 'undefined' && window.innerHeight < 760 ? 250 : 300
  );

  const startResizeTimeline = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startY = e.clientY;
    const origHeight = timelineHeightPx;

    const onMove = (ev: PointerEvent) => {
      const next = Math.max(200, Math.min(460, origHeight + (startY - ev.clientY)));
      setTimelineHeightPx(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  useEffect(() => {
    const flushNow = () => {
      void useProjectStore.getState().flushPendingSave();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      flushNow();
      if (hasPendingProjectSave()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flushNow);
    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flushNow);
      window.removeEventListener('beforeunload', onBeforeUnload);
      disposeCameraSegmenter();
      disposeTiltGL();
      disposeClickAudioContext();
      clearFilmstripCache();
    };
  }, []);

  if (!project) return null;

  const handleMagicPolish = async () => {
    setIsPolishing(true);
    try {
      const { nextProject, summary } = await computeMagicPolish(project);
      replaceProjectAtomic(nextProject);
      addToast(`Magic Polish: ${summary}`, 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Magic Polish failed', 'error');
    } finally {
      setIsPolishing(false);
    }
  };

  const handleSaveArchive = async () => {
    setIsArchiving(true);
    try {
      const { blob, filename } = await exportFramelyArchive(project);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      addToast(`Exported portable archive ${filename}`, 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Archive export failed', 'error');
    } finally {
      setIsArchiving(false);
    }
  };

  return (
    <div className="h-screen bg-[#0C0C0E] text-[#F7F7F5] flex flex-col overflow-hidden">
      {/* Top Header */}
      <header className="h-13 border-b border-[#242429] bg-[#141418]/90 backdrop-blur-md px-2.5 sm:px-4 flex items-center justify-between gap-2 shrink-0 z-20">
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
          <button
            disabled={isReturning}
            onClick={() => {
              if (isReturning) return;
              setIsReturning(true);
              void flushPendingSave().finally(() => {
                setIsReturning(false);
                setView('landing');
              });
            }}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 disabled:opacity-50 transition-colors cursor-pointer"
            title="Back to Projects"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <BrandIcon size={24} tone="obsidian" />
            {isEditingTitle ? (
              <input
                autoFocus
                value={project.title}
                onChange={(e) => updateTitle(e.target.value)}
                onBlur={() => setIsEditingTitle(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === 'Escape') setIsEditingTitle(false);
                }}
                className="px-2 py-0.5 rounded bg-zinc-900 border border-[#596FC9] text-sm font-medium text-zinc-100 focus:outline-none max-w-[140px] sm:max-w-[200px]"
              />
            ) : (
              <button
                onClick={() => setIsEditingTitle(true)}
                className="text-sm font-medium text-zinc-100 hover:text-indigo-300 truncate max-w-[110px] sm:max-w-[160px] lg:max-w-[220px] cursor-text"
                title="Click to rename project"
              >
                {project.title}
              </button>
            )}
          </div>

          <div className="h-4 w-px bg-zinc-800 mx-1" />

          {/* Undo / Redo */}
          <div className="flex items-center gap-1">
            <button
              onClick={() => undo()}
              disabled={pastStates.length === 0}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 disabled:opacity-30 transition-colors cursor-pointer"
              title="Undo (Ctrl/Cmd+Z)"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              onClick={() => redo()}
              disabled={futureStates.length === 0}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 disabled:opacity-30 transition-colors cursor-pointer"
              title="Redo (Ctrl/Cmd+Shift+Z)"
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => void flushPendingSave()}
            className={`hidden xl:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] transition-colors cursor-pointer ${
              saveStatus === 'error'
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                : 'bg-zinc-900/80 border-zinc-800/80 text-zinc-400 hover:text-zinc-200'
            }`}
            title="Click to force local IndexedDB save (Ctrl/Cmd+S)"
          >
            {saveStatus === 'saving' ? (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                <span>Saving...</span>
              </>
            ) : saveStatus === 'error' ? (
              <span>Save failed (Retry)</span>
            ) : (
              <>
                <Check className="w-3 h-3 text-emerald-400" />
                <span>Saved locally</span>
              </>
            )}
          </button>
        </div>

        {/* Aspect Ratio Switcher */}
        <div className="hidden lg:flex items-center gap-1 p-1 rounded-xl bg-zinc-900 border border-[#27272A]">
          {ASPECT_RATIOS.map((ar) => (
            <button
              key={ar.value}
              onClick={() => updateCanvasStyle({ aspectRatio: ar.value })}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                project.canvasStyle.aspectRatio === ar.value
                  ? 'bg-indigo-500 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {ar.label}
            </button>
          ))}
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            data-testid="command-palette-trigger"
            onClick={() => setCommandPaletteOpen(true)}
            className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-zinc-900/90 hover:bg-zinc-800 border border-[#27272A] text-zinc-400 hover:text-zinc-200 text-xs transition-colors cursor-pointer"
            title="Open Command Palette (Ctrl/Cmd+K)"
          >
            <Search className="w-3.5 h-3.5 text-zinc-500" />
            <span>Search</span>
            <kbd className="px-1 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-[9px] font-mono text-zinc-400">
              Ctrl+K
            </kbd>
          </button>

          <button
            onClick={() => void handleMagicPolish()}
            disabled={isPolishing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#596FC9]/15 hover:bg-[#596FC9]/25 border border-[#596FC9]/40 text-[#DCE3FC] text-xs font-semibold transition-all cursor-pointer disabled:opacity-60"
            title="Auto-trim silences, add smart zooms & apply studio styling (Ctrl+Z to undo)"
          >
            {isPolishing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Wand2 className="w-3.5 h-3.5 text-[#8FA2F2]" />
            )}
            <span>{isPolishing ? 'Polishing...' : 'Magic Polish'}</span>
          </button>

          <button
            onClick={() => void handleSaveArchive()}
            disabled={isArchiving}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-[#27272A] text-zinc-300 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
            title="Save portable .framely project archive (project JSON + local media)"
          >
            <Archive className="w-3.5 h-3.5 text-zinc-400" />
            <span>{isArchiving ? 'Packing...' : '.framely'}</span>
          </button>

          <button
            onClick={() => setInspectorOpen((prev) => !prev)}
            className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors cursor-pointer"
            title={inspectorOpen ? 'Collapse Inspector Panel' : 'Expand Inspector Panel'}
          >
            {inspectorOpen ? (
              <PanelRightClose className="w-4 h-4" />
            ) : (
              <PanelRightOpen className="w-4 h-4" />
            )}
          </button>

          <button
            onClick={() => setShortcutsModalOpen(true)}
            className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors cursor-pointer"
            title="Keyboard Shortcuts (?)"
          >
            <Keyboard className="w-4 h-4" />
          </button>

          <button
            onClick={() => setExportModalOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-1.5 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] active:bg-[var(--action-primary-pressed)] text-white text-xs font-semibold shadow-lg shadow-[#596FC9]/20 transition-all cursor-pointer shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export Video
          </button>
        </div>
      </header>

      {/* Main Editor Stage + Collapsible Inspector */}
      <div className="flex-1 flex min-h-0">
        <PreviewStage onScreenVideoReady={onScreenVideoReady} />
        {inspectorOpen && <InspectorSidebar />}
      </div>

      {/* Resizable Split Drag Handle */}
      {timelineSlot && (
        <div
          onPointerDown={startResizeTimeline}
          role="separator"
          aria-orientation="horizontal"
          title="Drag to resize timeline height"
          className="h-1.5 bg-[#121215] hover:bg-[#596FC9]/40 border-t border-[#242429] cursor-row-resize transition-colors flex items-center justify-center shrink-0 group"
        >
          <div className="w-10 h-0.5 rounded-full bg-zinc-700 group-hover:bg-[#8FA2F2] transition-colors" />
        </div>
      )}

      {/* Bottom Timeline Dock */}
      {timelineSlot && (
        <div style={{ height: `${timelineHeightPx}px` }} className="shrink-0 min-h-0">
          {timelineSlot}
        </div>
      )}

      {/* Compact Studio Shortcut & Status Hint Bar (24px) */}
      <footer className="h-6 border-t border-[#27272A] bg-[#0D0D10] px-4 flex items-center justify-between text-[10px] text-zinc-500 shrink-0 select-none">
        <div className="flex items-center gap-3 truncate">
          {isCroppingSource ? (
            <span className="text-emerald-400 font-medium">
              Source Crop active — drag canvas edges to crop taskbar/browser chrome
            </span>
          ) : selectedZoomId ? (
            <span>
              <strong className="text-zinc-300">Zoom selected</strong> · Drag focal point on canvas
              or Delete to remove
            </span>
          ) : selectedClipId ? (
            <span>
              <strong className="text-zinc-300">Space</strong> Play/Pause ·{' '}
              <strong className="text-zinc-300">S</strong> Split ·{' '}
              <strong className="text-zinc-300">Z</strong> Zoom ·{' '}
              <strong className="text-zinc-300">F</strong> Freeze ·{' '}
              <strong className="text-zinc-300">M</strong> Chapter ·{' '}
              <strong className="text-zinc-300">Ctrl+K</strong> Commands
            </span>
          ) : (
            <span>Click canvas to set zoom target · Press ? for all shortcuts</span>
          )}
        </div>
        <div className="hidden sm:flex items-center gap-3 text-zinc-500 shrink-0 font-mono">
          <span>
            {project.media.width}x{project.media.height}
          </span>
          <span>{project.canvasStyle.aspectRatio}</span>
          <span>{project.clips.length} clips</span>
        </div>
      </footer>
      {exportModalSlot}
    </div>
  );
}
