import './studio.css';
import { ArchiveDisclosureDialog } from '../common/ArchiveDisclosureDialog';
import { useFramelyTheme } from '../../hooks/useFramelyTheme';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { getCanvasDimensions } from '../../engine/compositor/timelineMath';
import { computeMagicPolish } from '../../engine/automation/magicPolish';
import { clearFilmstripCache } from '../../engine/analysis/thumbnailStrip';
import { clearLookThumbnailCache } from '../../engine/compositor/lookThumbnailRenderer';
import { disposeClickAudioContext } from '../../engine/audio/clickSoundSynthesizer';
import { disposeTiltGL } from '../../engine/compositor/deviceFrameRenderer';
import { disposeRenderFrameCaches } from '../../engine/compositor/renderFrame';
import { hasPendingProjectSave, useProjectStore } from '../../store/useProjectStore';
import { PreviewStage } from './PreviewStage';
import { InspectorSidebar } from './InspectorSidebar';
import { ToolRail } from './ToolRail';
import { Button } from '../ui';
import type { InspectorTab } from '../../types/project';
import { projectHasPrivacyOverlays } from '../../engine/storage/privacyArchiveHelpers';
import { EditorToolbar } from './EditorToolbar';

const QuickTourModal = lazy(() =>
  import('./QuickTourModal').then((m) => ({ default: m.QuickTourModal }))
);
const LocalAiModal = lazy(() =>
  import('../common/LocalAiModal').then((m) => ({ default: m.LocalAiModal }))
);

export function EditorWorkspace({
  timelineSlot,
  exportModalSlot,
  paletteSlot,
  onScreenVideoReady,
}: {
  timelineSlot?: (openTool: (tab: InspectorTab) => void) => ReactNode;
  paletteSlot?: (onSaveArchive: () => void) => ReactNode;
  exportModalSlot?: ReactNode;
  onScreenVideoReady?: (video: HTMLVideoElement | null) => void;
}) {
  const { theme } = useFramelyTheme();
  const project = useProjectStore((s) => s.project);
  const setView = useProjectStore((s) => s.setView);
  const replaceProjectAtomic = useProjectStore((s) => s.replaceProjectAtomic);
  const flushPendingSave = useProjectStore((s) => s.flushPendingSave);
  const isDemo = useProjectStore((s) => s.isDemo);
  const saveStatus = useProjectStore((s) => s.saveStatus);
  const syncConflict = useProjectStore((s) => s.syncConflict);
  const isSyncConflictModalOpen = useProjectStore((s) => s.isSyncConflictModalOpen);
  const setSyncConflictModalOpen = useProjectStore((s) => s.setSyncConflictModalOpen);
  const reloadRemoteConflictVersion = useProjectStore((s) => s.reloadRemoteConflictVersion);
  const saveConflictAsCopy = useProjectStore((s) => s.saveConflictAsCopy);
  const overwriteWithLocalConflict = useProjectStore((s) => s.overwriteWithLocalConflict);
  const discardRemoteDeletedProject = useProjectStore((s) => s.discardRemoteDeletedProject);
  const keepDemo = useProjectStore((s) => s.keepDemo);
  const applyLook = useProjectStore((s) => s.applyLook);
  const isWalkthroughOpen = useProjectStore((s) => s.isWalkthroughOpen);
  const isAiModelsModalOpen = useProjectStore((s) => s.isAiModelsModalOpen);
  const setAiModelsModalOpen = useProjectStore((s) => s.setAiModelsModalOpen);
  const setActiveInspectorTab = useProjectStore((s) => s.setActiveInspectorTab);
  const selectedClipId = useProjectStore((s) => s.selectedClipId);
  const selectedZoomId = useProjectStore((s) => s.activeInspectorTab === 'zoom' ? s.selectedZoomId : null);
  const activeInspectorTab = useProjectStore((s) => s.activeInspectorTab);
  const isCroppingSource = useProjectStore((s) => s.isCroppingSource);
  const addToast = useProjectStore((s) => s.addToast);

  const workspaceRef = useRef<HTMLDivElement>(null);
  const [isPolishing, setIsPolishing] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [pendingArchiveId, setPendingArchiveId] = useState<string | null>(null);
  const archiveJob = useRef<symbol | null>(null);
  useLayoutEffect(() => {
    setPendingArchiveId(null);
    setIsArchiving(false);
    return () => { archiveJob.current = null; };
  }, [project?.id]);
  const [isReturning, setIsReturning] = useState(false);
  const [isResolvingConflict, setIsResolvingConflict] = useState(false);
  const [confirmOverwriteConflict, setConfirmOverwriteConflict] = useState(false);
  const [tightViewport, setTightViewport] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(max-width: 767px), (max-height: 740px)').matches
  );
  const [focusStartMs, setFocusStartMs] = useState<number | null>(null);
  const portraitFocused = focusStartMs !== null;
  const [inspectorOpen, setInspectorOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 900 : true
  );
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px), (max-width: 959px) and (max-height: 520px)').matches : false
  );
  const [isCompactLandscape, setIsCompactLandscape] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 960 && window.innerHeight <= 520 : false
  );
  const [mobilePaneMode, setMobilePaneMode] = useState<'split' | 'preview' | 'timeline'>('split');
  const [inspectorWidthPx, setInspectorWidthPx] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth < 1340
      ? window.innerWidth < 1024
        ? 256
        : 284
      : 304
  );
  const [timelineHeightPx, setTimelineHeightPx] = useState(() => {
    if (typeof window === 'undefined') return 244;
    if (window.innerWidth < 768) {
      return Math.min(330, Math.max(200, Math.round(window.innerHeight * 0.36)));
    }
    if (window.innerWidth >= 960 && window.innerHeight <= 700) return 200;
    if (window.innerHeight <= 740) return 224;
    return 244;
  });

  const cycleMobilePaneMode = useCallback(() => {
    setMobilePaneMode((m) => (m === 'split' ? 'preview' : m === 'preview' ? 'timeline' : 'split'));
  }, []);

  const leavePortraitFocus = useCallback(() => {
    if (focusStartMs === null) return;
    const state = useProjectStore.getState();
    state.setIsPlaying(false);
    state.setCurrentTimeMs(focusStartMs);
    setFocusStartMs(null);
  }, [focusStartMs]);

  const togglePortraitFocus = () => {
    if (portraitFocused) {
      leavePortraitFocus();
    } else {
      const state = useProjectStore.getState();
      state.setIsPlaying(false);
      setFocusStartMs(state.currentTimeMs);
    }
  };

  useEffect(() => {
    const query = window.matchMedia('(max-width: 767px), (max-height: 740px)');
    const update = () => setTightViewport(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!tightViewport || project?.canvasStyle.aspectRatio !== '9:16') leavePortraitFocus();
  }, [tightViewport, project?.canvasStyle.aspectRatio, leavePortraitFocus]);

  useEffect(() => {
    if (!portraitFocused) return;
    const handleKey = (event: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"]') ||
        (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]'))) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        leavePortraitFocus();
        workspaceRef.current?.querySelector<HTMLButtonElement>('[data-testid="portrait-focus-toggle"]')?.focus();
      } else if (!event.ctrlKey && !event.metaKey && !event.altKey &&
        ['s', 'z', 'm', 'f', 'delete', 'backspace'].includes(event.key.toLowerCase())) {
        event.preventDefault();
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [portraitFocused, leavePortraitFocus]);

  const selectedLayoutId = useProjectStore((s) => s.selectedLayoutId);
  const selectedAnnotationId = useProjectStore((s) => s.selectedAnnotationId);
  const previousTool = useRef(activeInspectorTab);
  useEffect(() => {
    if (previousTool.current !== activeInspectorTab
      || (selectedZoomId && activeInspectorTab === 'zoom')
      || (selectedLayoutId && activeInspectorTab === 'camera')
      || (selectedAnnotationId && activeInspectorTab === 'overlays')) {
      setInspectorOpen(true);
    }
    previousTool.current = activeInspectorTab;
  }, [activeInspectorTab, selectedZoomId, selectedLayoutId, selectedAnnotationId]);

  useEffect(() => {
    const mobileQuery = window.matchMedia('(max-width: 767px), (max-width: 959px) and (max-height: 520px)');
    let wasMobile = mobileQuery.matches;
    const shortDesktop = window.matchMedia('(min-width: 960px) and (max-height: 700px)');
    let wasShort = shortDesktop.matches;
    const syncViewportLayout = () => {
      const mobile = mobileQuery.matches;
      const landscape = window.innerWidth < 960 && window.innerHeight <= 520;
      setIsMobileViewport(mobile);
      setIsCompactLandscape(landscape);
      if (mobile && !wasMobile) {
        // When narrowing from desktop to mobile, dismiss desktop sidebar so mobile preview isn't occluded
        setInspectorOpen(false);
      }
      if (!mobile && !landscape) {
        setMobilePaneMode('split');
      }
      wasMobile = mobile;
      const minH = mobile ? 140 : 200;
      const maxH = mobile
        ? Math.max(160, Math.min(360, window.innerHeight - 250))
        : window.innerHeight <= 740
        ? 226
        : window.innerHeight <= 820
        ? 256
        : Math.min(460, Math.max(200, window.innerHeight - 350));
      const enteringShort = !wasShort && shortDesktop.matches;
      setTimelineHeightPx((h) => enteringShort ? minH : Math.max(minH, Math.min(h, maxH)));
      wasShort = shortDesktop.matches;
      if (!mobile && window.innerWidth < 1024) {
        setInspectorWidthPx((w) => Math.min(w, 256));
      }
    };
    syncViewportLayout();
    mobileQuery.addEventListener('change', syncViewportLayout);
    window.addEventListener('resize', syncViewportLayout);
    return () => {
      mobileQuery.removeEventListener('change', syncViewportLayout);
      window.removeEventListener('resize', syncViewportLayout);
    };
  }, []);

  const startResizeInspector = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const origWidth = inspectorWidthPx;
    const onMove = (ev: PointerEvent) => {
      const next = Math.max(252, Math.min(380, origWidth + (startX - ev.clientX)));
      setInspectorWidthPx(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const timelineMinHeight = () => (isMobileViewport ? 132 : 200);
  const timelineHeightLimit = () =>
    Math.max(
      timelineMinHeight(),
      Math.min(isMobileViewport ? 260 : 460, window.innerHeight - (isMobileViewport ? 270 : 350))
    );

  const closeInspector = useCallback(() => {
    setInspectorOpen(false);
    const tool = workspaceRef.current?.querySelector<HTMLButtonElement>(`[data-testid="inspector-tab-${activeInspectorTab}"]`);
    tool?.focus();
  }, [activeInspectorTab]);

  useEffect(() => {
    if (!isMobileViewport || !inspectorOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[aria-modal="true"]')) {
        e.preventDefault();
        closeInspector();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMobileViewport, inspectorOpen, closeInspector]);

  const startResizeTimeline = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startY = e.clientY;
    const origHeight = timelineHeightPx;

    const onMove = (ev: PointerEvent) => {
      const next = Math.max(
        timelineMinHeight(),
        Math.min(timelineHeightLimit(), origHeight + (startY - ev.clientY))
      );
      setTimelineHeightPx(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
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
      void import('../../engine/vision/cameraSegmenter')
        .then((m) => m.disposeCameraSegmenter())
        .catch(() => {});
      disposeRenderFrameCaches();
      disposeTiltGL();
      disposeClickAudioContext();
      clearFilmstripCache();
      clearLookThumbnailCache();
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

  const executeSaveArchive = async () => {
    // Guard same-tick activation and discard late results after switching projects.
    if (archiveJob.current || useProjectStore.getState().project?.id !== project.id) return;
    const job = Symbol();
    archiveJob.current = job;
    const current = () => archiveJob.current === job && useProjectStore.getState().project?.id === project.id;
    setIsArchiving(true);
    try {
      const { exportFramelyArchive } = await import('../../engine/storage/projectArchive');
      if (!current()) return;
      const { blob, filename } = await exportFramelyArchive(project);
      if (!current()) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      try { a.click(); } finally { setTimeout(() => URL.revokeObjectURL(url), 4000); }
      setPendingArchiveId(null);
      addToast(`Exported portable archive ${filename}`, 'success');
    } catch (err) {
      if (current()) addToast(err instanceof Error ? err.message : 'Archive export failed', 'error');
    } finally {
      if (archiveJob.current === job) {
        archiveJob.current = null;
        setIsArchiving(false);
      }
    }
  };

  const handleSaveArchive = async () => {
    if (archiveJob.current || pendingArchiveId) return;
    if (projectHasPrivacyOverlays(project)) {
      setPendingArchiveId(project.id);
      return;
    }
    await executeSaveArchive();
  };

  const output = getCanvasDimensions(
    project.canvasStyle.aspectRatio,
    project.media.width,
    project.media.height,
    '1080p',
    project.canvasStyle.customAspectRatio
  );

  return (
    <>
    <div data-theme={theme} ref={workspaceRef} data-portrait-focused={portraitFocused} className="studio-shell framely-surface min-h-0 flex-1 bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col overflow-hidden">
      <div hidden={portraitFocused} className="shrink-0">
        <EditorToolbar
          inspectorOpen={inspectorOpen}
          onToggleInspector={() => setInspectorOpen((prev) => !prev)}
          onBack={() => {
            if (isReturning || (isDemo && saveStatus === 'saving')) return;
            setIsReturning(true);
            void flushPendingSave().then((ok) => {
              setIsReturning(false);
              if (useProjectStore.getState().syncConflict) {
                setSyncConflictModalOpen(true);
                return;
              }
              if (ok || isDemo) {
                useProjectStore.getState().setProject(null);
                setView('landing');
              } else {
                addToast('Could not save your latest changes locally (storage may be full). Export a .framely backup or free browser storage before closing.', 'error');
              }
            });
          }}
          isReturning={isReturning || (isDemo && saveStatus === 'saving')}
          onFlushSave={() => void flushPendingSave()}
          onMagicPolish={() => void handleMagicPolish()}
          isPolishing={isPolishing}
          onExportArchive={() => void handleSaveArchive()}
          isArchiving={isArchiving}
        />
      </div>
      {!portraitFocused && isDemo && (
        <div
          data-testid="sample-project-banner"
          className="shrink-0 flex flex-wrap items-center gap-x-2.5 gap-y-1 px-2.5 py-1.5 sm:px-4 sm:py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)]"
        >
          <p className="flex-1 min-w-[110px] text-xs text-[var(--text-secondary)] truncate">
            <strong className="text-[var(--text-primary)]">Sample project</strong>{' '}
            <span className="hidden sm:inline">Try framing the release for a tutorial.</span>
          </p>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setActiveInspectorTab('background');
                setInspectorOpen(true);
                applyLook('tutorial');
              }}
            >
              Try Tutorial
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={saveStatus === 'saving'}
              onClick={() =>
                void keepDemo().then((saved) => {
                  if (saved) addToast('Demo saved to Projects.', 'success');
                })
              }
            >
              Keep a copy
            </Button>
          </div>
        </div>
      )}

      {/* Main Editor Body: Contextual Tool Rail + Preview Stage + Inspector (+ Side-by-Side Timeline on Compact Landscape) */}
      <div className="flex-1 flex flex-col md:flex-row min-h-0">
        {!portraitFocused && <ToolRail
          inspectorOpen={inspectorOpen}
          onOpenInspector={() => setInspectorOpen(true)}
        />}
        <div className={`flex-1 flex ${isCompactLandscape ? 'flex-row' : 'flex-col md:flex-row'} min-h-0 min-w-0`}>
          {!(tightViewport && mobilePaneMode === 'timeline') && (
            <div className={
              isCompactLandscape
                ? mobilePaneMode === 'preview'
                  ? 'flex-1 flex flex-col min-w-0 min-h-0'
                  : 'w-[44%] min-w-[240px] max-w-[380px] flex flex-col min-h-0 border-r border-[var(--divider-subtle)]'
                : 'flex-1 flex flex-col min-h-0 min-w-0'
            }>
              <PreviewStage
                onScreenVideoReady={onScreenVideoReady}
                portraitFocused={portraitFocused}
                onTogglePortraitFocus={tightViewport && project.canvasStyle.aspectRatio === '9:16' ? togglePortraitFocus : undefined}
                mobilePaneMode={tightViewport ? mobilePaneMode : undefined}
                onCycleMobilePane={tightViewport ? cycleMobilePaneMode : undefined}
                compactTransport={isCompactLandscape && mobilePaneMode === 'split'}
              />
            </div>
          )}
          {tightViewport && mobilePaneMode === 'timeline' && (
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-[var(--divider-subtle)] bg-[var(--bg-chrome)] shrink-0">
              <span className="text-xs font-medium text-[var(--text-secondary)]">Timeline Focus</span>
              <button
                type="button"
                data-testid="mobile-pane-toggle"
                onClick={cycleMobilePaneMode}
                className="min-h-8 px-2.5 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
              >
                Show Preview
              </button>
            </div>
          )}
          {isCompactLandscape && timelineSlot && !portraitFocused && mobilePaneMode !== 'preview' && (
            <div className="flex-1 flex flex-col min-w-0 min-h-0">
              {timelineSlot((tab) => {
                setActiveInspectorTab(tab);
                setInspectorOpen(true);
              })}
            </div>
          )}
        </div>
        {inspectorOpen && !isMobileViewport && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize inspector panel"
              aria-valuemin={252}
              aria-valuemax={380}
              aria-valuenow={inspectorWidthPx}
              aria-valuetext={`${inspectorWidthPx} pixels`}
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
                  setInspectorWidthPx((w) => Math.max(252, w - 12));
                }
              }}
              hidden={portraitFocused}
              className={portraitFocused ? "hidden" : "hidden md:flex w-[5px] cursor-col-resize touch-none items-center justify-center bg-transparent hover:bg-[var(--brand-periwinkle)]/25 active:bg-[var(--brand-periwinkle)]/40 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--border-focus)] group"}
              title="Drag to resize inspector (Double-click to reset)"
            >
              <div className="w-[1px] h-10 rounded-full bg-[var(--divider-subtle)] group-hover:bg-[var(--brand-periwinkle)] transition-colors" />
            </div>
            <InspectorSidebar widthPx={inspectorWidthPx} onClose={closeInspector} hidden={portraitFocused} />
          </>
        )}
      </div>

      {/* Dismissible Mobile Inspector Bottom Sheet (preserves preview height) */}
      {inspectorOpen && isMobileViewport && !portraitFocused && (
        <div
          className="fixed inset-0 z-40 flex flex-col justify-end bg-black/50"
          onClick={closeInspector}
          data-testid="mobile-inspector-backdrop"
        >
          <div onClick={(e) => e.stopPropagation()} className="w-full">
            <InspectorSidebar
              widthPx={inspectorWidthPx}
              onClose={closeInspector}
              isMobileSheet
            />
          </div>
        </div>
      )}

      {/* Resizable Split Drag Handle (hidden in compact landscape side-by-side or full preview focus) */}
      {!portraitFocused && !isCompactLandscape && timelineSlot && !(tightViewport && mobilePaneMode === 'preview') && (
        <div
          onPointerDown={startResizeTimeline}
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize timeline panel"
          aria-valuemin={timelineMinHeight()}
          aria-valuemax={Math.max(timelineHeightPx, timelineHeightLimit())}
          aria-valuenow={timelineHeightPx}
          aria-valuetext={`${timelineHeightPx} pixels`}
          data-testid="timeline-resize-handle"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
            event.preventDefault();
            const delta = event.key === 'ArrowUp' ? 12 : -12;
            setTimelineHeightPx((height) => Math.max(timelineMinHeight(), Math.min(timelineHeightLimit(), height + delta)));
          }}
          title="Drag to resize timeline height"
          className="h-3 md:h-2.5 touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--border-focus)] bg-[var(--bg-chrome)] hover:bg-[var(--action-primary)]/35 border-t border-[var(--divider-subtle)] cursor-row-resize transition-colors flex items-center justify-center shrink-0 group"
        >
          <div className="w-10 h-0.5 rounded-full bg-[var(--border-control)] group-hover:bg-[var(--text-accent)] transition-colors" />
        </div>
      )}

      {/* Bottom Timeline Dock */}
      {!isCompactLandscape && timelineSlot && !(tightViewport && mobilePaneMode === 'preview') && (
        <div
          hidden={portraitFocused}
          style={
            tightViewport && mobilePaneMode === 'timeline'
              ? undefined
              : { height: `${timelineHeightPx}px` }
          }
          className={
            tightViewport && mobilePaneMode === 'timeline'
              ? 'flex-1 min-h-0 flex flex-col'
              : 'shrink-0 min-h-0'
          }
        >
          {timelineSlot((tab) => {
            setActiveInspectorTab(tab);
            setInspectorOpen(true);
          })}
        </div>
      )}

      {/* Compact Studio Shortcut & Telemetry Bar (Desktop/Tablet) */}
      {!portraitFocused && !isCompactLandscape && <footer className="hidden md:flex h-[26px] border-t border-[var(--divider-subtle)] bg-[var(--bg-canvas)] px-3.5 items-center justify-between text-xs text-[var(--text-muted)] shrink-0 select-none">
        <div className="hidden min-w-0 items-center gap-3 truncate sm:flex">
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
        <div className="flex items-center gap-x-3 text-[11px] text-[var(--text-secondary)] shrink-0 tabular-nums">
          <span>Source {project.media.width} × {project.media.height}</span>
          <span title="1080p output size. Change resolution in Export.">1080p output {output.width} × {output.height}</span>
        </div>
      </footer>}
    </div>
      {exportModalSlot}
      {isWalkthroughOpen && (
        <Suspense fallback={null}>
          <QuickTourModal />
        </Suspense>
      )}
      {syncConflict && isSyncConflictModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="presentation"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setConfirmOverwriteConflict(false);
              setSyncConflictModalOpen(false);
            }
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="sync-conflict-title"
            data-testid="sync-conflict-dialog"
            className="w-full max-w-md rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-2xl space-y-4"
          >
            <div className="space-y-1.5">
              <h2 id="sync-conflict-title" className="text-base font-semibold text-[var(--text-primary)]">
                {syncConflict.reason === 'deleted-remotely'
                  ? 'Project removed in another tab'
                  : 'Newer edits saved in another tab'}
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {syncConflict.reason === 'deleted-remotely'
                  ? 'Another browser tab deleted this project from local storage. Automatic saving is paused so neither copy is changed silently.'
                  : 'Another browser tab saved a newer revision of this project while this tab was open. Automatic saving is paused so your edits and the newer saved revision are both protected.'}
              </p>
              {syncConflict.remoteProject && (
                <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                  Saved in other tab: {new Date(syncConflict.remoteProject.updatedAt).toLocaleTimeString()} · Current tab edits preserved in memory
                </p>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <Button
                variant="primary"
                size="md"
                data-testid="conflict-save-copy-btn"
                disabled={isResolvingConflict}
                onClick={() => {
                  setIsResolvingConflict(true);
                  setConfirmOverwriteConflict(false);
                  void saveConflictAsCopy().finally(() => setIsResolvingConflict(false));
                }}
              >
                Save my edits as a separate copy
              </Button>

              {syncConflict.reason === 'conflict' && syncConflict.remoteProject && (
                <Button
                  variant="secondary"
                  size="md"
                  data-testid="conflict-reload-btn"
                  disabled={isResolvingConflict}
                  onClick={() => {
                    setIsResolvingConflict(true);
                    setConfirmOverwriteConflict(false);
                    void reloadRemoteConflictVersion().finally(() => setIsResolvingConflict(false));
                  }}
                >
                  Reload latest saved version (discard unsaved tab edits)
                </Button>
              )}

              {!confirmOverwriteConflict ? (
                <Button
                  variant="ghost"
                  size="md"
                  data-testid="conflict-request-overwrite-btn"
                  disabled={isResolvingConflict}
                  onClick={() => setConfirmOverwriteConflict(true)}
                >
                  {syncConflict.reason === 'deleted-remotely'
                    ? 'Restore this project from current tab...'
                    : 'Replace newer version with current tab...'}
                </Button>
              ) : (
                <div className="rounded-[var(--radius-sm)] border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 p-3 space-y-2">
                  <p className="text-xs text-[var(--status-error-text)] font-medium">
                    Confirm overwriting the saved storage state with this tab&apos;s edits?
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="danger"
                      size="sm"
                      data-testid="conflict-confirm-overwrite-btn"
                      disabled={isResolvingConflict}
                      onClick={() => {
                        setIsResolvingConflict(true);
                        void overwriteWithLocalConflict().finally(() => {
                          setConfirmOverwriteConflict(false);
                          setIsResolvingConflict(false);
                        });
                      }}
                    >
                      Confirm Replace
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={isResolvingConflict}
                      onClick={() => setConfirmOverwriteConflict(false)}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between pt-1 border-t border-[var(--divider-subtle)]">
                {syncConflict.reason === 'deleted-remotely' ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    data-testid="conflict-discard-deleted-btn"
                    disabled={isResolvingConflict}
                    onClick={() => {
                      setConfirmOverwriteConflict(false);
                      discardRemoteDeletedProject();
                    }}
                  >
                    Discard &amp; return to Projects
                  </Button>
                ) : (
                  <span className="text-[11px] text-[var(--text-muted)]">Click Sync conflict anytime to resolve</span>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  data-testid="conflict-dismiss-btn"
                  onClick={() => {
                    setConfirmOverwriteConflict(false);
                    setSyncConflictModalOpen(false);
                  }}
                >
                  Keep editing first
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {paletteSlot?.(handleSaveArchive)}
      {pendingArchiveId === project.id && (
        <ArchiveDisclosureDialog
          open
          projectTitle={project.title}
          loading={isArchiving}
          onCancel={() => setPendingArchiveId(null)}
          onConfirm={() => void executeSaveArchive()}
        />
      )}

      {isAiModelsModalOpen && (
        <Suspense fallback={null}>
          <LocalAiModal
            open={isAiModelsModalOpen}
            onClose={() => setAiModelsModalOpen(false)}
          />
        </Suspense>
      )}
    </>
  );
}
