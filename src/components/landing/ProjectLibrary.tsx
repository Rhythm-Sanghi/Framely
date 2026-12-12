import { useEffect, useState } from 'react';
import {
  Archive,
  Clock,
  Film,
  FolderOpen,
  HardDrive,
  Pencil,
  RotateCcw,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import {
  loadMediaBlob,
  type OrphanedRecordingSession,
  type StorageBreakdownReport,
} from '../../db/database';
import { getEditedDurationMs } from '../../store/useProjectStore';
import type { Project } from '../../types/project';
import { Button, EmptyState, ErrorState, IconButton, Skeleton } from '../ui';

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
  onExportArchive: (e: React.MouseEvent, project: Project) => void;
  onDeleteProject: (e: React.MouseEvent, project: Project) => void;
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
  onExportArchive,
  onDeleteProject,
  onRecoverSession,
  onDiscardSession,
  onCleanupOrphans,
}: ProjectLibraryProps) {
  const [showStorageTools, setShowStorageTools] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');

  const commitRename = async (proj: Project) => {
    const trimmed = titleDraft.trim();
    setEditingId(null);
    if (trimmed && trimmed !== proj.title) {
      await onRenameProject(proj, trimmed);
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

      {/* Recovery Banner */}
      {orphanedSessions.length > 0 && (
        <div
          data-testid="project-library-recovery"
          className="rounded-[var(--radius-md)] border border-[var(--brand-periwinkle)]/45 bg-[var(--bg-panel)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[13px]"
        >
          <div className="flex items-center gap-2.5">
            <RotateCcw className="w-4 h-4 text-[var(--text-accent)] shrink-0" />
            <div>
              <p className="font-medium text-[var(--text-primary)]">Recover unsaved recording</p>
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
              <span>Local IndexedDB Storage Breakdown</span>
            </div>
            <div className="flex items-center gap-3 font-mono text-[var(--text-secondary)] tabular-nums">
              <span>
                {storageInfo ? formatStorageSize(storageInfo.usageBytes) : '0 KB'} used
                {storageInfo?.quotaBytes
                  ? ` / ${formatStorageSize(storageInfo.quotaBytes)} browser quota`
                  : ''}
                {storageBreakdown.orphanedCount > 0
                  ? ` · ${storageBreakdown.orphanedCount} orphaned (${formatStorageSize(storageBreakdown.orphanedBytes)})`
                  : ''}
              </span>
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
            Browser-local storage is private to this device but can be evicted by your browser under disk pressure. Export <code className="text-[var(--text-secondary)]">.framely</code> archives for long-term backups.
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
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {projects.map((proj) => {
            const editedMs = getEditedDurationMs(proj.clips);
            const isEditing = editingId === proj.id;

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
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[var(--divider-subtle)] text-xs text-[var(--text-secondary)]">
                    <span className="tabular-nums text-[var(--text-muted)]">
                      {new Date(proj.updatedAt).toLocaleDateString()}
                    </span>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => onExportArchive(e, proj)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-[var(--radius-xs)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                        title="Export .framely portable archive"
                      >
                        <Archive className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>Archive</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => onDeleteProject(e, proj)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-[var(--radius-xs)] text-xs text-[var(--text-secondary)] hover:text-[var(--status-error-text)] hover:bg-[var(--status-error)]/10 transition-colors cursor-pointer"
                        title="Delete project and local media"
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
    </section>
  );
}
