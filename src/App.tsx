import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from 'react';
import { useProjectStoreBase as useProjectStore } from './store/useProjectStoreBase';
import { useStagedPresetStore } from './store/useStagedPresetStore';
import { ToastContainer } from './components/common/ToastContainer';
import type { LibraryReturn } from './components/landing/ProjectLibrary';
import { LandingPage } from './components/landing/LandingPage';
import { getPendingSwUpdate, SW_UPDATE_EVENT } from './engine/storage/swUpdateEvents';

function lazyResilient<T extends ComponentType<any>>(
  loader: () => Promise<{ default: T }>,
  featureLabel: string,
  onFailure?: () => void
) {
  return lazy(async () => {
    try {
      return await loader();
    } catch {
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      useProjectStore
        .getState()
        .addToast(
          offline
            ? `${featureLabel} is unavailable offline until cached.`
            : `Failed to load ${featureLabel}. Please refresh and retry.`,
          'error'
        );
      onFailure?.();
      return { default: (() => null) as unknown as T };
    }
  });
}

const RecordingStudio = lazyResilient(
  () => import('./components/capture/RecordingStudio').then((m) => ({ default: m.RecordingStudio })),
  'Recording Studio',
  () => useProjectStore.getState().setView('landing')
);
const EditorWorkspace = lazyResilient(
  () => import('./components/editor/EditorWorkspace').then((m) => ({ default: m.EditorWorkspace })),
  'Studio Workspace',
  () => useProjectStore.getState().setView('landing')
);
const TimelineDock = lazyResilient(
  () => import('./components/timeline/TimelineDock').then((m) => ({ default: m.TimelineDock })),
  'Timeline'
);
const ExportModal = lazyResilient(
  () => import('./components/export/ExportModal').then((m) => ({ default: m.ExportModal })),
  'Export modal',
  () => useProjectStore.getState().setExportModalOpen(false)
);
const ShortcutsModal = lazyResilient(
  () => import('./components/common/ShortcutsModal').then((m) => ({ default: m.ShortcutsModal })),
  'Keyboard shortcuts',
  () => useProjectStore.getState().setShortcutsModalOpen(false)
);
const ExtensionModal = lazyResilient(
  () => import('./components/common/ExtensionModal').then((m) => ({ default: m.ExtensionModal })),
  'Cursor companions',
  () => useProjectStore.getState().setExtensionModalOpen(false)
);
const SupportModal = lazyResilient(
  () => import('./components/common/SupportModal').then((m) => ({ default: m.SupportModal })),
  'Support dialog',
  () => useProjectStore.getState().setSupportModalOpen(false)
);
const CommandPalette = lazyResilient(
  () => import('./components/common/CommandPalette').then((m) => ({ default: m.CommandPalette })),
  'Command palette',
  () => useProjectStore.getState().setCommandPaletteOpen(false)
);
const ThumbnailStudioModal = lazyResilient(
  () =>
    import('./components/export/ThumbnailStudioModal').then((m) => ({
      default: m.ThumbnailStudioModal,
    })),
  'Thumbnail Studio',
  () => useProjectStore.getState().setThumbnailModalOpen(false)
);
const EditorKeyboardShortcuts = lazy(() =>
  import('./hooks/EditorKeyboardShortcuts').then((m) => ({
    default: m.EditorKeyboardShortcuts,
  }))
);
const PwaUpdateToast = lazy(() =>
  import('./components/common/PwaUpdateToast').then((m) => ({
    default: m.PwaUpdateToast,
  }))
);
const DesignSystemPage = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/DesignSystemPage').then((m) => ({
        default: m.DesignSystemPage,
      }))
    )
  : null;

function StudioFallback() {
  return (
    <div className="min-h-screen bg-[#09090B] flex items-center justify-center text-xs text-zinc-400">
      Loading studio workspace...
    </div>
  );
}

const isKnownAppPath = (pathname: string) =>
  pathname === '/' || pathname === '/index.html';

export function App() {
  const libraryReturn = useRef<LibraryReturn | null>(null);
  const [unknownPath, setUnknownPath] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return isKnownAppPath(window.location.pathname) ? null : window.location.pathname;
  });

  const isDevDesignSystem =
    import.meta.env.DEV &&
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).has('design-system');

  const view = useProjectStore((s) => s.view);
  const isExportModalOpen = useProjectStore((s) => s.isExportModalOpen);
  const isShortcutsModalOpen = useProjectStore((s) => s.isShortcutsModalOpen);
  const isExtensionModalOpen = useProjectStore((s) => s.isExtensionModalOpen);
  const isSupportModalOpen = useProjectStore((s) => s.isSupportModalOpen);
  const isCommandPaletteOpen = useProjectStore((s) => s.isCommandPaletteOpen);
  const isThumbnailModalOpen = useProjectStore((s) => s.isThumbnailModalOpen);
  const [waitingSw, setWaitingSw] = useState<ServiceWorker | null>(() => getPendingSwUpdate());

  useEffect(() => {
    const onWaiting = (ev: Event) => {
      const worker = (ev as CustomEvent<ServiceWorker | null>).detail;
      if (worker) setWaitingSw(worker);
    };
    window.addEventListener(SW_UPDATE_EVENT, onWaiting);
    setWaitingSw(getPendingSwUpdate());
    return () => window.removeEventListener(SW_UPDATE_EVENT, onWaiting);
  }, []);

  useEffect(() => {
    const h = window.location.hostname;
    const isPreviewHost = h.endsWith('.workers.dev') || h.endsWith('.pages.dev');
    if (view === 'landing' && !unknownPath && !isPreviewHost) return;
    if (unknownPath) {
      document.title = 'Page not found — Framely';
    }
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = isPreviewHost ? 'noindex, nofollow' : 'noindex';
    document.head.appendChild(meta);
    return () => {
      meta.remove();
      if (unknownPath) {
        document.title = 'Framely — Free Browser Screen Recorder & Video Editor';
      }
    };
  }, [unknownPath, view]);

  useEffect(() => {
    const applyHashPreset = async () => {
      const hash = window.location.hash;
      if (!hash || !hash.startsWith('#preset=')) return;
      const { decodePresetFromHash, sharedPresetToBrandPreset } = await import(
        './engine/presets/presetUrlCodec'
      );
      const decoded = decodePresetFromHash(hash);
      if (!decoded) return;

      useStagedPresetStore.getState().setStagedSharedPreset(decoded);
      void import('./store/usePresetsStore')
        .then(({ usePresetsStore }) =>
          usePresetsStore
            .getState()
            .importPresetJson(JSON.stringify(sharedPresetToBrandPreset(decoded)))
        )
        .catch(() => {});

      useProjectStore
        .getState()
        .addToast(
          `Loaded shared preset: "${decoded.name}" — start recording or open Demo to apply`,
          'success'
        );

      try {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } catch {
        // Ignore history restriction errors
      }
    };

    void applyHashPreset();
    const onHashChange = () => {
      void applyHashPreset();
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  if (isDevDesignSystem && DesignSystemPage) {
    return (
      <Suspense fallback={<StudioFallback />}>
        <DesignSystemPage />
      </Suspense>
    );
  }

  if (unknownPath) {
    return (
      <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center px-6 py-16">
        <div className="max-w-md w-full space-y-5 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-7">
          <div className="space-y-2">
            <p className="text-xs font-medium text-[var(--text-accent)]">404 &middot; Route not found</p>
            <h1 className="text-2xl font-medium tracking-tight">This page does not exist.</h1>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              The path <code className="text-[var(--text-primary)]">{unknownPath}</code> is not part of
              Framely. Return to the recorder and editor, or open the documentation.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                window.history.replaceState(null, '', '/');
                setUnknownPath(null);
              }}
              className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--action-primary)] px-4 text-sm font-medium text-white hover:bg-[var(--action-primary-hover)]"
            >
              Go to Framely
            </a>
            <a
              href="/docs/"
              className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-elevated)] px-4 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              Documentation
            </a>
          </div>
        </div>
      </main>
    );
  }

  return (
    <div className={`bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col ${view === 'editor' ? 'h-dvh overflow-hidden' : 'min-h-screen'}`}>
      {waitingSw && (
        <Suspense fallback={null}>
          <PwaUpdateToast initialWorker={waitingSw} />
        </Suspense>
      )}
      {view === 'editor' && (
        <Suspense fallback={null}>
          <EditorKeyboardShortcuts />
        </Suspense>
      )}
      {view === 'landing' && <LandingPage libraryReturn={libraryReturn} />}
      <Suspense fallback={<StudioFallback />}>
        {(view === 'recording-setup' || view === 'recording') && <RecordingStudio />}
        {view === 'editor' && (
          <EditorWorkspace
            timelineSlot={(openTool) => <TimelineDock onOpenTool={openTool} />}
            paletteSlot={(onSaveArchive) => isCommandPaletteOpen && (
              <Suspense fallback={null}>
                <CommandPalette onSaveArchive={onSaveArchive} />
              </Suspense>
            )}
            exportModalSlot={
              isExportModalOpen ? (
                <Suspense fallback={null}>
                  <ExportModal />
                </Suspense>
              ) : null
            }
          />
        )}
      </Suspense>
      {isShortcutsModalOpen && (
        <Suspense fallback={null}>
          <ShortcutsModal />
        </Suspense>
      )}
      {isExtensionModalOpen && (
        <Suspense fallback={null}>
          <ExtensionModal />
        </Suspense>
      )}
      {isSupportModalOpen && (
        <Suspense fallback={null}>
          <SupportModal />
        </Suspense>
      )}
      {view === 'editor' && isThumbnailModalOpen && (
        <Suspense fallback={null}>
          <ThumbnailStudioModal />
        </Suspense>
      )}
      <ToastContainer />
    </div>
  );
}
