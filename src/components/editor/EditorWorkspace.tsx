import { useEffect, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  Undo2,
  Redo2,
  Download,
  Keyboard,
  Wand2,
  Archive,
  PanelRightClose,
  PanelRightOpen,
  Check,
  Search,
  HelpCircle,
} from 'lucide-react';
import { useStore } from 'zustand';
import { APP_LABEL } from '../../config/appVersion';
import { computeMagicPolish } from '../../engine/automation/magicPolish';
import { clearFilmstripCache } from '../../engine/analysis/thumbnailStrip';
import { disposeClickAudioContext } from '../../engine/audio/clickSoundSynthesizer';
import { exportFramelyArchive } from '../../engine/storage/projectArchive';
import { disposeTiltGL } from '../../engine/compositor/deviceFrameRenderer';
import { disposeCameraSegmenter } from '../../engine/vision/cameraSegmenter';
import { hasPendingProjectSave, useProjectStore } from '../../store/useProjectStore';
import type { AspectRatio } from '../../types/project';
import { BrandIcon } from '../brand';
import { Button, DropdownMenu, IconButton } from '../ui';
import { PreviewStage } from './PreviewStage';
import { InspectorSidebar } from './InspectorSidebar';
import { QuickTourModal } from './QuickTourModal';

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
  const setSupportModalOpen = useProjectStore((s) => s.setSupportModalOpen);
  const setWalkthroughOpen = useProjectStore((s) => s.setWalkthroughOpen);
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
    <div className="h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col overflow-hidden">
      {/* Top Workspace Header */}
      <header className="h-13 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 sm:px-4 flex items-center justify-between gap-2 shrink-0 z-20">
        {/* Left: Navigation, Project Name, Undo/Redo, Save State */}
        <div className="flex items-center gap-2 min-w-0">
          <IconButton
            variant="ghost"
            size="md"
            disabled={isReturning}
            onClick={() => {
              if (isReturning) return;
              setIsReturning(true);
              void flushPendingSave().finally(() => {
                setIsReturning(false);
                setView('landing');
              });
            }}
            aria-label="Back to Projects"
            title="Back to Projects"
          >
            <ArrowLeft className="w-4 h-4" />
          </IconButton>

          <div className="flex items-center gap-2 min-w-0">
            <BrandIcon size={22} tone="obsidian" />
            {isEditingTitle ? (
              <input
                autoFocus
                aria-label="Project title"
                value={project.title}
                onChange={(e) => updateTitle(e.target.value)}
                onBlur={() => setIsEditingTitle(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === 'Escape') setIsEditingTitle(false);
                }}
                className="px-2 py-0.5 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] border border-[var(--action-primary)] text-sm font-medium text-[var(--text-primary)] focus:outline-none max-w-[140px] sm:max-w-[200px]"
              />
            ) : (
              <button
                type="button"
                onClick={() => setIsEditingTitle(true)}
                className="text-sm font-medium text-[var(--text-primary)] hover:text-[var(--text-accent)] truncate max-w-[110px] sm:max-w-[170px] lg:max-w-[220px] cursor-text rounded-[var(--radius-xs)] px-1 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
                title="Click to rename project"
              >
                {project.title}
              </button>
            )}
          </div>

          <div className="h-4 w-px bg-[var(--divider-subtle)] mx-0.5 hidden sm:block" />

          {/* Undo / Redo */}
          <div className="flex items-center gap-0.5">
            <IconButton
              variant="ghost"
              size="sm"
              onClick={() => undo()}
              disabled={pastStates.length === 0}
              aria-label="Undo"
              title="Undo (Ctrl/Cmd+Z)"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </IconButton>
            <IconButton
              variant="ghost"
              size="sm"
              onClick={() => redo()}
              disabled={futureStates.length === 0}
              aria-label="Redo"
              title="Redo (Ctrl/Cmd+Shift+Z)"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </IconButton>
          </div>

          {/* Truthful Save Indicator */}
          <button
            type="button"
            onClick={() => void flushPendingSave()}
            data-testid="save-status-indicator"
            className={`hidden xl:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[var(--radius-xs)] text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
              saveStatus === 'error'
                ? 'bg-[var(--status-error)]/15 text-[var(--status-error-text)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-interactive)]'
            }`}
            title="Click to save locally to IndexedDB now (Ctrl/Cmd+S)"
          >
            {saveStatus === 'saving' ? (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-warning)] animate-pulse" />
                <span>Saving...</span>
              </>
            ) : saveStatus === 'error' ? (
              <span>Save failed (Retry)</span>
            ) : (
              <>
                <Check className="w-3.5 h-3.5 text-[var(--status-success-text)]" />
                <span>Saved locally</span>
              </>
            )}
          </button>
        </div>

        {/* Center: Aspect Ratio Switcher */}
        <div
          role="group"
          aria-label="Output aspect ratio"
          className="hidden lg:inline-flex items-center p-0.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] gap-0.5"
        >
          {ASPECT_RATIOS.map((ar) => {
            const active = project.canvasStyle.aspectRatio === ar.value;
            return (
              <button
                key={ar.value}
                type="button"
                aria-pressed={active}
                onClick={() => updateCanvasStyle({ aspectRatio: ar.value })}
                className={`px-2.5 py-1 rounded-[var(--radius-xs)] text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
                  active
                    ? 'bg-[var(--action-primary)] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-interactive)]'
                }`}
              >
                {ar.label}
              </button>
            );
          })}
        </div>

        {/* Right: Secondary Utilities + Primary Export */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="command-palette-trigger"
            onClick={() => setCommandPaletteOpen(true)}
            className="hidden lg:inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-interactive)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
            title="Open Command Palette (Ctrl/Cmd+K)"
          >
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <span>Commands</span>
            <kbd className="px-1 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[10px] font-mono text-[var(--text-muted)]">
              Ctrl+K
            </kbd>
          </button>

          <Button
            variant="secondary"
            size="sm"
            loading={isPolishing}
            onClick={() => void handleMagicPolish()}
            iconLeft={!isPolishing ? <Wand2 className="w-3.5 h-3.5 text-[var(--text-accent)]" /> : undefined}
            title="Auto-trim silences, add smart zooms & apply studio styling (Ctrl+Z to undo)"
          >
            {isPolishing ? 'Polishing...' : 'Magic Polish'}
          </Button>

          <Button
            variant="subtle"
            size="sm"
            loading={isArchiving}
            onClick={() => void handleSaveArchive()}
            iconLeft={<Archive className="w-3.5 h-3.5" />}
            className="hidden sm:inline-flex"
            title="Save portable .framely project archive (project JSON + local media)"
          >
            {isArchiving ? 'Packing...' : '.framely'}
          </Button>

          <div className="hidden sm:block h-4 w-px bg-[var(--divider-subtle)] mx-0.5" />

          <IconButton
            variant="ghost"
            size="sm"
            onClick={() => setInspectorOpen((prev) => !prev)}
            aria-label={inspectorOpen ? 'Collapse Inspector Panel' : 'Expand Inspector Panel'}
            title={inspectorOpen ? 'Collapse Inspector Panel' : 'Expand Inspector Panel'}
          >
            {inspectorOpen ? (
              <PanelRightClose className="w-4 h-4" />
            ) : (
              <PanelRightOpen className="w-4 h-4" />
            )}
          </IconButton>

          <IconButton
            variant="ghost"
            size="sm"
            onClick={() => setShortcutsModalOpen(true)}
            aria-label="Keyboard Shortcuts"
            title="Keyboard Shortcuts (?)"
          >
            <Keyboard className="w-4 h-4" />
          </IconButton>

          <DropdownMenu
            items={[
              {
                id: 'help-walkthrough',
                label: 'Quick Studio Tour',
                onSelect: () => setWalkthroughOpen(true),
              },
              {
                id: 'help-shortcuts',
                label: 'Keyboard Shortcuts (?)',
                onSelect: () => setShortcutsModalOpen(true),
              },
              {
                id: 'help-commands',
                label: 'Command Palette (Ctrl+K)',
                onSelect: () => setCommandPaletteOpen(true),
              },
              {
                id: 'help-support',
                label: 'Support Framely (Buy Me a Coffee / UPI)',
                onSelect: () => setSupportModalOpen(true),
              },
              {
                id: 'help-about',
                label: `About ${APP_LABEL} (MIT · Local-First)`,
                onSelect: () =>
                  addToast(
                    `${APP_LABEL} — Local-first browser studio. No subscriptions or watermarks.`,
                    'info'
                  ),
              },
            ]}
            trigger={({ open, toggle }) => (
              <IconButton
                variant="ghost"
                size="sm"
                data-testid="editor-help-menu-trigger"
                onClick={toggle}
                aria-label="Help and About"
                aria-expanded={open}
                aria-haspopup="menu"
                title="Help, Quick Tour & Support Framely"
              >
                <HelpCircle className="w-4 h-4" />
              </IconButton>
            )}
          />

          <Button
            variant="primary"
            size="md"
            onClick={() => setExportModalOpen(true)}
            iconLeft={<Download className="w-3.5 h-3.5" />}
          >
            Export Video
          </Button>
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
          aria-label="Resize timeline panel"
          title="Drag to resize timeline height"
          className="h-1.5 bg-[var(--bg-panel)] hover:bg-[var(--action-primary)]/40 border-t border-[var(--border-subtle)] cursor-row-resize transition-colors flex items-center justify-center shrink-0 group"
        >
          <div className="w-10 h-0.5 rounded-full bg-[var(--border-control)] group-hover:bg-[var(--text-accent)] transition-colors" />
        </div>
      )}

      {/* Bottom Timeline Dock */}
      {timelineSlot && (
        <div style={{ height: `${timelineHeightPx}px` }} className="shrink-0 min-h-0">
          {timelineSlot}
        </div>
      )}

      {/* Compact Studio Shortcut & Status Hint Bar */}
      <footer className="h-7 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 flex items-center justify-between text-xs text-[var(--text-muted)] shrink-0 select-none">
        <div className="flex items-center gap-3 truncate">
          {isCroppingSource ? (
            <span className="text-[var(--status-success-text)] font-medium">
              Source Crop active — drag canvas edges to crop taskbar/browser chrome
            </span>
          ) : selectedZoomId ? (
            <span>
              <strong className="font-medium text-[var(--text-primary)]">Zoom selected</strong> ·
              Drag focal crosshair on preview canvas or press Delete to remove
            </span>
          ) : selectedClipId ? (
            <span>
              <strong className="font-medium text-[var(--text-primary)]">Space</strong> Play/Pause ·{' '}
              <strong className="font-medium text-[var(--text-primary)]">S</strong> Split ·{' '}
              <strong className="font-medium text-[var(--text-primary)]">Z</strong> Zoom ·{' '}
              <strong className="font-medium text-[var(--text-primary)]">F</strong> Freeze ·{' '}
              <strong className="font-medium text-[var(--text-primary)]">M</strong> Chapter ·{' '}
              <strong className="font-medium text-[var(--text-primary)]">Ctrl+K</strong> Commands
            </span>
          ) : (
            <span>Click preview canvas to target zoom · Press ? for shortcuts</span>
          )}
        </div>
        <div className="hidden sm:flex items-center gap-3 text-[var(--text-secondary)] shrink-0 font-mono tabular-nums">
          <span>
            {project.media.width}×{project.media.height}
          </span>
          <span>{project.canvasStyle.aspectRatio}</span>
          <span>
            {project.clips.length} {project.clips.length === 1 ? 'clip' : 'clips'}
          </span>
        </div>
      </footer>
      {exportModalSlot}
      <QuickTourModal />
    </div>
  );
}
