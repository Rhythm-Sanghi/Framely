import { lazy, Suspense, useEffect, type ComponentType } from 'react';
import { usePresetsStore } from './store/usePresetsStore';
import { useProjectStore } from './store/useProjectStore';
import { ToastContainer } from './components/common/ToastContainer';
import { PwaUpdateToast } from './components/common/PwaUpdateToast';
import { LandingPage } from './components/landing/LandingPage';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';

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

export function App() {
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
  useKeyboardShortcuts();

  useEffect(() => {
    const applyHashPreset = async () => {
      const hash = window.location.hash;
      if (!hash || !hash.startsWith('#preset=')) return;
      const { decodePresetFromHash, sharedPresetToBrandPreset } = await import(
        './engine/presets/presetUrlCodec'
      );
      const decoded = decodePresetFromHash(hash);
      if (!decoded) return;

      usePresetsStore.getState().setStagedSharedPreset(decoded);
      void usePresetsStore
        .getState()
        .importPresetJson(JSON.stringify(sharedPresetToBrandPreset(decoded)))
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

  return (
    <div className={`bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col ${view === 'editor' ? 'h-dvh overflow-hidden' : 'min-h-screen'}`}>
      <PwaUpdateToast />
      {view === 'landing' && <LandingPage />}
      <Suspense fallback={<StudioFallback />}>
        {(view === 'recording-setup' || view === 'recording') && <RecordingStudio />}
        {view === 'editor' && (
          <EditorWorkspace
            timelineSlot={(openTool) => <TimelineDock onOpenTool={openTool} />}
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
      {view === 'editor' && isCommandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette />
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
