import { CheckCircle2, Info, AlertCircle, X } from 'lucide-react';
import { useProjectStoreBase as useProjectStore } from '../../store/useProjectStoreBase';

export function ToastContainer() {
  const toasts = useProjectStore((s) => s.toasts);
  const removeToast = useProjectStore((s) => s.removeToast);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center gap-2 max-w-md w-[calc(100vw-2rem)] sm:w-auto pointer-events-none">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="pointer-events-auto flex items-center gap-2.5 px-3.5 py-2.5 rounded-[var(--radius-md)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-[var(--shadow-menu)] text-[13px] text-[var(--text-primary)]"
        >
          {toast.type === 'success' && (
            <CheckCircle2 className="w-4 h-4 text-[var(--status-success-text)] shrink-0" />
          )}
          {toast.type === 'error' && (
            <AlertCircle className="w-4 h-4 text-[var(--status-error-text)] shrink-0" />
          )}
          {toast.type === 'info' && (
            <Info className="w-4 h-4 text-[var(--text-accent)] shrink-0" />
          )}
          <span className="flex-1">{toast.message}</span>
          <button
            onClick={() => removeToast(toast.id)}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors duration-[var(--dur-hover)] cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
