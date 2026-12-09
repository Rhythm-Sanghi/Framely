import { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { useProjectStore } from '../../store/useProjectStore';

export const SW_UPDATE_EVENT = 'framely:sw-update-ready';

export function PwaUpdateToast() {
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const view = useProjectStore((s) => s.view);
  const isExportModalOpen = useProjectStore((s) => s.isExportModalOpen);

  useEffect(() => {
    const onWaiting = (ev: Event) => {
      const worker = (ev as CustomEvent<ServiceWorker | null>).detail;
      if (worker) {
        setWaitingWorker(worker);
        setDismissed(false);
      }
    };
    window.addEventListener(SW_UPDATE_EVENT, onWaiting);
    return () => window.removeEventListener(SW_UPDATE_EVENT, onWaiting);
  }, []);

  if (!waitingWorker || dismissed) return null;

  const isBusy = view === 'recording' || isExportModalOpen;

  const handleUpdateAndReload = () => {
    if (isBusy) return;
    const onControllerChange = () => {
      window.location.reload();
    };
    navigator.serviceWorker?.addEventListener('controllerchange', onControllerChange, {
      once: true,
    });
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  };

  return (
    <div
      data-testid="pwa-update-toast"
      style={{ boxShadow: 'var(--shadow-dialog)' }}
      className="fixed bottom-4 right-4 z-50 max-w-xs rounded-[var(--radius-md)] bg-[var(--bg-panel)] border border-[var(--action-primary)]/45 px-3.5 py-2.5 flex items-center gap-3 text-xs"
    >
      <div className="flex-1 min-w-0">
        <p className="font-medium text-[var(--text-primary)]">New version of Framely is ready</p>
        <p className="text-[11px] text-[var(--text-secondary)]">
          {isBusy
            ? 'Finish recording or export before reloading.'
            : 'Reload safely to apply the latest offline studio update.'}
        </p>
      </div>
      <button
        type="button"
        disabled={isBusy}
        onClick={handleUpdateAndReload}
        className="px-2.5 py-1.5 rounded-[var(--radius-xs)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] disabled:bg-[var(--bg-canvas)] disabled:text-[var(--text-muted)] text-white font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:cursor-not-allowed transition-colors"
      >
        <RefreshCw className="w-3 h-3" />
        Update &amp; Reload
      </button>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
        aria-label="Dismiss update notification"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
