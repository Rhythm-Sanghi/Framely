import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  CircleDot,
  Info,
  X,
} from 'lucide-react';
import { Button } from './Button';

export function Progress({
  value,
  label,
}: {
  value: number;
  label?: string;
}) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className="space-y-1.5">
      {label && (
        <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
          <span>{label}</span>
          <span className="font-mono tabular-nums text-[var(--text-primary)]">{Math.round(pct)}%</span>
        </div>
      )}
      <div
        role="progressbar"
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-2 rounded-[var(--radius-pill)] bg-[var(--bg-interactive)] overflow-hidden"
      >
        <div
          className="h-full bg-[var(--action-primary)] transition-[width] duration-[var(--dur-menu)] ease-[var(--ease-standard)]"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export type StatusTone = 'info' | 'success' | 'warning' | 'error' | 'recording';

const STATUS_STYLE: Record<StatusTone, { icon: React.ReactNode; textClass: string; borderClass: string }> = {
  info: {
    icon: <Info className="w-3.5 h-3.5 shrink-0" />,
    textClass: 'text-[var(--text-accent)]',
    borderClass: 'border-[var(--border-subtle)] bg-[var(--bg-panel)]',
  },
  success: {
    icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />,
    textClass: 'text-[var(--status-success-text)]',
    borderClass: 'border-[var(--status-success)]/35 bg-[var(--status-success)]/10',
  },
  warning: {
    icon: <AlertTriangle className="w-3.5 h-3.5 shrink-0" />,
    textClass: 'text-[var(--status-warning-text)]',
    borderClass: 'border-[var(--status-warning)]/35 bg-[var(--status-warning)]/10',
  },
  error: {
    icon: <AlertCircle className="w-3.5 h-3.5 shrink-0" />,
    textClass: 'text-[var(--status-error-text)]',
    borderClass: 'border-[var(--status-error)]/35 bg-[var(--status-error)]/10',
  },
  recording: {
    icon: <CircleDot className="w-3.5 h-3.5 shrink-0 text-[var(--status-recording-dot)]" />,
    textClass: 'text-[var(--text-primary)]',
    borderClass: 'border-[var(--status-recording-dot)]/45 bg-[var(--status-recording)]/20',
  },
};

export function StatusIndicator({
  tone = 'info',
  label,
}: {
  tone?: StatusTone;
  label: string;
}) {
  const s = STATUS_STYLE[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-sm)] border text-xs font-medium ${s.borderClass} ${s.textClass}`}
    >
      {s.icon}
      <span>{label}</span>
    </span>
  );
}

export function Toast({
  tone = 'info',
  message,
  onDismiss,
}: {
  tone?: StatusTone;
  message: string;
  onDismiss?: () => void;
}) {
  const s = STATUS_STYLE[tone];
  return (
    <div
      role="status"
      style={{ boxShadow: 'var(--shadow-menu)' }}
      className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-[var(--radius-md)] border text-[13px] ${s.borderClass} ${s.textClass}`}
    >
      {s.icon}
      <span className="flex-1 text-[var(--text-primary)]">{message}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon?: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-8 text-center space-y-2.5">
      {icon && (
        <div className="mx-auto w-9 h-9 rounded-[var(--radius-md)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)]">
          {icon}
        </div>
      )}
      <h3 className="text-sm font-medium text-[var(--text-primary)]">{title}</h3>
      <p className="text-xs text-[var(--text-secondary)] max-w-sm mx-auto leading-relaxed">
        {description}
      </p>
      {actionLabel && onAction && (
        <div className="pt-1">
          <Button variant="primary" size="md" onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      )}
    </div>
  );
}

export function ErrorState({
  title,
  description,
  retryLabel = 'Try Again',
  onRetry,
}: {
  title: string;
  description: string;
  retryLabel?: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-[var(--radius-lg)] border border-[var(--status-error)]/40 bg-[var(--status-error)]/8 p-5 space-y-3"
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-[var(--status-error-text)] shrink-0 mt-0.5" />
        <div className="space-y-1">
          <h3 className="text-sm font-medium text-[var(--text-primary)]">{title}</h3>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{description}</p>
        </div>
      </div>
      {onRetry && (
        <div>
          <Button variant="secondary" size="sm" onClick={onRetry}>
            {retryLabel}
          </Button>
        </div>
      )}
    </div>
  );
}

export function Skeleton({ className = 'h-4 w-full' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`rounded-[var(--radius-xs)] bg-[var(--bg-interactive)] animate-pulse ${className}`}
    />
  );
}
