import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowUpRight,
  AudioLines,
  Check,
  ChevronDown,
  CircleDot,
  Ellipsis,
  Copy,
  Film,
  ListFilter,
  LockKeyhole,
  Play,
  HardDrive,
  Pencil,
  Pin,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  PinOff,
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
import { Button, Dialog, EmptyState, ErrorState, DropdownMenu, Skeleton } from '../ui';
import './projectLibrary.css';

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
        canvas.width = 640;
        canvas.height = 360;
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

export interface LibraryReturn {
  id: string;
  search?: string;
  sort?: ProjectSortMode;
}

function editedDate(timestamp: number) {
  const date = new Date(timestamp);
  if (date.toDateString() === new Date().toDateString()) {
    return 'today at ' + date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export interface ProjectLibraryProps {
  projects: Project[];
  isLoading: boolean;
  loadError: string | null;
  orphanedSessions: OrphanedRecordingSession[];
  isRecovering: boolean;
  storageInfo: { usageBytes: number; quotaBytes: number | null } | null;
  storageBreakdown: StorageBreakdownReport | null;
  returnTo: LibraryReturn | null;
  recordLabel: string | null;
  isImporting: boolean;
  isGeneratingDemo: boolean;
  onRetryLoad: () => void;
  onStartRecording: () => void;
  onImportClick: () => void;
  onLaunchDemo: () => void;
  onOpenProject: (project: Project, filters: Pick<LibraryReturn, 'search' | 'sort'>) => void;
  onRenameProject: (project: Project, nextTitle: string) => Promise<void>;
  onDuplicateProject: (project: Project) => Promise<void>;
  onTogglePinProject: (project: Project) => Promise<void>;
  onExportArchive: (project: Project) => void;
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
  returnTo,
  recordLabel,
  isImporting,
  isGeneratingDemo,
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
  const [searchQuery, setSearchQuery] = useState(() => {
    const title = projects.find(project => project.id === returnTo?.id)?.title;
    const search = returnTo?.search ?? '';
    return title?.toLowerCase().includes(search.trim().toLowerCase()) ? search : '';
  });
  const [sortBy, setSortBy] = useState<ProjectSortMode>(returnTo?.sort ?? 'updated');
  const [discard, setDiscard] = useState<OrphanedRecordingSession | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const returnButton = useRef<HTMLButtonElement>(null);
  const renameTrigger = useRef<HTMLElement | null>(null);
  const [recoveringId, setRecoveringId] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (!returnTo && location.hash !== '#local-projects') return;
    const target = returnButton.current ?? heading.current;
    target?.focus({ preventScroll: true });
    heading.current?.closest('section')?.scrollIntoView();
    returnButton.current?.closest('article')?.scrollIntoView({ block: 'nearest' });
  }, [returnTo]);

  const clearSearch = () => {
    setSearchQuery('');
    searchInput.current?.focus();
  };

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
      if (!trimmed.toLowerCase().includes(searchQuery.trim().toLowerCase())) clearSearch();
    }
  };

  const requestDeleteConfirm = async (proj: Project) => {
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
      if (filteredProjects.length === 1) setSearchQuery('');
      setDeleteCandidate(null);
      requestAnimationFrame(() => (searchInput.current ?? heading.current)?.focus());
    } finally {
      setIsDeleting(false);
    }
  };

  const showEmptyState = !projects.length && !orphanedSessions.length && !loadError;
  const importButton = (
    <button type="button" className={recordLabel ? 'library-import' : 'record-action'}
      disabled={isImporting} onClick={onImportClick} title="Import video or .framely archive">
      <Upload size={17} aria-hidden="true" />
      {isImporting ? 'Importing…' : 'Import'}
    </button>
  );

  return (
    <section id="local-projects" aria-labelledby="recent-projects-heading"
      tabIndex={-1} className="project-library home-width">
      <div className="library-header">
        <div>
          <h2 id="recent-projects-heading" tabIndex={-1} ref={heading}>
            Project library
            {projects.length > 0 && <span>{projects.length}</span>}
          </h2>
          <div className="library-privacy">
            <LockKeyhole size={15} aria-hidden="true" />
            Saved only in this browser
            <button type="button" onClick={() => setShowStorageTools(!showStorageTools)}
              aria-expanded={showStorageTools} aria-label={showStorageTools ? 'Hide storage details' : 'Manage storage and manage local cache'}>
              {showStorageTools ? 'Hide storage' : 'Manage storage'}
            </button>
          </div>
        </div>
        {!showEmptyState && importButton}
      </div>

      {orphanedSessions.length > 0 && (
        <div data-testid="project-library-recovery" className="library-recovery" aria-label="Recording recovery" role="region">
          {orphanedSessions.map(session => (
            <div className="library-session" key={session.sessionId}>
              <RotateCcw size={21} aria-hidden="true" />
              <div>
                <h3>{session.hasAudioOnly ? 'Recover unsaved voice recording' : 'Recover unsaved recording'}</h3>
                <p>{new Date(session.timestamp).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} · {formatStorageSize(session.totalBytes)}</p>
                <p>Recovery depends on the saved parts. If it fails, they stay here until you discard them.</p>
              </div>
              <div className="library-session-actions">
                <Button variant="primary" loading={isRecovering && recoveringId === session.sessionId}
                  disabled={isRecovering} onClick={() => {
                    setRecoveringId(session.sessionId);
                    onRecoverSession(session.sessionId);
                  }}>
                  {isRecovering && recoveringId === session.sessionId ? 'Recovering…' : 'Recover project'}
                </Button>
                <Button variant="ghost" disabled={isRecovering} onClick={(event) => {
                  event.currentTarget.focus();
                  setDiscard(session);
                }}>Discard</Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={Boolean(discard)} onClose={() => setDiscard(null)} title="Discard this recording?"
        description={discard ? new Date(discard.timestamp).toLocaleString() + ' · ' + formatStorageSize(discard.totalBytes) : ''}
        maxWidthClass="max-w-sm">
        <p className="text-sm">This permanently removes the unsaved recording from this browser.</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button data-autofocus onClick={() => setDiscard(null)}>Cancel</Button>
          <Button variant="danger" onClick={() => {
            if (discard) onDiscardSession(discard.sessionId);
            setDiscard(null);
            requestAnimationFrame(() => heading.current?.focus());
          }}>Discard recording</Button>
        </div>
      </Dialog>

      {/* Storage Breakdown Disclosure */}
      {showStorageTools && storageBreakdown && (
        <div
          data-testid="storage-management-panel"
          className="rounded-[var(--radius-md)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] p-4 space-y-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-medium text-[var(--text-primary)] inline-flex flex-wrap items-center gap-2">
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
            Projects are stored privately in IndexedDB in this browser. Export portable <code className="text-[var(--text-secondary)]">.framely</code> archives for long-term backups.
          </p>
        </div>
      )}

      {projects.length > 0 && (
        <div className="library-filters">
          <div className="library-search">
            <Search size={17} aria-hidden="true" />
            <input type="search" value={searchQuery} ref={searchInput}
              onChange={event => setSearchQuery(event.target.value)} placeholder="Search projects"
              aria-label="Search local projects" data-testid="project-library-search" />
            {searchQuery && (
              <button type="button" aria-label="Clear project search" onClick={clearSearch}>
                <X size={17} />
              </button>
            )}
          </div>
          <label className="library-sort">
            <ListFilter size={17} aria-hidden="true" />
            <select aria-label="Sort local projects" data-testid="project-library-sort"
              value={sortBy} onChange={event => setSortBy(event.target.value as ProjectSortMode)}>
              <option value="updated">Last edited</option>
              <option value="opened">Recently opened</option>
              <option value="created">Newest created</option>
              <option value="name">Name (A–Z)</option>
            </select>
            <ChevronDown size={15} aria-hidden="true" />
          </label>
        </div>
      )}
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
      ) : showEmptyState ? (
        <div data-testid="project-library-empty" className="library-empty">
          <div className="library-film" aria-hidden="true"><Play size={24} fill="currentColor" /></div>
          <h3>Start your first project</h3>
          <p>{recordLabel ? 'Record something new or import' : 'Import'} a video or a .framely archive.
            {' '}Your projects will appear here.</p>
          <div className="library-start">
            {recordLabel && (
              <button className="record-action" onClick={onStartRecording}>
                <CircleDot size={17} aria-hidden="true" />{recordLabel}
              </button>
            )}
            {importButton}
          </div>
          <button className="library-demo" disabled={isGeneratingDemo || isImporting || isRecovering}
            onClick={onLaunchDemo}>{isGeneratingDemo ? 'Preparing demo…' : 'Try the demo'}</button>
        </div>
      ) : projects.length === 0 ? null : filteredProjects.length === 0 ? (
        <div data-testid="project-library-no-match">
          <EmptyState
            icon={<Search className="w-5 h-5" strokeWidth={1.75} />}
            title="No matching projects"
            description={`No saved projects match "${searchQuery.trim()}".`}
            actionLabel="Clear search"
            onAction={clearSearch}
          />
        </div>
      ) : (
        <div className="library-grid" data-single={projects.length === 1}>
          {filteredProjects.map(proj => {
            const name = proj.title || 'Untitled Project';
            const audio = proj.media.captureSource === 'audio';
            const mediaBytes = projectSizeMap.get(proj.id);
            const details = [
              audio ? 'Voice recording' : proj.media.width + '×' + proj.media.height,
              !audio && proj.canvasStyle.aspectRatio !== 'auto' && proj.canvasStyle.aspectRatio,
              proj.media.webcamBlobId && 'Camera',
              proj.zoomSegments.length > 0 && proj.zoomSegments.length + (proj.zoomSegments.length === 1 ? ' zoom' : ' zooms'),
              mediaBytes && formatStorageSize(mediaBytes),
            ].filter(Boolean).join(' · ');

            return (
              <article key={proj.id} data-testid={'project-card-' + proj.id}
                aria-label={'Open project ' + name} className="library-card">
                <div className="library-preview">
                  {audio ? (
                    <span className="library-audio"><AudioLines size={56} strokeWidth={1.5} />Voice recording</span>
                  ) : <ProjectThumbnail blobId={proj.media.screenBlobId} title={name} />}
                  <span className="library-duration">{formatDuration(getEditedDurationMs(proj.clips))}</span>
                  <div className="library-badges">
                    {proj.pinned && <span><Pin size={13} fill="currentColor" />Pinned</span>}
                    {/* Recovery creates proj_rec_ IDs. Titles can change independently. */}
                    {proj.id.startsWith('proj_rec_') && <span className="library-recovered"><RotateCcw size={14} />Recovered</span>}
                  </div>
                </div>
                <div className="library-info">
                  <div className="library-title">
                    {editingId === proj.id ? (
                      <div className="library-rename">
                        <input autoFocus aria-label="Rename project" value={titleDraft}
                          onFocus={event => event.target.select()}
                          onChange={event => setTitleDraft(event.target.value)}
                          onBlur={() => void commitRename(proj)}
                          onKeyDown={event => {
                            if (event.nativeEvent.isComposing) return;
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              renameTrigger.current?.focus();
                            }
                            if (event.key === 'Escape') {
                              setEditingId(null);
                              requestAnimationFrame(() => renameTrigger.current?.focus());
                            }
                          }} />
                        <button aria-label="Save project name" onMouseDown={event => event.preventDefault()}
                          onClick={() => renameTrigger.current?.focus()}><Check size={18} /></button>
                      </div>
                    ) : (
                      <h3 title={name}>{name}</h3>
                    )}
                    <DropdownMenu label={'Actions for ' + name} surfaceClassName="framely-surface library-menu"
                      trigger={({ open, toggle }) => (
                        <button type="button" aria-label={'More actions for ' + name}
                          aria-haspopup="menu" aria-expanded={open} onClick={toggle}>
                          <Ellipsis size={21} />
                        </button>
                      )}
                      items={[
                        { id: 'rename', label: 'Rename', icon: <Pencil size={16} />, onSelect: () => {
                          renameTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                          setTitleDraft(name);
                          setEditingId(proj.id);
                        } },
                        { id: 'pin', label: proj.pinned ? 'Unpin' : 'Pin', icon: proj.pinned ? <PinOff size={16} /> : <Pin size={16} />,
                          onSelect: () => void onTogglePinProject(proj) },
                        { id: 'duplicate', label: 'Duplicate', icon: <Copy size={16} />, onSelect: () => void onDuplicateProject(proj) },
                        { id: 'archive', label: 'Export .framely', icon: <Archive size={16} />, onSelect: () => onExportArchive(proj) },
                        { id: 'delete', label: 'Delete', icon: <Trash2 size={16} />, danger: true, onSelect: () => void requestDeleteConfirm(proj) },
                      ]} />
                  </div>
                  <div className="library-details">{details}</div>
                  <div className="library-meta">
                    <span title={details}>Edited {editedDate(proj.updatedAt)}</span>
                    <button type="button" className="library-open" title={name + ' · ' + details} aria-label={'Open project ' + name}
                      ref={returnTo?.id === proj.id ? returnButton : undefined}
                      onClick={() => onOpenProject(proj, { search: searchQuery, sort: sortBy })}>
                      Open<span> project</span><ArrowUpRight size={17} />
                    </button>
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
                onClick={() => onExportArchive(deleteCandidate.project)}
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
