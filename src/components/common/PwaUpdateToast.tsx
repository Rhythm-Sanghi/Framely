import { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { SW_UPDATE_EVENT } from '../../engine/storage/swUpdateEvents';
import {
  checkSwUpdateSafety,
  getLocalSwUpdateBlockReason,
} from '../../engine/storage/swUpdateLifecycle';
import { useProjectStoreBase as useProjectStore } from '../../store/useProjectStoreBase';

export { SW_UPDATE_EVENT };

export function PwaUpdateToast({ initialWorker = null }: { initialWorker?: ServiceWorker | null }) {
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(initialWorker);
  const [dismissed, setDismissed] = useState(false);
  const [applying, setApplying] = useState(false);
  const [blockReasonOverride, setBlockReasonOverride] = useState<string | null>(null);
  const view = useProjectStore((s) => s.view);
  const isDemo = useProjectStore((s) => s.isDemo);
  const isExportModalOpen = useProjectStore((s) => s.isExportModalOpen);
  const activeOperations = useProjectStore((s) => s.activeOperations);
  const saveStatus = useProjectStore((s) => s.saveStatus);

  useEffect(() => {
    if (initialWorker) {
      setWaitingWorker(initialWorker);
      setDismissed(false);
    }
  }, [initialWorker]);

  useEffect(() => {
    const onWaiting = (ev: Event) => {
      const worker = (ev as CustomEvent<ServiceWorker | null>).detail;
      if (worker) {
        setWaitingWorker(worker);
        setDismissed(false);
        setBlockReasonOverride(null);
      }
    };
    window.addEventListener(SW_UPDATE_EVENT, onWaiting);
    return () => window.removeEventListener(SW_UPDATE_EVENT, onWaiting);
  }, []);

  // Re-evaluate local block state reactively when busy flags change
  const localBlockReason = getLocalSwUpdateBlockReason();

  useEffect(() => {
    if (!localBlockReason) {
      setBlockReasonOverride(null);
    }
  }, [localBlockReason, view, isDemo, isExportModalOpen, activeOperations, saveStatus]);

  if (!waitingWorker || dismissed) return null;

  const displayedBlockReason = localBlockReason ?? blockReasonOverride;
  const isBlocked = Boolean(localBlockReason);
  const inFlowOnPhone = view === 'landing' || view === 'editor';

  const handleUpdateAndReload = async () => {
    if (isBlocked || applying) return;
    setApplying(true);
    setBlockReasonOverride(null);
    try {
      if (useProjectStore.getState().view === 'editor') {
        const flushed = await useProjectStore.getState().flushPendingSave();
        if (!flushed) {
          setBlockReasonOverride('Could not save the project. Retry saving before reloading.');
          return;
        }
      }
      const safety = await checkSwUpdateSafety();
      if (!safety.safe) {
        setBlockReasonOverride(safety.reason);
        return;
      }
      navigator.serviceWorker?.addEventListener(
        'controllerchange',
        () => window.location.reload(),
        { once: true }
      );
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      data-testid="pwa-update-toast"
      style={{ boxShadow: 'var(--shadow-dialog)' }}
      className={`z-50 rounded-[var(--radius-md)] bg-[var(--bg-panel)] border border-[var(--action-primary)]/45 px-3 sm:px-3.5 py-2 sm:py-2.5 flex items-center gap-2 sm:gap-3 text-xs ${
        inFlowOnPhone
          ? 'relative shrink-0 mx-3 my-2 sm:fixed sm:bottom-4 sm:right-4 sm:m-0 sm:max-w-xs'
          : 'fixed bottom-4 right-4 max-w-[calc(100%-2rem)] sm:max-w-xs'
      }`}
    >
      <div className="flex-1 min-w-0">
        <p className="font-medium text-[var(--text-primary)]">New version of Framely is ready</p>
        <p className="text-[11px] text-[var(--text-secondary)]">
          {displayedBlockReason || 'Reload to apply the latest offline Studio update.'}
        </p>
      </div>
      <button
        type="button"
        disabled={isBlocked || applying}
        onClick={() => void handleUpdateAndReload()}
        className="min-h-11 sm:min-h-0 px-2.5 py-1.5 rounded-[var(--radius-xs)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] disabled:bg-[var(--bg-canvas)] disabled:text-[var(--text-muted)] text-white font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:cursor-not-allowed transition-colors"
      >
        <RefreshCw className="w-3 h-3" />
        Update &amp; Reload
      </button>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="size-11 sm:size-auto shrink-0 inline-grid place-items-center p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
        aria-label="Dismiss update notification"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
