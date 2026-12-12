import { lazy, Suspense, useEffect } from 'react';
import {
  decodePresetFromHash,
  sharedPresetToBrandPreset,
} from './engine/presets/presetUrlCodec';
import { usePresetsStore } from './store/usePresetsStore';
import { useProjectStore } from './store/useProjectStore';
import { ToastContainer } from './components/common/ToastContainer';
import { PwaUpdateToast } from './components/common/PwaUpdateToast';
import { ShortcutsModal } from './components/common/ShortcutsModal';
import { ExtensionModal } from './components/common/ExtensionModal';
import { SupportModal } from './components/common/SupportModal';
import { LandingPage } from './components/landing/LandingPage';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';

const RecordingStudio = lazy(() =>
  import('./components/capture/RecordingStudio').then((m) => ({ default: m.RecordingStudio }))
);
const EditorWorkspace = lazy(() =>
  import('./components/editor/EditorWorkspace').then((m) => ({ default: m.EditorWorkspace }))
);
const TimelineDock = lazy(() =>
  import('./components/timeline/TimelineDock').then((m) => ({ default: m.TimelineDock }))
);
const ExportModal = lazy(() =>
  import('./components/export/ExportModal').then((m) => ({ default: m.ExportModal }))
);
const CommandPalette = lazy(() =>
  import('./components/common/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const ThumbnailStudioModal = lazy(() =>
  import('./components/export/ThumbnailStudioModal').then((m) => ({
    default: m.ThumbnailStudioModal,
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

export function App() {
  const isDevDesignSystem =
    import.meta.env.DEV &&
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).has('design-system');

  const view = useProjectStore((s) => s.view);
  const isCommandPaletteOpen = useProjectStore((s) => s.isCommandPaletteOpen);
  const isThumbnailModalOpen = useProjectStore((s) => s.isThumbnailModalOpen);
  useKeyboardShortcuts();

  useEffect(() => {
    const applyHashPreset = () => {
      const hash = window.location.hash;
      if (!hash || !hash.startsWith('#preset=')) return;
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

    applyHashPreset();
    window.addEventListener('hashchange', applyHashPreset);
    return () => window.removeEventListener('hashchange', applyHashPreset);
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
            exportModalSlot={<ExportModal />}
          />
        )}
      </Suspense>
      <ShortcutsModal />
      <ExtensionModal />
      <SupportModal />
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
