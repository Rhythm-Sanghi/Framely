import { useEffect, useState, type ReactNode } from 'react';
import { computeMagicPolish } from '../../engine/automation/magicPolish';
import { clearFilmstripCache } from '../../engine/analysis/thumbnailStrip';
import { disposeClickAudioContext } from '../../engine/audio/clickSoundSynthesizer';
import { exportFramelyArchive } from '../../engine/storage/projectArchive';
import { disposeTiltGL } from '../../engine/compositor/deviceFrameRenderer';
import { disposeCameraSegmenter } from '../../engine/vision/cameraSegmenter';
import { hasPendingProjectSave, useProjectStore } from '../../store/useProjectStore';
import { PreviewStage } from './PreviewStage';
import { InspectorSidebar } from './InspectorSidebar';
import { QuickTourModal } from './QuickTourModal';
import { ToolRail } from './ToolRail';
import { EditorToolbar } from './EditorToolbar';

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
  const replaceProjectAtomic = useProjectStore((s) => s.replaceProjectAtomic);
  const flushPendingSave = useProjectStore((s) => s.flushPendingSave);
  const selectedClipId = useProjectStore((s) => s.selectedClipId);
  const selectedZoomId = useProjectStore((s) => s.selectedZoomId);
  const isCroppingSource = useProjectStore((s) => s.isCroppingSource);
  const addToast = useProjectStore((s) => s.addToast);

  const [isPolishing, setIsPolishing] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [isReturning, setIsReturning] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 900 : true
  );
  const [inspectorWidthPx, setInspectorWidthPx] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth < 1340 ? 284 : 304
  );
  const [timelineHeightPx, setTimelineHeightPx] = useState(() => {
    if (typeof window === 'undefined') return 288;
    if (window.innerHeight <= 740) return 226;
    if (window.innerHeight <= 820) return 256;
    return 288;
  });

  useEffect(() => {
    const syncTimelineCap = () => {
      const cap =
        window.innerHeight <= 740
          ? 226
          : window.innerHeight <= 820
          ? 256
          : 460;
      setTimelineHeightPx((h) => Math.min(h, cap));
    };
    window.addEventListener('resize', syncTimelineCap);
    return () => window.removeEventListener('resize', syncTimelineCap);
  }, []);

  const startResizeInspector = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const origWidth = inspectorWidthPx;
    const onMove = (ev: PointerEvent) => {
      const next = Math.max(264, Math.min(380, origWidth + (startX - ev.clientX)));
      setInspectorWidthPx(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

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
      {/* Quiet Studio Application Header (44px) */}
      <EditorToolbar
        inspectorOpen={inspectorOpen}
        onToggleInspector={() => setInspectorOpen((prev) => !prev)}
        onBack={() => {
          if (isReturning) return;
          setIsReturning(true);
          void flushPendingSave().finally(() => {
            setIsReturning(false);
            setView('landing');
          });
        }}
        isReturning={isReturning}
        onFlushSave={() => void flushPendingSave()}
        onMagicPolish={() => void handleMagicPolish()}
        isPolishing={isPolishing}
        onExportArchive={() => void handleSaveArchive()}
        isArchiving={isArchiving}
      />

      {/* Main Editor Body: Contextual Tool Rail + Dominant Preview Stage + Collapsible Resizable Inspector */}
      <div className="flex-1 flex flex-col md:flex-row min-h-0">
        <ToolRail
          inspectorOpen={inspectorOpen}
          onOpenInspector={() => setInspectorOpen(true)}
        />
        <PreviewStage onScreenVideoReady={onScreenVideoReady} />
        {inspectorOpen && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize inspector panel"
              tabIndex={0}
              data-testid="inspector-resize-handle"
              onPointerDown={startResizeInspector}
              onDoubleClick={() => setInspectorWidthPx(304)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  setInspectorWidthPx((w) => Math.min(380, w + 12));
                } else if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  setInspectorWidthPx((w) => Math.max(264, w - 12));
                }
              }}
              className="hidden md:flex w-[5px] cursor-col-resize items-center justify-center bg-transparent hover:bg-[var(--brand-periwinkle)]/25 active:bg-[var(--brand-periwinkle)]/40 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--border-focus)] group"
              title="Drag to resize inspector (Double-click to reset)"
            >
              <div className="w-[1px] h-10 rounded-full bg-[var(--divider-subtle)] group-hover:bg-[var(--brand-periwinkle)] transition-colors" />
            </div>
            <InspectorSidebar widthPx={inspectorWidthPx} />
          </>
        )}
      </div>

      {/* Resizable Split Drag Handle */}
      {timelineSlot && (
        <div
          onPointerDown={startResizeTimeline}
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize timeline panel"
          title="Drag to resize timeline height"
          className="h-1.5 bg-[var(--bg-chrome)] hover:bg-[var(--action-primary)]/35 border-t border-[var(--divider-subtle)] cursor-row-resize transition-colors flex items-center justify-center shrink-0 group"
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

      {/* Compact Studio Shortcut & Telemetry Bar */}
      <footer className="h-[26px] border-t border-[var(--divider-subtle)] bg-[var(--bg-canvas)] px-3.5 flex items-center justify-between text-xs text-[var(--text-muted)] shrink-0 select-none">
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
