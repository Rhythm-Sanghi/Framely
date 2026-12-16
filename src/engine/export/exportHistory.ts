export interface ExportHistoryEntry {
  id: string;
  projectId: string;
  projectTitle: string;
  filename: string;
  format: string;
  resolution?: string;
  fps?: number;
  durationMs: number;
  fileSizeBytes: number;
  status: 'completed' | 'failed' | 'cancelled';
  rangeLabel?: string;
  completedAt: number;
}

const EXPORT_HISTORY_KEY = 'framely_export_history_v1';
const MAX_HISTORY_ENTRIES = 30;

function sanitizeHistoryEntry(raw: unknown): ExportHistoryEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' ? r.id.slice(0, 64) : '';
  const projectId = typeof r.projectId === 'string' ? r.projectId.slice(0, 64) : '';
  const filename = typeof r.filename === 'string' ? r.filename.slice(0, 128) : '';
  const format = typeof r.format === 'string' ? r.format.slice(0, 24) : '';
  if (!id || !filename || !format) return null;

  const status =
    r.status === 'completed' || r.status === 'failed' || r.status === 'cancelled'
      ? r.status
      : 'completed';

  return {
    id,
    projectId,
    projectTitle: typeof r.projectTitle === 'string' ? r.projectTitle.slice(0, 80) : 'Untitled',
    filename,
    format,
    ...(typeof r.resolution === 'string' ? { resolution: r.resolution.slice(0, 24) } : {}),
    ...(typeof r.fps === 'number' && Number.isFinite(r.fps) ? { fps: r.fps } : {}),
    durationMs: typeof r.durationMs === 'number' && Number.isFinite(r.durationMs) ? Math.max(0, r.durationMs) : 0,
    fileSizeBytes:
      typeof r.fileSizeBytes === 'number' && Number.isFinite(r.fileSizeBytes)
        ? Math.max(0, r.fileSizeBytes)
        : 0,
    status,
    ...(typeof r.rangeLabel === 'string' ? { rangeLabel: r.rangeLabel.slice(0, 48) } : {}),
    completedAt:
      typeof r.completedAt === 'number' && Number.isFinite(r.completedAt)
        ? r.completedAt
        : Date.now(),
  };
}

export function loadExportHistory(): ExportHistoryEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(EXPORT_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeHistoryEntry)
      .filter((entry): entry is ExportHistoryEntry => entry !== null)
      .slice(0, MAX_HISTORY_ENTRIES);
  } catch {
    return [];
  }
}

export function appendExportHistoryEntry(entry: ExportHistoryEntry): ExportHistoryEntry[] {
  const existing = loadExportHistory().filter((e) => e.id !== entry.id);
  const next = [entry, ...existing].slice(0, MAX_HISTORY_ENTRIES);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(EXPORT_HISTORY_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota / privacy mode storage restrictions
    }
  }
  return next;
}

export function removeExportHistoryEntry(id: string): ExportHistoryEntry[] {
  const next = loadExportHistory().filter((e) => e.id !== id);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(EXPORT_HISTORY_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  }
  return next;
}

export function clearExportHistory(): ExportHistoryEntry[] {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(EXPORT_HISTORY_KEY);
    } catch {
      // Ignore
    }
  }
  return [];
}
