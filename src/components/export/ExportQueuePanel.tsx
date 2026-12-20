import { Plus, Trash2, Play, RotateCcw, ArrowUp, ArrowDown } from 'lucide-react';
import type {
  AspectRatio,
  ExportFps,
  ExportRangeSpec,
  ExportResolution,
  Project,
} from '../../types/project';
import type { ExportQualitySetting } from '../../engine/presets/exportPresets';
import type { AudioOnlyFormat } from '../../engine/export/audioOnlyExporter';
import type { SubtitleOutputFormat } from '../../engine/export/subtitlesExporter';
import type { ImageExportFormat } from '../../engine/export/imageExporter';

export type QueuedJobKind = 'mp4' | 'webm' | 'gif' | 'audio' | 'subtitle' | 'image';

export interface ExportQueueJob {
  id: string;
  label: string;
  kind: QueuedJobKind;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  errorMessage?: string;
  filenameStem?: string;
  outputFilename?: string;
  /** Immutable snapshot of project & settings captured when enqueued */
  projectSnapshot: Project;
  videoSettings?: {
    resolution: ExportResolution;
    fps: ExportFps;
    quality: ExportQualitySetting;
    customBitrateMbps?: number;
    aspectRatioOverride?: AspectRatio;
    includeCaptions: boolean;
    range?: ExportRangeSpec;
    outputFilename?: string;
    allowSilentFallback?: boolean;
    preferredWebmCodec?: 'auto' | 'vp9' | 'vp8';
  };
  gifSettings?: {
    width: 480 | 720 | 1080;
    fps: 10 | 15 | 24;
    loop: boolean;
    range?: ExportRangeSpec;
    aspectRatioOverride?: AspectRatio;
    includeCaptions?: boolean;
  };
  audioSettings?: {
    format: AudioOnlyFormat;
    sampleRate: 44100 | 48000;
    channels: 1 | 2;
    range?: ExportRangeSpec;
  };
  subtitleSettings?: {
    format: SubtitleOutputFormat;
    range?: ExportRangeSpec;
  };
  imageSettings?: {
    format: ImageExportFormat;
    timelineMs: number;
    resolution: ExportResolution;
    aspectRatioOverride?: AspectRatio;
    includeCaptions?: boolean;
  };
}

interface ExportQueuePanelProps {
  jobs: ExportQueueJob[];
  isRunning: boolean;
  hasCaptions: boolean;
  hasChapters: boolean;
  onAddCurrentConfigJob: (kind: QueuedJobKind, aspectOverride?: AspectRatio, label?: string) => void;
  onAddAllChaptersJobs: () => void;
  onRemoveJob: (id: string) => void;
  onMoveJob: (id: string, dir: -1 | 1) => void;
  onRetryJob: (id: string) => void;
  onRunQueue: () => void;
  onClearDoneJobs: () => void;
}

export function ExportQueuePanel({
  jobs,
  isRunning,
  hasCaptions,
  hasChapters,
  onAddCurrentConfigJob,
  onAddAllChaptersJobs,
  onRemoveJob,
  onMoveJob,
  onRetryJob,
  onRunQueue,
  onClearDoneJobs,
}: ExportQueuePanelProps) {
  const pendingCount = jobs.filter((j) => j.status === 'queued' || j.status === 'failed').length;
  const doneCount = jobs.filter((j) => j.status === 'done' || j.status === 'cancelled').length;

  return (
    <div className="space-y-3 text-xs" data-testid="export-queue-panel">
      <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2">
        <p className="text-[var(--text-primary)] font-medium">Local Sequential Export Queue</p>
        <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
          Jobs run strictly one at a time in the browser with an immutable snapshot of your settings
          when added. Keep this tab open until all jobs finish.
        </p>
        <div className="flex flex-wrap gap-1.5 pt-1">
          <button
            type="button"
            data-testid="queue-add-mp4-btn"
            disabled={isRunning}
            onClick={() => onAddCurrentConfigJob('mp4')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-3 h-3 text-[var(--text-accent)]" />
            Add Current MP4
          </button>
          <button
            type="button"
            data-testid="queue-add-webm-btn"
            disabled={isRunning}
            onClick={() => onAddCurrentConfigJob('webm')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-3 h-3 text-[var(--text-accent)]" />
            Add WebM
          </button>
          <button
            type="button"
            data-testid="queue-add-portrait-btn"
            disabled={isRunning}
            onClick={() => onAddCurrentConfigJob('mp4', '9:16', '9:16 Vertical MP4')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-3 h-3 text-[var(--text-accent)]" />
            Add 9:16 MP4
          </button>
          <button
            type="button"
            data-testid="queue-add-wav-btn"
            disabled={isRunning}
            onClick={() => onAddCurrentConfigJob('audio', undefined, 'WAV Audio Mix')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-3 h-3 text-[var(--text-accent)]" />
            Add WAV Audio
          </button>
          {hasCaptions && (
            <button
              type="button"
              data-testid="queue-add-srt-btn"
              disabled={isRunning}
              onClick={() => onAddCurrentConfigJob('subtitle', undefined, 'SRT Subtitles')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3 h-3 text-[var(--text-accent)]" />
              Add .SRT
            </button>
          )}
          {hasChapters && (
            <button
              type="button"
              data-testid="queue-add-chapters-btn"
              disabled={isRunning}
              onClick={onAddAllChaptersJobs}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3 h-3 text-[var(--text-accent)]" />
              Queue All Chapters
            </button>
          )}
        </div>
      </div>

      {jobs.length === 0 ? (
        <p className="py-4 text-center text-[11px] text-[var(--text-muted)]">
          No jobs queued yet. Add MP4, WebM, Audio, Chapter, or Subtitle deliverables above.
        </p>
      ) : (
        <ul className="space-y-1.5 max-h-56 overflow-y-auto" data-testid="export-queue-list">
          {jobs.map((job, idx) => (
            <li
              key={job.id}
              data-testid={`queue-job-${job.id}`}
              className="p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
            >
              <div className="min-w-0 flex-1">
                <p className="font-medium text-[var(--text-primary)] truncate">
                  {idx + 1}. {job.label}
                </p>
                {job.errorMessage && (
                  <p className="text-[11px] text-[var(--status-danger-text)] truncate mt-0.5">
                    {job.errorMessage}
                  </p>
                )}
              </div>
              <span
                className={`text-[11px] font-medium capitalize shrink-0 ${
                  job.status === 'done'
                    ? 'text-[var(--status-success-text)]'
                    : job.status === 'running'
                    ? 'text-[var(--text-accent)]'
                    : job.status === 'failed'
                    ? 'text-[var(--status-danger-text)]'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                {job.status}
              </span>
              {!isRunning && (
                <div className="flex items-center gap-0.5 shrink-0">
                  {job.status === 'failed' && (
                    <button
                      type="button"
                      onClick={() => onRetryJob(job.id)}
                      aria-label={`Retry ${job.label}`}
                      title="Mark job to retry"
                      className="size-7 inline-grid place-items-center rounded text-[var(--text-accent)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {job.status === 'queued' && idx > 0 && (
                    <button
                      type="button"
                      onClick={() => onMoveJob(job.id, -1)}
                      aria-label={`Move ${job.label} up`}
                      className="size-7 inline-grid place-items-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {job.status === 'queued' && idx < jobs.length - 1 && (
                    <button
                      type="button"
                      onClick={() => onMoveJob(job.id, 1)}
                      aria-label={`Move ${job.label} down`}
                      className="size-7 inline-grid place-items-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {job.status !== 'running' && (
                    <button
                      type="button"
                      onClick={() => onRemoveJob(job.id)}
                      aria-label={`Remove ${job.label}`}
                      className="size-7 inline-grid place-items-center rounded text-[var(--text-secondary)] hover:text-[var(--status-danger-text)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {jobs.length > 0 && !isRunning && (
        <div className="flex items-center justify-between gap-2 pt-1">
          {doneCount > 0 && (
            <button
              type="button"
              onClick={onClearDoneJobs}
              className="px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] cursor-pointer"
            >
              Clear Finished
            </button>
          )}
          {pendingCount > 0 && (
            <button
              type="button"
              data-testid="run-export-queue-btn"
              onClick={onRunQueue}
              className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[var(--radius-sm)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white text-xs font-semibold cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              Run Queue ({pendingCount})
            </button>
          )}
        </div>
      )}
    </div>
  );
}
