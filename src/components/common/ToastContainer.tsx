import { CheckCircle2, Info, AlertCircle, X } from 'lucide-react';
import { useProjectStoreBase as useProjectStore } from '../../store/useProjectStoreBase';

export function ToastContainer() {
  const toasts = useProjectStore((s) => s.toasts);
  const view = useProjectStore((s) => s.view);
  const removeToast = useProjectStore((s) => s.removeToast);

  if (toasts.length === 0) return null;

  const isEditor = view === 'editor';

  return (
    <div
      data-testid="toast-container"
      className={
        isEditor
          ? 'fixed top-[98px] left-1/2 -translate-x-1/2 md:top-[50px] md:left-auto md:right-4 md:translate-x-0 z-50 flex flex-col items-center md:items-end gap-1.5 w-[min(calc(100vw-1.5rem),24rem)] pointer-events-none'
          : view === 'recording'
            ? 'fixed top-4 right-4 z-50 flex flex-col items-end gap-2 w-[min(calc(100vw-2rem),24rem)] max-h-[35dvh] overflow-y-auto pointer-events-none'
            : 'fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2 w-[min(calc(100vw-2rem),24rem)] pointer-events-none'
      }
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.type === 'error' ? 'alert' : 'status'}
          aria-live={toast.type === 'error' ? 'assertive' : 'polite'}
          className="pointer-events-auto w-full sm:w-auto sm:min-w-[240px] max-w-full flex items-center gap-2.5 px-3 py-2 rounded-[var(--radius-md)] bg-[var(--bg-elevated)]/95 backdrop-blur-sm border border-[var(--border-default)] shadow-[var(--shadow-menu)] text-[13px] leading-snug text-[var(--text-primary)]"
        >
          {toast.type === 'success' && (
            <CheckCircle2 className="w-4 h-4 text-[var(--status-success-text)] shrink-0" aria-hidden="true" />
          )}
          {toast.type === 'error' && (
            <AlertCircle className="w-4 h-4 text-[var(--status-error-text)] shrink-0" aria-hidden="true" />
          )}
          {toast.type === 'info' && (
            <Info className="w-4 h-4 text-[var(--text-accent)] shrink-0" aria-hidden="true" />
          )}
          <span className="flex-1 min-w-0 break-words">{toast.message}</span>
          {(toast.count ?? 1) > 1 && (
            <span className="shrink-0 rounded-[var(--radius-pill)] bg-[var(--bg-interactive)] border border-[var(--border-subtle)] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-secondary)]">
              ×{toast.count}
            </span>
          )}
          <button
            type="button"
            onClick={() => removeToast(toast.id)}
            className="shrink-0 min-w-7 min-h-7 inline-flex items-center justify-center rounded-[var(--radius-xs)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors duration-[var(--dur-hover)] cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
