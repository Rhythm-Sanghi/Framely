import { Trash2, History } from 'lucide-react';
import type { ExportHistoryEntry } from '../../engine/export/exportHistory';

interface ExportHistoryPanelProps {
  entries: ExportHistoryEntry[];
  onRemoveEntry: (id: string) => void;
  onClearAll: () => void;
}

function formatHistoryBytes(bytes: number): string {
  if (bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ExportHistoryPanel({
  entries,
  onRemoveEntry,
  onClearAll,
}: ExportHistoryPanelProps) {
  if (entries.length === 0) {
    return (
      <p className="text-[11px] text-[var(--text-muted)] py-1">
        No local exports recorded yet. Completed exports appear here with file details; large video
        binaries are not duplicated on disk after you close the export window.
      </p>
    );
  }

  return (
    <div className="space-y-2 text-xs" data-testid="export-history-panel">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
          <History className="w-3.5 h-3.5 text-[var(--text-accent)]" />
          Metadata log only — re-export if a previous session file is needed again
        </span>
        <button
          type="button"
          data-testid="clear-export-history-btn"
          onClick={onClearAll}
          className="px-2 py-1 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] cursor-pointer shrink-0"
        >
          Clear History
        </button>
      </div>
      <ul className="space-y-1.5 max-h-44 overflow-y-auto">
        {entries.map((entry) => (
          <li
            key={entry.id}
            className="p-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
          >
            <div className="min-w-0 flex-1">
              <p className="font-medium text-[var(--text-primary)] truncate">{entry.filename}</p>
              <p className="text-[10px] text-[var(--text-secondary)] tabular-nums truncate">
                {entry.format.toUpperCase()}
                {entry.resolution ? ` · ${entry.resolution}` : ''}
                {entry.fps ? ` · ${entry.fps} fps` : ''}
                {entry.rangeLabel ? ` · ${entry.rangeLabel}` : ''} · {formatHistoryBytes(entry.fileSizeBytes)} ·{' '}
                <span
                  className={
                    entry.status === 'completed'
                      ? 'text-[var(--status-success-text)]'
                      : entry.status === 'failed'
                      ? 'text-[var(--status-danger-text)]'
                      : 'text-[var(--text-muted)]'
                  }
                >
                  {entry.status}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => onRemoveEntry(entry.id)}
              aria-label={`Delete history entry ${entry.filename}`}
              className="size-7 inline-grid place-items-center rounded text-[var(--text-secondary)] hover:text-[var(--status-danger-text)] hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
