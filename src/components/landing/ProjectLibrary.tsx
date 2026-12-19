import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Clock,
  Copy,
  Film,
  FolderOpen,
  HardDrive,
  Pencil,
  Pin,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import {
  countSharedMediaReferences,
  OPFS_EXPORT_NAME,
  loadMediaBlob,
  type OrphanedRecordingSession,
  type StorageBreakdownReport,
} from '../../db/database';
import { getEditedDurationMs } from '../../store/useProjectStoreBase';
import type { Project } from '../../types/project';
import {
  projectHasPrivacyOverlays,
  UNREDACTED_ARCHIVE_WARNING,
} from '../../engine/storage/privacyArchiveHelpers';
import {
  clearAiModelCache,
  getAiModelCacheSummary,
  type AiModelCacheSummary,
} from '../../engine/storage/aiModelCache';
import {
  describeStoragePersistence,
  getStoragePersistenceStatus,
  requestPersistentStorageOnce,
  type StoragePersistenceStatus,
} from '../../engine/storage/storagePersistence';
import { Button, Dialog, EmptyState, ErrorState, IconButton, Skeleton } from '../ui';

const thumbnailCache = new Map<string, string>();

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatStorageSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(0, bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function ProjectThumbnail({
  blobId,
  title,
}: {
  blobId: string;
  title: string;
}) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(() =>
    thumbnailCache.get(blobId) ?? null
  );

  const [loading, setLoading] = useState(!thumbUrl);

  useEffect(() => {
    if (thumbnailCache.has(blobId)) {
      setThumbUrl(thumbnailCache.get(blobId) ?? null);
      setLoading(false);
      return;
    }
    setThumbUrl(null);
    setLoading(true);
    let cancelled = false;
    let objectUrl: string | null = null;
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';

    const extract = async () => {
      try {
        const rec = await loadMediaBlob(blobId);
        if (!rec || cancelled) return;
        objectUrl = URL.createObjectURL(rec.blob);
        await new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(() => reject(new Error('Thumbnail decode timed out')), 2200);
          video.onloadeddata = () => {
            window.clearTimeout(timer);
            resolve();
          };
          video.onerror = () => {
            window.clearTimeout(timer);
            reject(new Error('Decode error'));
          };
          video.src = objectUrl as string;
        });
        if (cancelled) return;

        const targetSec =
          Number.isFinite(video.duration) && video.duration > 1.2
            ? Math.min(1.0, video.duration * 0.2)
            : 0.05;
        if (Math.abs(video.currentTime - targetSec) > 0.02) {
          await new Promise<void>((resolve) => {
            video.onseeked = () => resolve();
            window.setTimeout(resolve, 450);
            video.currentTime = targetSec;
          });
        }
        if (cancelled || video.videoWidth <= 0 || video.videoHeight <= 0) return;

        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 180;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
        const dw = video.videoWidth * scale;
        const dh = video.videoHeight * scale;
        ctx.fillStyle = '#09090B';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(video, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);

        const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        if (thumbnailCache.size >= 24) {
          const oldest = thumbnailCache.keys().next().value;
          if (oldest) thumbnailCache.delete(oldest);
        }
        thumbnailCache.set(blobId, dataUrl);
        if (!cancelled) setThumbUrl(dataUrl);
      } catch {
        // Fallback placeholder shown below
      } finally {
        if (!cancelled) setLoading(false);
        video.removeAttribute('src');
        video.load();
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      }
    };

    void extract();
    return () => {
      cancelled = true;
    };
  }, [blobId]);

  if (thumbUrl) {
    return (
      <img
        src={thumbUrl}
        alt={`${title} frame preview`}
        className="w-full h-full object-cover block"
      />
    );
  }

  return (
    <div aria-busy={loading} className="w-full h-full bg-[var(--bg-stage)] flex flex-col items-center justify-center gap-1.5 text-[var(--text-muted)]">
      <Film className="w-5 h-5 opacity-60" strokeWidth={1.5} />
      <span className="text-xs">{loading ? 'Loading preview…' : 'Preview unavailable'}</span>
    </div>
  );
}

export type ProjectSortMode = 'updated' | 'created' | 'opened' | 'name';

export interface ProjectLibraryProps {
  projects: Project[];
  isLoading: boolean;
  loadError: string | null;
  orphanedSessions: OrphanedRecordingSession[];
  isRecovering: boolean;
  storageInfo: { usageBytes: number; quotaBytes: number | null } | null;
  storageBreakdown: StorageBreakdownReport | null;
  supportsDisplayCapture: boolean;
  onRetryLoad: () => void;
  onStartRecording: () => void;
  onImportClick: () => void;
  onLaunchDemo: () => void;
  onOpenProject: (project: Project) => void;
  onRenameProject: (project: Project, nextTitle: string) => Promise<void>;
  onDuplicateProject: (e: React.MouseEvent, project: Project) => Promise<void>;
  onTogglePinProject: (e: React.MouseEvent, project: Project) => Promise<void>;
  onExportArchive: (e: React.MouseEvent, project: Project) => void;
  onDeleteProject: (project: Project) => Promise<void>;
  onRecoverSession: (sessionId: string) => void;
  onDiscardSession: (sessionId: string) => void;
  onCleanupOrphans: () => void;
}

export function ProjectLibrary({
  projects,
  isLoading,
  loadError,
  orphanedSessions,
  isRecovering,
  storageInfo,
  storageBreakdown,
  supportsDisplayCapture,
  onRetryLoad,
  onStartRecording,
  onImportClick,
  onLaunchDemo,
  onOpenProject,
  onRenameProject,
  onDuplicateProject,
  onTogglePinProject,
  onExportArchive,
  onDeleteProject,
  onRecoverSession,
  onDiscardSession,
  onCleanupOrphans,
}: ProjectLibraryProps) {
  const [showStorageTools, setShowStorageTools] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<ProjectSortMode>('updated');
  const [opfsSummary, setOpfsSummary] = useState<{ count: number; bytes: number } | null>(null);
  const [persistenceStatus, setPersistenceStatus] = useState<StoragePersistenceStatus | null>(null);
  const [isRequestingPersist, setIsRequestingPersist] = useState(false);
  const [aiCacheSummary, setAiCacheSummary] = useState<AiModelCacheSummary | null>(null);
  const [isClearingAiCache, setIsClearingAiCache] = useState(false);
  const [deleteCandidate, setDeleteCandidate] = useState<{
    project: Project;
    exclusiveBlobCount: number;
    sharedBlobCount: number;
    exclusiveBytes: number;
  } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    if (!showStorageTools) return;
    let cancelled = false;
    const inspectStorageDetails = async () => {
      void getStoragePersistenceStatus().then((status) => {
        if (!cancelled) setPersistenceStatus(status);
      });
      void getAiModelCacheSummary().then((summary) => {
        if (!cancelled) setAiCacheSummary(summary);
      });
      try {
        if (!navigator.storage?.getDirectory) return;
        const root = await navigator.storage.getDirectory();
        const entries = (
          root as unknown as { entries?: () => AsyncIterable<[string, FileSystemHandle]> }
        ).entries;
        if (typeof entries !== 'function') return;
        let count = 0;
        let bytes = 0;
        for await (const [name, handle] of entries.call(root)) {
          if (!OPFS_EXPORT_NAME.test(name)) continue;
          if (handle.kind === 'file') {
            const file = await (handle as FileSystemFileHandle).getFile().catch(() => null);
            count += 1;
            if (file) bytes += file.size;
          }
        }
        if (!cancelled) setOpfsSummary({ count, bytes });
      } catch {
        if (!cancelled) setOpfsSummary(null);
      }
    };
    void inspectStorageDetails();
    return () => {
      cancelled = true;
    };
  }, [showStorageTools, projects.length, storageInfo?.usageBytes]);

  const projectSizeMap = useMemo(() => {
    const map = new Map<string, number>();
    storageBreakdown?.projects.forEach((item) => map.set(item.projectId, item.bytes));
    return map;
  }, [storageBreakdown]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? projects.filter((p) => (p.title || 'Untitled Project').toLowerCase().includes(q))
      : [...projects];

    list.sort((a, b) => {
      const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      if (pinDiff !== 0) return pinDiff;
      switch (sortBy) {
        case 'created':
          return (b.createdAt ?? 0) - (a.createdAt ?? 0);
        case 'opened':
          return (b.lastOpenedAt ?? b.updatedAt ?? 0) - (a.lastOpenedAt ?? a.updatedAt ?? 0);
        case 'name':
          return (a.title || '').localeCompare(b.title || '');
        case 'updated':
        default:
          return (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
      }
    });
    return list;
  }, [projects, searchQuery, sortBy]);

  const commitRename = async (proj: Project) => {
    const trimmed = titleDraft.trim();
    setEditingId(null);
    if (trimmed && trimmed !== proj.title) {
      await onRenameProject(proj, trimmed);
    }
  };

  const requestDeleteConfirm = async (e: React.MouseEvent, proj: Project) => {
    e.stopPropagation();
    const refs = await countSharedMediaReferences(proj).catch(() => ({
      exclusiveBlobCount: 1,
      sharedBlobCount: 0,
      exclusiveBytes: projectSizeMap.get(proj.id) ?? 0,
    }));
    setDeleteCandidate({ project: proj, ...refs });
  };

  const confirmDelete = async () => {
    if (!deleteCandidate || isDeleting) return;
    setIsDeleting(true);
    try {
      await onDeleteProject(deleteCandidate.project);
      setDeleteCandidate(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <section
      id="local-projects"
      aria-labelledby="recent-projects-heading"
      className="scroll-mt-24 max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-14 py-12 sm:py-20 border-t border-[var(--border-subtle)] space-y-6"
    >
      {/* Library Toolbar Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h2
            id="recent-projects-heading"
            className="text-[22px] sm:text-[26px] tracking-[-0.02em] font-medium text-[var(--text-primary)] flex items-center gap-2.5"
          >
            <FolderOpen className="w-5 h-5 text-[var(--text-accent)] shrink-0" strokeWidth={1.75} />
            <span>Recent Local Projects</span>
          </h2>
          <p className="text-[13px] text-[var(--text-secondary)]">
            Stored privately in IndexedDB on this browser. Open to continue editing or export a portable <code className="text-[var(--text-primary)]">.framely</code> archive.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {supportsDisplayCapture && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onStartRecording}
              iconLeft={<Video className="w-3.5 h-3.5" strokeWidth={1.75} />}
            >
              New recording
            </Button>
          )}
          <Button
            variant="subtle"
            size="sm"
            onClick={onImportClick}
            iconLeft={<Upload className="w-3.5 h-3.5" strokeWidth={1.75} />}
          >
            Import video / .framely
          </Button>
          <button
            type="button"
            onClick={() => setShowStorageTools((v) => !v)}
            className="h-7 px-2.5 rounded-[var(--radius-sm)] text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-panel)] transition-colors cursor-pointer"
          >
            {showStorageTools ? 'Hide storage details' : 'Manage local cache'}
          </button>
        </div>
      </div>

      {/* Library Search & Sort Controls (visible when projects exist) */}
      {projects.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search
              className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.75}
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search projects..."
              aria-label="Search local projects"
              data-testid="project-library-search"
              className="w-full h-9 pl-8 pr-8 rounded-[var(--radius-sm)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-focus)]"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear project search"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="project-library-sort" className="text-[var(--text-muted)]">
              Sort
            </label>
            <select
              id="project-library-sort"
              aria-label="Sort local projects"
              data-testid="project-library-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as ProjectSortMode)}
              className="h-9 px-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-focus)]"
            >
              <option value="updated">Last edited</option>
              <option value="opened">Recently opened</option>
              <option value="created">Newest created</option>
              <option value="name">Name (A–Z)</option>
            </select>
          </div>
        </div>
      )}

      {/* Recovery Banner */}
      {orphanedSessions.length > 0 && (
        <div
          data-testid="project-library-recovery"
          className="rounded-[var(--radius-md)] border border-[var(--brand-periwinkle)]/45 bg-[var(--bg-panel)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[13px]"
        >
          <div className="flex items-center gap-2.5">
            <RotateCcw className="w-4 h-4 text-[var(--text-accent)] shrink-0" />
            <div>
              <p className="font-medium text-[var(--text-primary)]">
                {orphanedSessions[0].hasAudioOnly
                  ? 'Recover unsaved voice recording'
                  : 'Recover unsaved recording'}
              </p>
              <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                Found {orphanedSessions[0].chunkCount} interrupted chunks (
                {formatStorageSize(orphanedSessions[0].totalBytes)}).
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              loading={isRecovering}
              onClick={() => onRecoverSession(orphanedSessions[0].sessionId)}
            >
              {isRecovering ? 'Recovering...' : 'Recover Project'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={isRecovering}
              onClick={() => onDiscardSession(orphanedSessions[0].sessionId)}
            >
              Discard
            </Button>
          </div>
        </div>
      )}

      {/* Storage Breakdown Disclosure */}
      {showStorageTools && storageBreakdown && (
        <div
          data-testid="storage-management-panel"
          className="rounded-[var(--radius-md)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] p-4 space-y-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-medium text-[var(--text-primary)] inline-flex items-center gap-2">
              <HardDrive className="w-3.5 h-3.5 text-[var(--text-accent)]" />
              <span>Local Storage Breakdown</span>
              {persistenceStatus && (
                <span
                  data-testid="storage-persistence-status"
                  className="font-mono text-[11px] font-normal whitespace-nowrap shrink-0 px-1.5 py-0.5 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]"
                >
                  {persistenceStatus === 'persistent'
                    ? 'Persistent'
                    : persistenceStatus === 'best-effort'
                    ? 'Best-effort'
                    : 'Browser-managed'}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 font-mono text-[var(--text-secondary)] tabular-nums">
              <span>
                {storageInfo ? formatStorageSize(storageInfo.usageBytes) : '0 KB'} used
                {storageInfo?.quotaBytes
                  ? ` / ${formatStorageSize(storageInfo.quotaBytes)} browser quota`
                  : ''}
                {storageBreakdown.orphanedCount > 0
                  ? ` · ${storageBreakdown.orphanedCount} orphaned (${formatStorageSize(storageBreakdown.orphanedBytes)})`
                  : ''}
              </span>
              {persistenceStatus === 'best-effort' && (
                <Button
                  variant="secondary"
                  size="sm"
                  loading={isRequestingPersist}
                  data-testid="request-persistent-storage-btn"
                  onClick={() => {
                    setIsRequestingPersist(true);
                    void requestPersistentStorageOnce({ force: true })
                      .then((res) => setPersistenceStatus(res.status))
                      .finally(() => setIsRequestingPersist(false));
                  }}
                >
                  Request Persistence
                </Button>
              )}
              {aiCacheSummary && aiCacheSummary.entryCount > 0 && (
                <Button
                  variant="subtle"
                  size="sm"
                  loading={isClearingAiCache}
                  onClick={() => {
                    setIsClearingAiCache(true);
                    void clearAiModelCache()
                      .then(() => getAiModelCacheSummary())
                      .then((next) => setAiCacheSummary(next))
                      .finally(() => setIsClearingAiCache(false));
                  }}
                >
                  Clear AI Models
                </Button>
              )}
              <Button variant="subtle" size="sm" onClick={onCleanupOrphans}>
                Clean Cache
              </Button>
            </div>
          </div>

          {storageBreakdown.projects.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {storageBreakdown.projects.map((item) => (
                <div
                  key={item.projectId}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
                >
                  <span className="truncate text-[var(--text-secondary)]">{item.title}</span>
                  <span className="font-mono text-[var(--text-primary)] shrink-0 tabular-nums">
                    {formatStorageSize(item.bytes)}
                  </span>
                </div>
              ))}
            </div>
          )}

          <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
            {persistenceStatus ? `${describeStoragePersistence(persistenceStatus)} ` : ''}
            Origin quota above is a browser-wide estimate; per-project numbers reflect exact IndexedDB media blob sizes.
            {storageBreakdown.chunkBytes > 0
              ? ` Recoverable capture chunks: ${formatStorageSize(storageBreakdown.chunkBytes)} (protected).`
              : ''}
            {opfsSummary && opfsSummary.count > 0
              ? ` Temporary OPFS export files: ${opfsSummary.count} (${formatStorageSize(opfsSummary.bytes)}).`
              : ''}
            {aiCacheSummary && aiCacheSummary.entryCount > 0
              ? ` Optional AI models cached: ${aiCacheSummary.entryCount} file(s)${aiCacheSummary.cachedBytes > 0 ? ` (${formatStorageSize(aiCacheSummary.cachedBytes)})` : ''}.`
              : ''}{' '}
            Export <code className="text-[var(--text-secondary)]">.framely</code> archives for long-term backups.
          </p>
        </div>
      )}

      {/* States: Loading / Error / Empty / Document Grid */}
      {isLoading ? (
        <div
          data-testid="project-library-loading"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5"
        >
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden"
            >
              <Skeleton className="aspect-video w-full" />
              <div className="p-4 space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      ) : loadError ? (
        <ErrorState
          title="Could not read local projects"
          description={loadError}
          onRetry={onRetryLoad}
        />
      ) : projects.length === 0 ? (
        <div data-testid="project-library-empty">
          <EmptyState
            icon={<FolderOpen className="w-5 h-5" strokeWidth={1.75} />}
            title="No local recordings yet"
            description="Capture a new screen session, drop an MP4/WebM/MOV or .framely archive, or launch the interactive studio demo."
            actionLabel={supportsDisplayCapture ? 'Start first recording' : 'Explore interactive demo'}
            onAction={supportsDisplayCapture ? onStartRecording : onLaunchDemo}
          />
        </div>
      ) : filteredProjects.length === 0 ? (
        <div data-testid="project-library-no-match">
          <EmptyState
            icon={<Search className="w-5 h-5" strokeWidth={1.75} />}
            title="No matching projects"
            description={`No saved projects match "${searchQuery.trim()}".`}
            actionLabel="Clear search"
            onAction={() => setSearchQuery('')}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredProjects.map((proj) => {
            const editedMs = getEditedDurationMs(proj.clips);
            const isEditing = editingId === proj.id;
            const mediaBytes = projectSizeMap.get(proj.id);

            return (
              <article
                key={proj.id}
                data-testid={`project-card-${proj.id}`}
                tabIndex={0}
                aria-label={`Open project ${proj.title}`}
                onClick={() => {
                  if (!isEditing) onOpenProject(proj);
                }}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget || isEditing) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenProject(proj);
                  }
                }}
                className="group rounded-[var(--radius-md)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-[var(--brand-periwinkle)]/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] overflow-hidden transition-colors duration-[var(--dur-hover)] cursor-pointer flex flex-col justify-between"
              >
                {/* Meaningful Thumbnail Stage */}
                <div className="relative aspect-video w-full border-b border-[var(--border-subtle)] overflow-hidden bg-[var(--bg-stage)]">
                  <ProjectThumbnail
                    blobId={proj.media.screenBlobId}
                    title={proj.title}
                  />
                  <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)]/90 border border-[var(--border-subtle)] font-mono text-[11px] tabular-nums text-[var(--text-primary)] inline-flex items-center gap-1">
                    <Clock className="w-3 h-3 text-[var(--text-muted)]" />
                    {formatDuration(editedMs)}
                  </span>
                  <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)]/85 border border-[var(--border-subtle)] font-mono text-[11px] tabular-nums text-[var(--text-secondary)] uppercase">
                    {proj.canvasStyle.aspectRatio}
                  </span>
                  <button
                    type="button"
                    data-testid={`pin-project-${proj.id}`}
                    aria-label={proj.pinned ? `Unpin ${proj.title}` : `Pin ${proj.title}`}
                    aria-pressed={Boolean(proj.pinned)}
                    title={proj.pinned ? 'Pinned project' : 'Pin project'}
                    onClick={(e) => void onTogglePinProject(e, proj)}
                    className={`absolute top-2 right-2 size-7 inline-grid place-items-center rounded-[var(--radius-xs)] border transition-colors cursor-pointer ${
                      proj.pinned
                        ? 'bg-[var(--action-primary)] border-[var(--action-primary)] text-white'
                        : 'bg-[var(--bg-canvas)]/85 border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] opacity-85 group-hover:opacity-100'
                    }`}
                  >
                    <Pin className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                </div>

                {/* Metadata + Document Actions */}
                <div className="p-3.5 space-y-3 flex-1 flex flex-col justify-between">
                  <div className="space-y-1">
                    {isEditing ? (
                      <input
                        autoFocus
                        aria-label="Rename project"
                        value={titleDraft}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setTitleDraft(e.target.value)}
                        onBlur={() => void commitRename(proj)}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter') void commitRename(proj);
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        className="w-full h-7 px-2 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] border border-[var(--border-focus)] text-sm font-medium text-[var(--text-primary)] focus:outline-none"
                      />
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-medium text-[var(--text-primary)] truncate group-hover:text-[var(--text-accent)] transition-colors">
                          {proj.title}
                        </h3>
                        <IconButton
                          variant="ghost"
                          size="sm"
                          aria-label={`Rename ${proj.title}`}
                          title="Rename project"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTitleDraft(proj.title);
                            setEditingId(proj.id);
                          }}
                          className="opacity-75 group-hover:opacity-100 shrink-0"
                        >
                          <Pencil className="w-3 h-3" strokeWidth={1.75} />
                        </IconButton>
                      </div>
                    )}
                    <p className="text-xs text-[var(--text-muted)] tabular-nums">
                      {proj.media.width}×{proj.media.height} · {proj.zoomSegments.length} zoom
                      {proj.zoomSegments.length === 1 ? '' : 's'}
                      {proj.media.webcamBlobId ? ' · Camera' : ''}
                      {typeof mediaBytes === 'number' && mediaBytes > 0
                        ? ` · ${formatStorageSize(mediaBytes)}`
                        : ''}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[var(--divider-subtle)] text-xs text-[var(--text-secondary)]">
                    <span className="tabular-nums text-[var(--text-muted)]">
                      {new Date(proj.updatedAt).toLocaleDateString()}
                    </span>

                    <div className="flex items-center gap-0.5 flex-wrap justify-end">
                      <button
                        type="button"
                        data-testid={`duplicate-project-${proj.id}`}
                        aria-label={`Duplicate ${proj.title}`}
                        onClick={(e) => void onDuplicateProject(e, proj)}
                        className="inline-flex items-center gap-1 min-h-9 sm:min-h-7 px-2 py-1 rounded-[var(--radius-xs)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                        title="Duplicate project without copying source video bytes"
                      >
                        <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>Duplicate</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Export archive for ${proj.title}`}
                        onClick={(e) => onExportArchive(e, proj)}
                        className="inline-flex items-center gap-1 min-h-9 sm:min-h-7 px-2 py-1 rounded-[var(--radius-xs)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                        title="Export .framely portable archive"
                      >
                        <Archive className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>Archive</span>
                      </button>
                      <button
                        type="button"
                        data-testid={`delete-project-${proj.id}`}
                        aria-label={`Delete ${proj.title}`}
                        onClick={(e) => void requestDeleteConfirm(e, proj)}
                        className="inline-flex items-center gap-1 min-h-9 sm:min-h-7 px-2 py-1 rounded-[var(--radius-xs)] text-xs text-[var(--text-secondary)] hover:text-[var(--status-error-text)] hover:bg-[var(--status-error)]/10 transition-colors cursor-pointer"
                        title="Delete project"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Safe Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteCandidate)}
        onClose={() => !isDeleting && setDeleteCandidate(null)}
        title="Delete local project?"
        description={
          deleteCandidate
            ? `"${deleteCandidate.project.title}" will be removed from IndexedDB.`
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        {deleteCandidate && (
          <div data-testid="delete-project-confirm-dialog" className="space-y-4 text-xs text-[var(--text-secondary)] leading-relaxed">
            <p>
              {deleteCandidate.exclusiveBlobCount > 0 ? (
                <>
                  This permanently deletes <strong className="text-[var(--text-primary)]">{deleteCandidate.exclusiveBlobCount}</strong> exclusive media file(s) ({formatStorageSize(deleteCandidate.exclusiveBytes)}) along with project edits.
                </>
              ) : (
                <>Project edits and metadata will be deleted.</>
              )}{' '}
              {deleteCandidate.sharedBlobCount > 0 && (
                <span>
                  <strong className="text-[var(--text-primary)]">{deleteCandidate.sharedBlobCount}</strong> media file(s) shared with duplicate projects or brand kits will stay intact.
                </span>
              )}
            </p>
            {projectHasPrivacyOverlays(deleteCandidate.project) && (
              <p
                data-testid="delete-backup-unredacted-warning"
                className="p-2.5 rounded-[var(--radius-xs)] bg-[var(--status-warning)]/10 border border-[var(--status-warning)]/35 text-[var(--status-warning-text)]"
              >
                {UNREDACTED_ARCHIVE_WARNING}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <Button
                variant="subtle"
                size="sm"
                iconLeft={<Archive className="w-3.5 h-3.5" />}
                onClick={(e) => onExportArchive(e, deleteCandidate.project)}
              >
                Backup .framely first
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={isDeleting}
                  onClick={() => setDeleteCandidate(null)}
                >
                  Cancel
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  loading={isDeleting}
                  data-testid="confirm-delete-project-btn"
                  onClick={() => void confirmDelete()}
                >
                  Delete permanently
                </Button>
              </div>
            </div>
          </div>
        )}
      </Dialog>
    </section>
  );
}
