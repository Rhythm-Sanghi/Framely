import { useFramelyTheme } from '../../hooks/useFramelyTheme';
import './export.css';
import { useDialogFocus } from '../ui/Overlay';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Download,
  CheckCircle2,
  Cpu,
  Loader2,
  AlertTriangle,
  Film,
  Image as ImageIcon,
  FileImage,
  Layers,
  Music,
  Captions,
  Archive,
  ListChecks,
  Share2,
} from 'lucide-react';
import { loadMediaBlob } from '../../db/database';
import { projectExpectsAudio } from '../../engine/audio/audioProcessor';
import { getClipTimelineBounds } from '../../engine/compositor/timelineMath';
import { exportAudioOnly, type AudioOnlyFormat } from '../../engine/export/audioOnlyExporter';
import {
  applyNonDestructiveExportOverrides,
  estimateAudioOutputBytes,
  estimateConservativeOpfsRequirementBytes,
  estimateGifOutputBytes,
  getEffectiveProjectDurationMs,
  MAX_CUSTOM_BITRATE_MBPS,
  MIN_CUSTOM_BITRATE_MBPS,
  probeExportCapabilities,
  resolveExportRange,
  resolveOutputDimensions,
  resolveVideoBitrateBps,
  validateCustomBitrateMbps,
  type ExportCapabilities,
  type ExportDiagnostics,
  type ExportOutputCategory,
} from '../../engine/export/exportConfig';
import {
  buildWebmFallbackDisclosure,
  classifyExportError,
  type WebmFallbackDisclosure,
} from '../../engine/export/exportErrorClassifier';
import {
  appendExportHistoryEntry,
  clearExportHistory,
  loadExportHistory,
  removeExportHistoryEntry,
  type ExportHistoryEntry,
} from '../../engine/export/exportHistory';
import { exportStem, visualExportStem, sanitizeExportFilename } from '../../engine/export/filenameUtils';
import { exportAnimatedGif, type GifExportSettings } from '../../engine/export/gifExporter';
import { exportCompositeImageFrame, type ImageExportFormat } from '../../engine/export/imageExporter';
import type { OutputValidationResult } from '../../engine/export/outputValidator';
import { exportSubtitleBlob, type SubtitleOutputFormat } from '../../engine/export/subtitlesExporter';
import {
  estimateExportBytes,
  estimateExportSizeRange,
  exportWithWebCodecs,
  isWebCodecsSupported,
  type ExportProgress,
} from '../../engine/export/webcodecsExporter';
import { exportWithWebmFallback } from '../../engine/export/webmFallback';
import {
  loadCustomExportPresets,
  PUBLISHING_EXPORT_PRESETS,
  type CustomExportPreset,
} from '../../engine/presets/exportPresets';
import { projectHasPrivacyOverlays, UNREDACTED_ARCHIVE_WARNING } from '../../engine/storage/privacyArchiveHelpers';
import { useProjectStore } from '../../store/useProjectStore';
import type {
  AspectRatio,
  ExportFps,
  ExportRangeMode,
  ExportRangeSpec,
  ExportResolution,
  ExportSettings,
  Project,
} from '../../types/project';
import { LowStorageBanner } from '../common/LowStorageBanner';
import { AdvancedSection } from '../editor/InspectorControls';
import { ExportHistoryPanel } from './ExportHistoryPanel';
import { ExportPresetPanel } from './ExportPresetPanel';
import { ExportQueuePanel, type ExportQueueJob, type QueuedJobKind } from './ExportQueuePanel';

type ExportFormat = 'mp4' | 'webm' | 'gif' | 'batch';

interface CompletedDownload {
  blob: Blob;
  filename: string;
  extension?: 'mp4' | 'webm' | 'wav' | 'm4a' | 'gif' | 'png' | 'jpeg' | 'webp' | 'srt' | 'vtt' | 'txt' | 'framely';
  elapsedMs: number;
  url?: string;
  streamedToDisk?: boolean;
  hasAudioTrack?: boolean;
  audioCodec?: 'aac' | 'opus';
  audioOmittedReason?: string;
  diagnostics?: ExportDiagnostics;
  validation?: OutputValidationResult;
  cleanup?: () => Promise<void>;
}

function disposeDownloads(items: CompletedDownload[]): void {
  for (const item of items) {
    if (item.url) URL.revokeObjectURL(item.url);
    if (item.cleanup) void item.cleanup();
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatMs(ms: number): string {
  if (ms < 0 || !Number.isFinite(ms)) return 'Calculating...';
  const sec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function ExportModal() {
  const { theme } = useFramelyTheme();
  const isOpen = useProjectStore((s) => s.isExportModalOpen);
  const project = useProjectStore((s) => s.project);
  const currentTimeMs = useProjectStore((s) => s.currentTimeMs);
  const setOpen = useProjectStore((s) => s.setExportModalOpen);
  const setThumbnailModalOpen = useProjectStore((s) => s.setThumbnailModalOpen);
  const setIsPlaying = useProjectStore((s) => s.setIsPlaying);
  const addToast = useProjectStore((s) => s.addToast);
  const applyPublishingPreset = useProjectStore((s) => s.applyPublishingPreset);
  const updateCanvasStyle = useProjectStore((s) => s.updateCanvasStyle);

  const [category, setCategory] = useState<ExportOutputCategory>('video');
  const [format, setFormat] = useState<ExportFormat>('mp4');
  const [resolution, setResolution] = useState<ExportResolution>('1080p');
  const [fps, setFps] = useState<ExportFps>(60);
  const [quality, setQuality] = useState<'draft' | 'standard' | 'high' | 'lossless' | 'custom'>('high');
  const [customBitrateMbps, setCustomBitrateMbps] = useState<number>(12);
  const [preferredWebmCodec, setPreferredWebmCodec] = useState<'auto' | 'vp9' | 'vp8'>('auto');
  const [aspectRatioOverride, setAspectRatioOverride] = useState<AspectRatio | undefined>(undefined);
  const [includeCaptions, setIncludeCaptions] = useState(true);
  const [outputFilename, setOutputFilename] = useState('');
  const [streamToDisk, setStreamToDisk] = useState(false);

  // Selected export range state
  const [rangeMode, setRangeMode] = useState<ExportRangeMode>('full');
  const [rangeStartSec, setRangeStartSec] = useState('0');
  const [rangeEndSec, setRangeEndSec] = useState('10');
  const [selectedChapterId, setSelectedChapterId] = useState('');
  const [selectedClipId, setSelectedClipId] = useState('');

  // Audio-only state
  const [audioFormat, setAudioFormat] = useState<AudioOnlyFormat>('wav');
  const [audioSampleRate, setAudioSampleRate] = useState<44100 | 48000>(48000);
  const [audioChannels, setAudioChannels] = useState<1 | 2>(2);

  // Still-image state
  const [imageFormat, setImageFormat] = useState<ImageExportFormat>('png');
  const [imageFrameSec, setImageFrameSec] = useState<string>('0');

  // Subtitle state
  const [subtitleFormat, setSubtitleFormat] = useState<SubtitleOutputFormat>('srt');
  const [includeTxtTimestamps, setIncludeTxtTimestamps] = useState(true);

  // GIF state
  const [gifWidth, setGifWidth] = useState<GifExportSettings['width']>(720);
  const [gifFps, setGifFps] = useState<GifExportSettings['fps']>(15);
  const [gifLoop, setGifLoop] = useState(true);

  // Presets state
  const [selectedExportPresetId, setSelectedExportPresetId] = useState<string | null>(null);
  const [applyPresetRecommendedCam, setApplyPresetRecommendedCam] = useState(false);
  const [customPresets, setCustomPresets] = useState<CustomExportPreset[]>(() =>
    loadCustomExportPresets()
  );
  const [isSavingPreset, setIsSavingPreset] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [renamingPresetId, setRenamingPresetId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Batch & Sequential Queue state
  const [batchInclude169, setBatchInclude169] = useState(true);
  const [batchInclude916, setBatchInclude916] = useState(true);
  const [batchInclude11, setBatchInclude11] = useState(false);
  const [batchIncludeGif, setBatchIncludeGif] = useState(true);
  const [batchIncludePng, setBatchIncludePng] = useState(true);
  const [batchStatus, setBatchStatus] = useState('');
  const [batchQueue, setBatchQueue] = useState<
    { label: string; status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled' }[]
  >([]);
  const [queueJobs, setQueueJobs] = useState<ExportQueueJob[]>([]);

  // Capabilities & runtime status
  const [capabilities, setCapabilities] = useState<ExportCapabilities | null>(null);
  const [allowSilentFallback, setAllowSilentFallback] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isCapturingPng, setIsCapturingPng] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [statusPhaseLabel, setStatusPhaseLabel] = useState<string>('Preparing Media...');
  const [cancellation, setCancellation] = useState('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [pendingFallback, setPendingFallback] = useState<{
    disclosure: WebmFallbackDisclosure;
    mode: 'mp4' | 'batch';
  } | null>(null);
  const [results, setResults] = useState<CompletedDownload[]>([]);
  const [historyEntries, setHistoryEntries] = useState<ExportHistoryEntry[]>(() =>
    loadExportHistory()
  );
  const [aspectPreviewUrl, setAspectPreviewUrl] = useState<string | null>(null);
  const [isGeneratingAspectPreview, setIsGeneratingAspectPreview] = useState(false);
  const [allowUncertainPrivacyExport, setAllowUncertainPrivacyExport] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const resultsRef = useRef<CompletedDownload[]>([]);
  resultsRef.current = results;
  const aspectPreviewUrlRef = useRef<string | null>(null);
  aspectPreviewUrlRef.current = aspectPreviewUrl;
  const lastProjectIdRef = useRef<string>('');

  const projectId = project?.id ?? '';
  const projectTitle = project?.title ?? '';

  useEffect(() => {
    if (lastProjectIdRef.current && projectId && lastProjectIdRef.current !== projectId) {
      setQueueJobs([]);
      setAllowUncertainPrivacyExport(false);
    }
    if (projectId) lastProjectIdRef.current = projectId;
  }, [projectId]);

  const unreviewedPrivacyMasks = useMemo(
    () =>
      (project?.annotations ?? []).filter(
        (ann) => ann.type.startsWith('privacy-') && Boolean(ann.trackingUncertain)
      ),
    [project?.annotations]
  );

  useEffect(() => {
    if (isOpen && project) {
      setIsPlaying(false);
      setAllowSilentFallback(false);
      setPendingFallback(null);
      setOutputFilename('');
      const totalSec = (getEffectiveProjectDurationMs(project) / 1000).toFixed(1);
      setRangeEndSec(totalSec);
      setImageFrameSec((currentTimeMs / 1000).toFixed(2));
      if (!selectedChapterId && project.chapters?.length) {
        setSelectedChapterId(project.chapters[0].id);
      }
      if (!selectedClipId && project.clips.length > 0) {
        setSelectedClipId(project.clips[0].id);
      }
      setHistoryEntries(loadExportHistory());
    } else if (!isOpen) {
      setResults((prev) => {
        disposeDownloads(prev);
        return [];
      });
      if (aspectPreviewUrlRef.current) {
        URL.revokeObjectURL(aspectPreviewUrlRef.current);
        setAspectPreviewUrl(null);
      }
      setProgress(null);
      setExportError(null);
      setPendingFallback(null);
      setBatchStatus('');
      setBatchQueue([]);
      setCustomPresets(loadCustomExportPresets());
      setOutputFilename('');
      setAspectRatioOverride(undefined);
    }
    // Intentionally sync initialization once per modal open/close & project ID change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, projectId]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const bitrate = resolveVideoBitrateBps(
      { resolution, fps, quality, customBitrateMbps },
      'mp4'
    );
    void probeExportCapabilities(resolution, fps, bitrate).then((caps) => {
      if (active) setCapabilities(caps);
    });
    return () => {
      active = false;
    };
  }, [isOpen, resolution, fps, quality, customBitrateMbps]);

  useEffect(() => {
    setCancellation('');
    setPendingFallback(null);
  }, [format, resolution, fps, category]);

  useEffect(() => {
    return () => {
      disposeDownloads(resultsRef.current);
      if (aspectPreviewUrlRef.current) URL.revokeObjectURL(aspectPreviewUrlRef.current);
    };
  }, []);

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const handleClose = () => {
    if (isExporting) abortRef.current?.abort();
    setOpen(false);
  };
  // Escape must not silently abort work. Keep the explicit cancellation controls.
  useDialogFocus(isOpen, () => { if (!isExporting) handleClose(); }, dialogRef, closeRef);

  useEffect(() => {
    if (isOpen && !dialogRef.current?.contains(document.activeElement)) closeRef.current?.focus();
  }, [isOpen, isExporting, results]);

  useEffect(() => {
    if (!isExporting) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isExporting]);

  if (!isOpen || !project) return null;

  const webCodecsReady = capabilities ? capabilities.mp4H264Supported : null;
  const mp4AudioSupport = capabilities ? capabilities.mp4AudioCodec : ('checking' as const);

  const buildActiveRangeSpec = (): ExportRangeSpec | undefined => {
    if (rangeMode === 'full') return undefined;
    const totalMs = getEffectiveProjectDurationMs(project);
    if (rangeMode === 'chapter' && project.chapters?.length) {
      const sorted = [...project.chapters].sort((a, b) => a.timeMs - b.timeMs);
      const idx = Math.max(0, sorted.findIndex((c) => c.id === selectedChapterId));
      const ch = sorted[idx];
      if (ch) {
        const nextCh = sorted[idx + 1];
        return {
          mode: 'chapter',
          chapterId: ch.id,
          label: `Chapter: ${ch.title}`,
          startMs: ch.timeMs,
          endMs: nextCh ? nextCh.timeMs : totalMs,
        };
      }
    }
    if (rangeMode === 'clip' && project.clips.length > 0) {
      const idx = Math.max(0, project.clips.findIndex((c) => c.id === selectedClipId));
      const bounds = getClipTimelineBounds(project.clips, idx);
      return {
        mode: 'clip',
        clipId: project.clips[idx].id,
        label: `Clip ${idx + 1}`,
        startMs: bounds.startMs,
        endMs: bounds.endMs,
      };
    }
    const sSec = Math.max(0, parseFloat(rangeStartSec) || 0);
    const eSec = Math.max(sSec + 0.25, parseFloat(rangeEndSec) || totalMs / 1000);
    return {
      mode: 'range',
      label: `Range ${sSec.toFixed(1)}s–${eSec.toFixed(1)}s`,
      startMs: sSec * 1000,
      endMs: eSec * 1000,
    };
  };

  const activeRangeSpec = buildActiveRangeSpec();
  const resolvedRange = resolveExportRange(project, activeRangeSpec, fps);
  const effectiveRatio = aspectRatioOverride ?? project.canvasStyle.aspectRatio;
  const dimensions = resolveOutputDimensions(project, {
    resolution,
    aspectRatioOverride,
  });

  const activeTranscriptCues = (project.transcript ?? []).filter(
    (w) => !w.deleted && w.word.trim().length > 0
  ).length;
  const captionsWillBurnIn = Boolean(
    project.captionConfig?.enabled && includeCaptions && activeTranscriptCues > 0
  );

  const customName = outputFilename.trim();
  const defaultStem = category === 'audio' ? exportStem(projectTitle, 'audio')
    : category === 'image' ? visualExportStem(projectTitle, dimensions)
    : category !== 'video' || format === 'batch' ? exportStem(projectTitle)
    : format === 'gif' ? visualExportStem(projectTitle,
        resolveOutputDimensions(project, { resolution: '720p', aspectRatioOverride }), gifWidth)
    : visualExportStem(projectTitle, dimensions);
  const effectiveFilenameStem = customName || defaultStem;
  const expectedExt =
    category === 'audio'
      ? audioFormat === 'webm-opus'
        ? 'webm'
        : audioFormat
      : category === 'image'
      ? imageFormat === 'jpeg'
        ? 'jpg'
        : imageFormat
      : category === 'subtitles'
      ? subtitleFormat
      : category === 'archive'
      ? 'framely'
      : category === 'queue'
      ? 'queue'
      : format === 'batch'
      ? 'batch'
      : format;

  const outputSpec =
    category === 'audio'
      ? `${audioFormat.toUpperCase()} · ${audioSampleRate / 1000} kHz · ${audioChannels === 1 ? 'Mono' : 'Stereo'}`
      : category === 'image'
      ? `${imageFormat.toUpperCase()} · ${dimensions.width} × ${dimensions.height}`
      : category === 'subtitles'
      ? `${subtitleFormat.toUpperCase()} UTF-8 · ${activeTranscriptCues} caption words`
      : category === 'archive'
      ? '.framely Project Archive (ZIP)'
      : category === 'queue'
      ? `Export Queue · ${queueJobs.length} job${queueJobs.length === 1 ? '' : 's'}`
      : format === 'gif'
      ? `GIF · ${gifWidth}px wide · ${gifFps} fps`
      : format === 'batch'
      ? `Batch pack · ${resolution.toUpperCase()} video`
      : `${format.toUpperCase()} · ${dimensions.width} × ${dimensions.height} · ${fps} fps`;

  const expectsAudio = projectExpectsAudio(project);
  const sizeRange = category === 'video' && (format === 'mp4' || format === 'webm')
    ? estimateExportSizeRange(resolvedRange.durationMs, { resolution, fps, quality, customBitrateMbps }, expectsAudio, format)
    : null;

  const triggerDownload = (url: string, filename: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const recordHistory = (item: CompletedDownload, status: ExportHistoryEntry['status'], rangeLabel?: string) => {
    const next = appendExportHistoryEntry({
      id: `exp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      projectId: project.id,
      projectTitle: project.title,
      filename: item.filename,
      format: item.extension ?? expectedExt,
      resolution:
        item.diagnostics?.width && item.diagnostics?.height
          ? `${item.diagnostics.width}×${item.diagnostics.height}`
          : undefined,
      fps: item.diagnostics?.fps,
      durationMs: resolvedRange.durationMs,
      fileSizeBytes: item.blob.size,
      status,
      rangeLabel,
      completedAt: Date.now(),
    });
    setHistoryEntries(next);
  };

  const handleCaptureThumbnailPng = async () => {
    if (isCapturingPng) return;
    setExportError(null);
    setIsCapturingPng(true);
    const controller = new AbortController();
    try {
      const res = await exportCompositeImageFrame(
        project,
        {
          format: 'png',
          timelineMs: currentTimeMs,
          resolution,
          aspectRatioOverride,
          includeCaptions,
          outputFilename: exportStem(customName || projectTitle, 'thumbnail'),
        },
        controller.signal
      );
      const pngUrl = URL.createObjectURL(res.blob);
      triggerDownload(pngUrl, res.filename);
      setTimeout(() => URL.revokeObjectURL(pngUrl), 5000);
      addToast(`Downloaded ${res.filename}.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Thumbnail capture failed';
      setExportError(msg);
      addToast(msg, 'error');
    } finally {
      setIsCapturingPng(false);
    }
  };

  const runVideoExport = async (
    targetProject: Project,
    settings: ExportSettings,
    signal: AbortSignal,
    suffix?: string,
    useWebm = false
  ): Promise<CompletedDownload> => {
    const onProg = (p: ExportProgress) => {
      setProgress(p);
      setStatusPhaseLabel(
        p.phase === 'encoding'
          ? 'Rendering & Encoding Frames...'
          : p.phase === 'audio'
          ? 'Preparing Audio Mix...'
          : p.phase === 'muxing'
          ? 'Finalizing Container...'
          : p.phase === 'validating'
          ? 'Validating Output...'
          : 'Preparing Media...'
      );
    };

    let res = useWebm
      ? await exportWithWebmFallback(targetProject, settings, onProg, signal)
      : await (async () => {
          const canWc = await isWebCodecsSupported(settings.resolution, settings.fps);
          if (!canWc) {
            throw new Error(
              `WebCodecs H.264 configuration is not supported at ${settings.resolution.toUpperCase()} ${settings.fps}fps in this browser.`
            );
          }
          return exportWithWebCodecs(targetProject, settings, onProg, signal);
        })();

    if (suffix) {
      const dot = res.filename.lastIndexOf('.');
      const fallbackExt = res.extension === 'webm' ? '.webm' : '.mp4';
      const base = dot > 0 ? res.filename.slice(0, dot) : res.filename;
      const ext = dot > 0 ? res.filename.slice(dot) : fallbackExt;
      res = { ...res, filename: exportStem(base, suffix) + ext };
    }
    return res;
  };

  const handleStartExport = async (confirmedWebmFallback = false) => {
    if (
      (category === 'video' || category === 'image') &&
      unreviewedPrivacyMasks.length > 0 &&
      !allowUncertainPrivacyExport
    ) {
      setExportError(
        `${unreviewedPrivacyMasks.length} moving privacy mask section(s) stopped tracking early. Review them in Overlays or confirm below before exporting.`
      );
      return;
    }
    setResults((prev) => {
      disposeDownloads(prev);
      return [];
    });
    setCancellation('');
    setExportError(null);
    setPendingFallback(null);
    setProgress(null);
    setStatusPhaseLabel('Preparing Media...');
    setBatchStatus('');

    if (
      category === 'video' &&
      !confirmedWebmFallback &&
      format === 'mp4'
    ) {
      const canWc = await isWebCodecsSupported(resolution, fps);
      if (!canWc) {
        setPendingFallback({
          disclosure: buildWebmFallbackDisclosure(
            'unsupported',
            undefined,
            `${resolution.toUpperCase()} ${fps}fps`
          ),
          mode: 'mp4',
        });
        return;
      }
    } else if (
      category === 'video' &&
      !confirmedWebmFallback &&
      format === 'batch' &&
      (batchInclude169 || batchInclude916 || batchInclude11)
    ) {
      const canWc = await isWebCodecsSupported('1080p', 60);
      if (!canWc) {
        setPendingFallback({
          disclosure: buildWebmFallbackDisclosure('unsupported', undefined, '1080p 60fps'),
          mode: 'batch',
        });
        return;
      }
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsExporting(true);
    useProjectStore.getState().beginBusyOperation('export');
    setBatchQueue([]);
    const completed: CompletedDownload[] = [];

    try {
      if (category === 'audio') {
        const res = await exportAudioOnly(
          project,
          {
            format: audioFormat,
            sampleRate: audioSampleRate,
            channels: audioChannels,
            range: activeRangeSpec,
            outputFilename: effectiveFilenameStem,
          },
          (p) => {
            setStatusPhaseLabel(
              p.phase === 'audio'
                ? `Encoding ${audioFormat.toUpperCase()} Audio...`
                : p.phase === 'muxing'
                ? 'Finalizing Container...'
                : p.phase === 'validating'
                ? 'Validating Output...'
                : 'Preparing Audio Mix...'
            );
            setProgress({
              phase: p.phase,
              currentFrame: p.processedChunks ?? 0,
              totalFrames: p.totalChunks ?? 1,
              percent: p.percent,
              elapsedMs: p.elapsedMs,
              etaMs: p.etaMs,
            });
          },
          controller.signal
        );
        const url = URL.createObjectURL(res.blob);
        const item: CompletedDownload = {
          blob: res.blob,
          filename: res.filename,
          extension: res.format === 'webm-opus' ? 'webm' : res.format,
          elapsedMs: res.elapsedMs,
          url,
          hasAudioTrack: true,
          audioCodec: res.diagnostics.audioCodec as 'aac' | 'opus' | undefined,
          diagnostics: res.diagnostics,
          validation: res.validation,
          cleanup: res.cleanup,
        };
        completed.push(item);
        triggerDownload(url, item.filename);
        recordHistory(item, 'completed', resolvedRange.label);
      } else if (category === 'image') {
        setStatusPhaseLabel(`Rendering ${imageFormat.toUpperCase()} Frame...`);
        const targetSec = Math.max(0, parseFloat(imageFrameSec) || 0);
        const res = await exportCompositeImageFrame(
          project,
          {
            format: imageFormat,
            timelineMs: Math.min(getEffectiveProjectDurationMs(project), targetSec * 1000),
            resolution,
            aspectRatioOverride,
            includeCaptions,
            outputFilename: effectiveFilenameStem,
          },
          controller.signal
        );
        const url = URL.createObjectURL(res.blob);
        const item: CompletedDownload = {
          blob: res.blob,
          filename: res.filename,
          extension: res.format,
          elapsedMs: res.elapsedMs,
          url,
          diagnostics: res.diagnostics,
          validation: res.validation,
        };
        completed.push(item);
        triggerDownload(url, item.filename);
        recordHistory(item, 'completed');
      } else if (category === 'subtitles') {
        setStatusPhaseLabel(`Generating ${subtitleFormat.toUpperCase()} Subtitles...`);
        const effectiveProj = applyNonDestructiveExportOverrides(project, {
          includeCaptions: true,
        });
        const res = exportSubtitleBlob(effectiveProj, subtitleFormat, {
          range:
            resolvedRange.mode === 'full'
              ? undefined
              : { startMs: resolvedRange.startMs, endMs: resolvedRange.endMs },
          includeTimestampsInTxt: includeTxtTimestamps,
        });
        const filename = sanitizeExportFilename(effectiveFilenameStem, subtitleFormat);
        const url = URL.createObjectURL(res.blob);
        const item: CompletedDownload = {
          blob: res.blob,
          filename,
          extension: subtitleFormat,
          elapsedMs: res.elapsedMs,
          url,
          diagnostics: {
            encoderLabel: `UTF-8 ${subtitleFormat.toUpperCase()} (${res.cueCount} cues)`,
            encoderPath: 'text-subtitles',
            hardwareAccelerationRequested: false,
            hardwareAccelerationConfirmed: false,
            softwareFallbackUsed: false,
            exportDurationMs: res.elapsedMs,
            warningNotes: [],
          },
        };
        completed.push(item);
        triggerDownload(url, item.filename);
        recordHistory(item, 'completed', resolvedRange.label);
      } else if (category === 'archive') {
        setStatusPhaseLabel('Packaging Editable .framely Archive...');
        const startWall = performance.now();
        const { exportFramelyArchive } = await import('../../engine/storage/projectArchive');
        const res = await exportFramelyArchive(project);
        const filename = sanitizeExportFilename(effectiveFilenameStem, 'framely');
        const url = URL.createObjectURL(res.blob);
        const item: CompletedDownload = {
          blob: res.blob,
          filename,
          extension: 'framely',
          elapsedMs: performance.now() - startWall,
          url,
          diagnostics: {
            encoderLabel: 'Uncompressed Store-Mode ZIP (.framely)',
            encoderPath: 'store-zip',
            hardwareAccelerationRequested: false,
            hardwareAccelerationConfirmed: false,
            softwareFallbackUsed: false,
            exportDurationMs: performance.now() - startWall,
            warningNotes: projectHasPrivacyOverlays(project) ? [UNREDACTED_ARCHIVE_WARNING] : [],
          },
        };
        completed.push(item);
        triggerDownload(url, item.filename);
        recordHistory(item, 'completed');
      } else if (format === 'batch') {
        const videoContainerLabel = confirmedWebmFallback ? 'WebM' : 'MP4';
        const jobs: { label: string; run: () => Promise<CompletedDownload> }[] = [];

        if (batchInclude169) {
          jobs.push({
            label: `Exporting 16:9 1080p60 ${videoContainerLabel}...`,
            run: () =>
              runVideoExport(
                project,
                {
                  resolution: '1080p',
                  fps: 60,
                  quality: 'high',
                  aspectRatioOverride: '16:9',
                  includeCaptions,
                  outputFilename: effectiveFilenameStem,
                  allowSilentFallback,
                },
                controller.signal,
                '16x9-1080p',
                confirmedWebmFallback
              ),
          });
        }
        if (batchInclude916) {
          jobs.push({
            label: `Exporting 9:16 Vertical ${videoContainerLabel}...`,
            run: () =>
              runVideoExport(
                project,
                {
                  resolution: '1080p',
                  fps: 60,
                  quality: 'high',
                  aspectRatioOverride: '9:16',
                  includeCaptions,
                  outputFilename: effectiveFilenameStem,
                  allowSilentFallback,
                },
                controller.signal,
                '9x16-vertical-1080p',
                confirmedWebmFallback
              ),
          });
        }
        if (batchInclude11) {
          jobs.push({
            label: `Exporting 1:1 Square 1080p60 ${videoContainerLabel}...`,
            run: () =>
              runVideoExport(
                project,
                {
                  resolution: '1080p',
                  fps: 60,
                  quality: 'high',
                  aspectRatioOverride: '1:1',
                  includeCaptions,
                  outputFilename: effectiveFilenameStem,
                  allowSilentFallback,
                },
                controller.signal,
                '1x1-square-1080p',
                confirmedWebmFallback
              ),
          });
        }
        if (batchIncludeGif) {
          jobs.push({
            label: 'Exporting 720px 15fps GIF...',
            run: async () => {
              const g = await exportAnimatedGif(
                project,
                {
                  width: 720,
                  fps: 15,
                  loop: true,
                  includeCaptions,
                  outputFilename: effectiveFilenameStem,
                },
                (p) => setProgress(p),
                controller.signal
              );
              return { ...g, extension: 'gif' as const };
            },
          });
        }
        if (batchIncludePng) {
          jobs.push({
            label: 'Capturing Cover PNG...',
            run: async () => {
              const img = await exportCompositeImageFrame(
                project,
                {
                  format: 'png',
                  timelineMs: currentTimeMs,
                  resolution,
                  includeCaptions,
                  outputFilename: exportStem(effectiveFilenameStem, 'cover'),
                },
                controller.signal
              );
              return { ...img, extension: 'png' as const };
            },
          });
        }

        if (jobs.length === 0) {
          throw new Error('Select at least one format in the Batch Export Pack.');
        }

        setBatchQueue(jobs.map((j) => ({ label: j.label, status: 'queued' })));

        for (let idx = 0; idx < jobs.length; idx++) {
          if (controller.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
          setBatchQueue((prev) =>
            prev.map((q, qIdx) => (qIdx === idx ? { ...q, status: 'running' } : q))
          );
          setBatchStatus(`${idx + 1} of ${jobs.length} · ${jobs[idx].label}`);
          try {
            const item = await jobs[idx].run();
            const url = URL.createObjectURL(item.blob);
            const withUrl = { ...item, url };
            completed.push(withUrl);
            triggerDownload(url, item.filename);
            recordHistory(withUrl, 'completed', 'Batch Pack');
            setBatchQueue((prev) =>
              prev.map((q, qIdx) => (qIdx === idx ? { ...q, status: 'done' } : q))
            );
          } catch (jobErr) {
            const aborted =
              controller.signal.aborted ||
              (jobErr instanceof DOMException && jobErr.name === 'AbortError');
            setBatchQueue((prev) =>
              prev.map((q, qIdx) =>
                qIdx === idx
                  ? { ...q, status: aborted ? 'cancelled' : 'failed' }
                  : qIdx > idx && aborted
                  ? { ...q, status: 'cancelled' }
                  : q
              )
            );
            throw jobErr;
          }
        }
      } else if (format === 'gif') {
        const res = await exportAnimatedGif(
          project,
          {
            width: gifWidth,
            fps: gifFps,
            loop: gifLoop,
            range: activeRangeSpec,
            aspectRatioOverride,
            includeCaptions,
            outputFilename: effectiveFilenameStem,
          },
          (p) => {
            setStatusPhaseLabel(
              p.phase === 'muxing'
                ? 'Finalizing GIF...'
                : p.phase === 'validating'
                ? 'Validating Output...'
                : 'Encoding GIF Frames...'
            );
            setProgress(p);
          },
          controller.signal
        );
        const url = URL.createObjectURL(res.blob);
        const item: CompletedDownload = { ...res, extension: 'gif', url };
        completed.push(item);
        triggerDownload(url, item.filename);
        recordHistory(item, 'completed', resolvedRange.label);
      } else {
        const useWebm = format === 'webm' || confirmedWebmFallback;
        const videoSettings: ExportSettings = {
          resolution,
          fps,
          quality,
          ...(quality === 'custom' ? { customBitrateMbps } : {}),
          aspectRatioOverride,
          preferredWebmCodec,
          includeCaptions,
          range: activeRangeSpec,
          outputFilename: effectiveFilenameStem,
          allowSilentFallback,
        };
        const estBytes = estimateExportBytes(
          resolvedRange.durationMs,
          videoSettings,
          projectExpectsAudio(project)
        );
        const shouldStream = !useWebm && (streamToDisk || estBytes > 150 * 1024 * 1024);
        let directWritableStream: FileSystemWritableFileStream | null = null;
        if (
          shouldStream &&
          typeof window !== 'undefined' &&
          'showSaveFilePicker' in window &&
          !navigator.webdriver
        ) {
          const safeName = sanitizeExportFilename(effectiveFilenameStem, 'mp4');
          const picker = window as Window & {
            showSaveFilePicker?: (opts: unknown) => Promise<FileSystemFileHandle>;
          };
          try {
            const handle = await picker.showSaveFilePicker!({
              suggestedName: safeName,
              types: [{ description: 'MP4 Video', accept: { 'video/mp4': ['.mp4'] } }],
            });
            directWritableStream = await handle.createWritable();
          } catch (pickErr) {
            if (pickErr instanceof DOMException && pickErr.name === 'AbortError') {
              throw pickErr;
            }
          }
        }

        const res = await runVideoExport(
          project,
          {
            ...videoSettings,
            streamToDisk: shouldStream,
            directWritableStream,
          },
          controller.signal,
          undefined,
          useWebm
        );
        if (res.streamedToDisk) {
          completed.push(res);
          recordHistory(res, 'completed', resolvedRange.label);
        } else {
          const url = URL.createObjectURL(res.blob);
          const item = { ...res, url };
          completed.push(item);
          triggerDownload(url, res.filename);
          recordHistory(item, 'completed', resolvedRange.label);
        }
      }

      setResults(completed);
      if (!dialogRef.current) addToast(
        completed.length > 1
          ? `Exported ${completed.length} files`
          : `Exported ${completed[0].filename}`,
        'success'
      );
    } catch (err) {
      if (completed.length > 0) {
        setResults(completed);
      } else {
        disposeDownloads(completed);
      }
      const failure = classifyExportError(err);
      if (failure.kind === 'abort') {
        const message = completed.length > 0
          ? `Export cancelled — preserved ${completed.length} completed file${completed.length > 1 ? 's' : ''}`
          : 'Export cancelled';
        if (dialogRef.current) setCancellation(message);
        else addToast(message, 'info');
      } else {
        setExportError(failure.message);
        // The inline retry alert already announces the error while the settings are visible.
        if (!dialogRef.current || completed.length > 0) addToast(failure.message, 'error');
        if (
          failure.canOfferWebmFallback &&
          category === 'video' &&
          (format === 'mp4' ||
            (format === 'batch' && (batchInclude169 || batchInclude916 || batchInclude11)))
        ) {
          const reasonKind =
            failure.kind === 'audio'
              ? 'audio'
              : failure.kind === 'unsupported'
              ? 'unsupported'
              : 'encoder';
          setPendingFallback({
            disclosure: buildWebmFallbackDisclosure(
              reasonKind,
              failure.message,
              format === 'batch' ? '1080p 60fps' : `${resolution.toUpperCase()} ${fps}fps`
            ),
            mode: format === 'batch' ? 'batch' : 'mp4',
          });
        }
      }
    } finally {
      setIsExporting(false);
      useProjectStore.getState().endBusyOperation('export');
      setProgress(null);
      setBatchStatus('');
      abortRef.current = null;
    }
  };

  // Sequential queue handlers with immutable project + settings snapshot
  const enqueueJob = (kind: QueuedJobKind, aspectOverride?: AspectRatio, customLabel?: string) => {
    const id = `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const snapshot = structuredClone(project);
    const effAspect = aspectOverride ?? aspectRatioOverride;
    const baseLabel =
      customLabel ??
      `${kind.toUpperCase()} · ${effAspect ?? project.canvasStyle.aspectRatio} · ${resolution.toUpperCase()} ${fps}fps (${resolvedRange.label})`;
    const stem = customName || (kind === 'audio' ? exportStem(projectTitle, 'audio')
      : kind === 'subtitle' ? exportStem(projectTitle)
      : visualExportStem(projectTitle, resolveOutputDimensions(project, {
          resolution, aspectRatioOverride: effAspect,
        })));

    const job: ExportQueueJob = {
      id,
      label: baseLabel,
      kind,
      status: 'queued',
      projectSnapshot: snapshot,
      filenameStem: stem,
      ...(kind === 'mp4' || kind === 'webm'
        ? {
            videoSettings: {
              resolution,
              fps,
              quality,
              customBitrateMbps: quality === 'custom' ? customBitrateMbps : undefined,
              aspectRatioOverride: effAspect,
              includeCaptions,
              range: activeRangeSpec,
              outputFilename: stem,
              allowSilentFallback,
              preferredWebmCodec,
            },
          }
        : kind === 'audio'
        ? {
            audioSettings: {
              format: audioFormat,
              sampleRate: audioSampleRate,
              channels: audioChannels,
              range: activeRangeSpec,
            },
          }
        : kind === 'subtitle'
        ? {
            subtitleSettings: {
              format: subtitleFormat,
              range: activeRangeSpec,
            },
          }
        : {}),
    };
    setQueueJobs((prev) => [...prev, job]);
    addToast(`Added "${baseLabel}" to Export Queue.`, 'info');
  };

  const enqueueAllChapters = () => {
    const chapters = [...(project.chapters ?? [])].sort((a, b) => a.timeMs - b.timeMs);
    if (chapters.length === 0) return;
    const totalMs = getEffectiveProjectDurationMs(project);
    const snapshot = structuredClone(project);
    const newJobs: ExportQueueJob[] = chapters.map((ch, idx) => {
      const next = chapters[idx + 1];
      const range: ExportRangeSpec = {
        mode: 'chapter',
        chapterId: ch.id,
        label: ch.title,
        startMs: ch.timeMs,
        endMs: next ? next.timeMs : totalMs,
      };
      return {
        id: `q_ch_${idx}_${Date.now().toString(36)}`,
        label: `Chapter ${idx + 1}: ${ch.title} (${format.toUpperCase()})`,
        kind: format === 'webm' ? 'webm' : 'mp4',
        status: 'queued',
        projectSnapshot: snapshot,
        videoSettings: {
          resolution,
          fps,
          quality,
          customBitrateMbps: quality === 'custom' ? customBitrateMbps : undefined,
          aspectRatioOverride,
          includeCaptions,
          range,
          outputFilename: exportStem((customName || projectTitle) + '-' + ch.title, 'ch' + (idx + 1) + '-' + dimensions.width + 'x' + dimensions.height),
          allowSilentFallback,
          preferredWebmCodec,
        },
      };
    });
    setQueueJobs((prev) => [...prev, ...newJobs]);
    addToast(`Queued ${newJobs.length} chapter exports.`, 'info');
  };

  const handleRunQueue = async () => {
    const runnable = queueJobs.filter((j) => j.status === 'queued' || j.status === 'failed');
    if (runnable.length === 0) return;

    setResults((prev) => {
      disposeDownloads(prev);
      return [];
    });
    setExportError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    setIsExporting(true);
    useProjectStore.getState().beginBusyOperation('export');
    const completed: CompletedDownload[] = [];

    try {
      for (let i = 0; i < queueJobs.length; i++) {
        const job = queueJobs[i];
        if (job.status !== 'queued' && job.status !== 'failed') continue;
        if (controller.signal.aborted) throw new DOMException('Cancelled', 'AbortError');

        setQueueJobs((prev) =>
          prev.map((item) =>
            item.id === job.id ? { ...item, status: 'running', errorMessage: undefined } : item
          )
        );
        setBatchStatus(`Queue ${i + 1} of ${queueJobs.length} · ${job.label}`);

        try {
          // Verify all referenced source & companion media blobs still exist before starting queued job
          if (job.kind === 'mp4' || job.kind === 'webm' || job.kind === 'gif' || job.kind === 'audio') {
            const snap = job.projectSnapshot;
            const requiredIds = new Set<string>();
            if (snap.media.screenBlobId) requiredIds.add(snap.media.screenBlobId);
            if (snap.media.webcamBlobId) requiredIds.add(snap.media.webcamBlobId);
            for (const clip of snap.clips) {
              if (!clip.isFreeze && clip.sourceBlobId) requiredIds.add(clip.sourceBlobId);
            }
            for (const vo of snap.voiceoverClips ?? []) {
              if (vo.blobId) requiredIds.add(vo.blobId);
            }
            if (snap.musicTrack?.enabled && snap.musicTrack.sourceType === 'upload' && snap.musicTrack.blobId) {
              requiredIds.add(snap.musicTrack.blobId);
            }
            for (const blobId of requiredIds) {
              const rec = await loadMediaBlob(blobId);
              if (!rec) {
                throw new Error(
                  `Source media for "${snap.title}" is missing from local storage (project or media may have been deleted).`
                );
              }
            }
          }
          let out: CompletedDownload;
          if ((job.kind === 'mp4' || job.kind === 'webm') && job.videoSettings) {
            out = await runVideoExport(
              job.projectSnapshot,
              job.videoSettings,
              controller.signal,
              undefined,
              job.kind === 'webm'
            );
          } else if (job.kind === 'audio' && job.audioSettings) {
            const audioRes = await exportAudioOnly(
              job.projectSnapshot,
              {
                ...job.audioSettings,
                outputFilename: job.filenameStem,
              },
              (p) =>
                setProgress({
                  phase: p.phase,
                  currentFrame: p.processedChunks ?? 0,
                  totalFrames: p.totalChunks ?? 1,
                  percent: p.percent,
                  elapsedMs: p.elapsedMs,
                  etaMs: p.etaMs,
                }),
              controller.signal
            );
            out = {
              blob: audioRes.blob,
              filename: audioRes.filename,
              extension: audioRes.format === 'webm-opus' ? 'webm' : audioRes.format,
              elapsedMs: audioRes.elapsedMs,
              hasAudioTrack: true,
              audioCodec: audioRes.diagnostics.audioCodec as 'aac' | 'opus' | undefined,
              diagnostics: audioRes.diagnostics,
              validation: audioRes.validation,
              cleanup: audioRes.cleanup,
            };
          } else if (job.kind === 'subtitle' && job.subtitleSettings) {
            const subRes = exportSubtitleBlob(job.projectSnapshot, job.subtitleSettings.format, {
              range: job.subtitleSettings.range
                ? {
                    startMs: job.subtitleSettings.range.startMs,
                    endMs: job.subtitleSettings.range.endMs,
                  }
                : undefined,
            });
            out = {
              blob: subRes.blob,
              filename: sanitizeExportFilename(job.filenameStem, job.subtitleSettings.format),
              extension: job.subtitleSettings.format,
              elapsedMs: subRes.elapsedMs,
            };
          } else {
            throw new Error('Unsupported queue job configuration.');
          }

          const url = URL.createObjectURL(out.blob);
          const withUrl = { ...out, url };
          completed.push(withUrl);
          triggerDownload(url, withUrl.filename);
          recordHistory(withUrl, 'completed', job.label);
          setQueueJobs((prev) =>
            prev.map((item) =>
              item.id === job.id ? { ...item, status: 'done', outputFilename: withUrl.filename } : item
            )
          );
        } catch (jobErr) {
          const aborted =
            controller.signal.aborted ||
            (jobErr instanceof DOMException && jobErr.name === 'AbortError');
          const msg = jobErr instanceof Error ? jobErr.message : 'Queue job failed';
          setQueueJobs((prev) =>
            prev.map((item) =>
              item.id === job.id
                ? { ...item, status: aborted ? 'cancelled' : 'failed', errorMessage: msg }
                : item
            )
          );
          if (aborted) throw jobErr;
        }
      }

      if (completed.length > 0) {
        setResults(completed);
        addToast(`Queue finished: ${completed.length} file${completed.length > 1 ? 's' : ''} exported.`, 'success');
      } else {
        setExportError('No queued jobs completed successfully. Review failed items in Export Queue.');
      }
    } catch (err) {
      if (completed.length > 0) setResults(completed);
      const failure = classifyExportError(err);
      if (failure.kind === 'abort') {
        addToast('Queue cancelled; completed outputs preserved.', 'info');
      }
    } finally {
      setIsExporting(false);
      useProjectStore.getState().endBusyOperation('export');
      setProgress(null);
      setBatchStatus('');
      abortRef.current = null;
    }
  };

  const handleShareFile = async (item: CompletedDownload) => {
    if (!capabilities?.webShareSupported || typeof File === 'undefined') return;
    try {
      const file = new File([item.blob], item.filename, {
        type: item.blob.type || 'application/octet-stream',
      });
      if (navigator.canShare && !navigator.canShare({ files: [file] })) {
        addToast('This device does not support sharing this file directly; use Save/Download.', 'info');
        return;
      }
      await navigator.share({ files: [file], title: item.filename });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      addToast('Native share could not complete; use the Download button instead.', 'info');
    }
  };

  return (
    <div data-theme={theme} className="framely-surface export-view fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-modal-title"
        aria-describedby="export-output-summary"
        className="w-full max-w-xl max-h-[calc(100dvh_-_0.75rem)] sm:max-h-[90dvh] rounded-t-[var(--radius-media)] sm:rounded-[var(--radius-media)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] shadow-[var(--shadow-dialog)] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3 shrink-0 bg-[var(--bg-chrome)]">
          <div className="min-w-0">
            <h2 id="export-modal-title" className="text-lg tracking-tight font-semibold text-[var(--text-primary)]">
              {results.length > 0
                ? 'Export Complete'
                : isExporting
                ? 'Rendering Locally'
                : 'Export Video'}
            </h2>
            <p id="export-output-summary" className="mt-1 text-sm font-medium text-[var(--text-primary)] tabular-nums truncate">
              Output {effectiveRatio === 'auto' ? 'at source ratio' : effectiveRatio}{' '}
              <span aria-hidden="true">·</span> {outputSpec}
            </p>
            {results.length === 0 && (
              <p className="mt-0.5 text-xs text-[var(--text-muted)] tabular-nums truncate">
                {sanitizeExportFilename(effectiveFilenameStem, expectedExt)} · {resolvedRange.label} ({(resolvedRange.durationMs / 1000).toFixed(1)}s) · Source {project.media.width} × {project.media.height}
              </p>
            )}
          </div>
          <button
            type="button"
            ref={closeRef}
            onClick={handleClose}
            aria-label="Close export modal"
            className="size-11 sm:size-10 inline-grid place-items-center shrink-0 rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="export-body min-h-0 p-3.5 sm:p-5 space-y-4 overflow-y-auto overscroll-contain">
          {cancellation && !isExporting && (
            <div className="export-cancelled" role="status">{cancellation}</div>
          )}
          {!isExporting && results.length === 0 && (
            <>
              <LowStorageBanner active={isOpen} />

              {pendingFallback && (
                <div
                  role="alert"
                  data-testid="webm-fallback-disclosure"
                  className="rounded-[var(--radius-md)] bg-[var(--status-warning)]/10 border border-[var(--status-warning)]/35 p-3.5 space-y-2.5 text-xs text-[var(--text-primary)]"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-[var(--status-warning-text)] shrink-0 mt-0.5" />
                    <div className="space-y-1 min-w-0">
                      <p className="font-semibold text-[var(--status-warning-text)]">
                        {pendingFallback.disclosure.title}
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                        {pendingFallback.disclosure.summary}
                      </p>
                      <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-[var(--text-secondary)]">
                        {pendingFallback.disclosure.differences.map((diff) => (
                          <li key={diff}>{diff}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    {pendingFallback.disclosure.reasonKind === 'encoder' && (
                      <button
                        type="button"
                        data-testid="retry-mp4-btn"
                        onClick={() => {
                          setPendingFallback(null);
                          void handleStartExport(false);
                        }}
                        className="px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-primary)] cursor-pointer"
                      >
                        Retry MP4
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid="cancel-webm-fallback-btn"
                      onClick={() => setPendingFallback(null)}
                      className="px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-secondary)] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      data-testid="accept-webm-fallback-btn"
                      onClick={() => {
                        const mode = pendingFallback.mode;
                        setPendingFallback(null);
                        if (mode === 'mp4') {
                          setFormat('webm');
                        }
                        void handleStartExport(true);
                      }}
                      className="px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Export as WebM (.webm)
                    </button>
                  </div>
                </div>
              )}

              {exportError && !pendingFallback && (
                <div
                  role="alert"
                  className="rounded-[var(--radius-md)] bg-[var(--status-danger)]/10 border border-[var(--status-danger)]/35 p-3 flex items-center justify-between gap-3 text-xs text-[var(--status-danger-text)]"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertTriangle className="w-4 h-4 text-[var(--status-danger-text)] shrink-0 mt-0.5" />
                    <span className="break-words">{exportError}</span>
                  </div>
                  {category !== 'queue' && (
                    <button
                      type="button"
                      onClick={() => void handleStartExport()}
                      className="px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--status-danger)] hover:opacity-90 text-white font-semibold text-[11px] shrink-0 cursor-pointer"
                    >
                      Retry Export
                    </button>
                  )}
                </div>
              )}

              {category === 'video' &&
                format === 'mp4' &&
                webCodecsReady === true &&
                mp4AudioSupport === null &&
                projectExpectsAudio(project) && (
                  <div
                    role="alert"
                    data-testid="export-audio-warning"
                    className="rounded-[var(--radius-md)] bg-[var(--status-warning)]/10 border border-[var(--status-warning)]/35 p-3 space-y-2.5 text-xs text-[var(--text-primary)]"
                  >
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-[var(--status-warning-text)] shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="font-medium text-[var(--status-warning-text)]">
                          MP4 audio encoding is unavailable in this browser
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                          Neither AAC nor Opus WebCodecs AudioEncoder is supported here. Export WebM
                          or WAV Audio to preserve your audio track, or opt in to silent video-only MP4.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <label className="inline-flex items-center gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer">
                        <input
                          type="checkbox"
                          data-testid="allow-silent-mp4-checkbox"
                          checked={allowSilentFallback}
                          onChange={(e) => setAllowSilentFallback(e.target.checked)}
                          className="accent-[var(--action-primary)] w-3.5 h-3.5 cursor-pointer"
                        />
                        Allow silent MP4 export (omit audio)
                      </label>
                      <button
                        type="button"
                        data-testid="switch-webm-audio-btn"
                        onClick={() => setFormat('webm')}
                        className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-primary)] cursor-pointer"
                      >
                        Switch to WebM (with audio)
                      </button>
                    </div>
                  </div>
                )}

              {category === 'video' &&
                format === 'mp4' &&
                webCodecsReady === true &&
                mp4AudioSupport &&
                mp4AudioSupport !== 'checking' &&
                mp4AudioSupport.muxerCodec === 'opus' &&
                projectExpectsAudio(project) && (
                  <div
                    role="status"
                    data-testid="export-opus-audio-notice"
                    className="rounded-[var(--radius-md)] bg-[var(--action-primary)]/10 border border-[var(--action-primary)]/35 p-3 space-y-2 text-xs text-[var(--text-primary)]"
                  >
                    <p className="font-medium text-[var(--text-accent)]">
                      Using Opus audio inside MP4 (AAC unavailable in this browser)
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                      Audio will be preserved using open-source Opus at 48 kHz. Modern Chrome,
                      Edge, Firefox, and VLC play Opus-in-MP4 cleanly; older players that require
                      AAC may play video only. Switch to WebM if preferred.
                    </p>
                    <button
                      type="button"
                      data-testid="opus-switch-webm-btn"
                      onClick={() => setFormat('webm')}
                      className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-primary)] cursor-pointer"
                    >
                      Switch to WebM
                    </button>
                  </div>
                )}

              {/* 1. Output Category Switcher */}
              <div
                role="group"
                aria-label="Output category"
                className="flex items-center gap-1 overflow-x-auto pb-1 text-xs"
              >
                {(
                  [
                    { id: 'video', label: 'Video', icon: Film },
                    { id: 'audio', label: 'Audio', icon: Music },
                    { id: 'image', label: 'Image', icon: ImageIcon },
                    { id: 'subtitles', label: 'Subtitles', icon: Captions },
                    { id: 'archive', label: 'Archive', icon: Archive },
                    { id: 'queue', label: `Queue${queueJobs.length ? ` (${queueJobs.length})` : ''}`, icon: ListChecks },
                  ] as const
                ).map((cat) => {
                  const Icon = cat.icon;
                  const active = category === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      data-testid={`export-category-${cat.id}`}
                      aria-pressed={active}
                      onClick={() => setCategory(cat.id)}
                      className={`shrink-0 min-h-9 px-2.5 py-1.5 rounded-[var(--radius-sm)] border font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        active
                          ? 'bg-[var(--action-primary)]/18 border-[var(--action-primary)] text-[var(--text-primary)]'
                          : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                      {cat.label}
                    </button>
                  );
                })}
              </div>

              {category === 'video' && (
                <div
                  role="group"
                  aria-label="Export format"
                  className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-[var(--radius-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
                >
                  <button
                    type="button"
                    aria-pressed={format === 'mp4'}
                    onClick={() => setFormat('mp4')}
                    className={`min-h-9 py-2 rounded-[var(--radius-sm)] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      format === 'mp4'
                        ? 'bg-[var(--action-primary)] text-white'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Film className="w-3.5 h-3.5" />
                    MP4 Video
                  </button>
                  <button
                    type="button"
                    aria-pressed={format === 'webm'}
                    onClick={() => setFormat('webm')}
                    className={`min-h-9 py-2 rounded-[var(--radius-sm)] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      format === 'webm'
                        ? 'bg-[var(--action-primary)] text-white'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Film className="w-3.5 h-3.5" />
                    WebM
                  </button>
                  <button
                    type="button"
                    aria-pressed={format === 'gif'}
                    onClick={() => setFormat('gif')}
                    className={`min-h-9 py-2 rounded-[var(--radius-sm)] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      format === 'gif'
                        ? 'bg-[var(--action-primary)] text-white'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <FileImage className="w-3.5 h-3.5" />
                    GIF
                  </button>
                  <button
                    type="button"
                    aria-pressed={format === 'batch'}
                    onClick={() => setFormat('batch')}
                    className={`min-h-9 py-2 rounded-[var(--radius-sm)] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      format === 'batch'
                        ? 'bg-[var(--action-primary)] text-white'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    Batch Pack
                  </button>
                </div>
              )}

              {/* Output Filename & Range selector (shown across applicable output categories) */}
              {category !== 'queue' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="space-y-1">
                    <label htmlFor="export-filename-input" className="text-[11px] text-[var(--text-secondary)] block">
                      Output Filename
                    </label>
                    <input
                      id="export-filename-input"
                      data-testid="export-filename-input"
                      type="text"
                      value={outputFilename}
                      onChange={(e) => setOutputFilename(e.target.value)}
                      placeholder={defaultStem}
                      className="w-full min-h-9 px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                    />
                  </div>
                  {(category === 'video' || category === 'audio' || category === 'subtitles') &&
                    format !== 'batch' && (
                      <div className="space-y-1">
                        <label htmlFor="export-range-select" className="text-[11px] text-[var(--text-secondary)] block">
                          Export Range
                        </label>
                        <select
                          id="export-range-select"
                          data-testid="export-range-select"
                          value={rangeMode}
                          onChange={(e) => setRangeMode(e.target.value as ExportRangeMode)}
                          className="w-full min-h-9 px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                        >
                          <option value="full">Entire Project</option>
                          <option value="range">Selected Timeline Range</option>
                          {project.chapters && project.chapters.length > 0 && (
                            <option value="chapter">Individual Chapter</option>
                          )}
                          <option value="clip">Individual Clip</option>
                        </select>
                      </div>
                    )}
                </div>
              )}

              {rangeMode === 'range' &&
                (category === 'video' || category === 'audio' || category === 'subtitles') &&
                format !== 'batch' && (
                  <div className="p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] grid grid-cols-2 gap-2 text-xs">
                    <div className="space-y-1">
                      <label htmlFor="export-range-start" className="text-[11px] text-[var(--text-secondary)] block">
                        Start (seconds)
                      </label>
                      <input
                        id="export-range-start"
                        data-testid="export-range-start"
                        type="number"
                        step="0.1"
                        min="0"
                        value={rangeStartSec}
                        onChange={(e) => setRangeStartSec(e.target.value)}
                        className="w-full px-2 py-1 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] tabular-nums"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="export-range-end" className="text-[11px] text-[var(--text-secondary)] block">
                        End (seconds)
                      </label>
                      <input
                        id="export-range-end"
                        data-testid="export-range-end"
                        type="number"
                        step="0.1"
                        min="0.25"
                        value={rangeEndSec}
                        onChange={(e) => setRangeEndSec(e.target.value)}
                        className="w-full px-2 py-1 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] tabular-nums"
                      />
                    </div>
                  </div>
                )}

              {rangeMode === 'chapter' &&
                project.chapters &&
                project.chapters.length > 0 &&
                (category === 'video' || category === 'audio' || category === 'subtitles') &&
                format !== 'batch' && (
                  <div className="space-y-1 text-xs">
                    <label htmlFor="export-chapter-select" className="text-[11px] text-[var(--text-secondary)] block">
                      Select Chapter
                    </label>
                    <select
                      id="export-chapter-select"
                      data-testid="export-chapter-select"
                      value={selectedChapterId}
                      onChange={(e) => setSelectedChapterId(e.target.value)}
                      className="w-full min-h-9 px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                    >
                      {project.chapters.map((ch, idx) => (
                        <option key={ch.id} value={ch.id}>
                          {idx + 1}. {ch.title} ({(ch.timeMs / 1000).toFixed(1)}s)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

              {rangeMode === 'clip' &&
                (category === 'video' || category === 'audio' || category === 'subtitles') &&
                format !== 'batch' && (
                  <div className="space-y-1 text-xs">
                    <label htmlFor="export-clip-select" className="text-[11px] text-[var(--text-secondary)] block">
                      Select Clip
                    </label>
                    <select
                      id="export-clip-select"
                      data-testid="export-clip-select"
                      value={selectedClipId}
                      onChange={(e) => setSelectedClipId(e.target.value)}
                      className="w-full min-h-9 px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                    >
                      {project.clips.map((c, idx) => {
                        const b = getClipTimelineBounds(project.clips, idx);
                        return (
                          <option key={c.id} value={c.id}>
                            Clip {idx + 1} ({(b.startMs / 1000).toFixed(1)}s – {(b.endMs / 1000).toFixed(1)}s)
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}

              {/* VIDEO CATEGORY */}
              {category === 'video' && (
                <>
                  {(format === 'mp4' || format === 'webm') && (
                    <div className="space-y-3 text-xs">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[var(--text-secondary)]">Resolution</label>
                          {aspectRatioOverride && aspectRatioOverride !== 'auto' && (
                            <button
                              type="button"
                              onClick={() => setAspectRatioOverride(undefined)}
                              className="text-[11px] text-[var(--text-accent)] hover:underline cursor-pointer"
                            >
                              Reset output aspect ({project.canvasStyle.aspectRatio})
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-4 gap-2">
                          {(['720p', '1080p', '1440p', '4k'] as ExportResolution[]).map((res) => (
                            <button
                              key={res}
                              aria-pressed={resolution === res}
                              type="button"
                              onClick={() => setResolution(res)}
                              className={`min-h-9 py-2 rounded-[var(--radius-sm)] border font-medium uppercase cursor-pointer transition-colors ${
                                resolution === res
                                  ? 'bg-[var(--action-primary)]/18 border-[var(--action-primary)] text-[var(--text-primary)]'
                                  : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {res}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[var(--text-secondary)] block">Frame Rate</label>
                        <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                          {([24, 25, 30, 50, 60] as ExportFps[]).map((f) => (
                            <button
                              key={f}
                              aria-pressed={fps === f}
                              type="button"
                              onClick={() => setFps(f)}
                              className={`min-h-9 py-2 rounded-[var(--radius-sm)] border font-medium cursor-pointer transition-colors ${
                                fps === f
                                  ? 'bg-[var(--action-primary)]/18 border-[var(--action-primary)] text-[var(--text-primary)]'
                                  : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {f} fps
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[var(--text-secondary)] block">Bitrate Quality</label>
                        <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                          {(
                            [
                              { id: 'draft', label: 'Draft' },
                              { id: 'standard', label: 'Standard' },
                              { id: 'high', label: 'High' },
                              { id: 'lossless', label: 'Maximum' },
                              { id: 'custom', label: 'Custom' },
                            ] as const
                          ).map((q) => (
                            <button
                              key={q.id}
                              aria-pressed={quality === q.id}
                              type="button"
                              onClick={() => {
                                setQuality(q.id);
                                if (q.id === 'draft') {
                                  setResolution('720p');
                                  setFps(30);
                                }
                              }}
                              className={`min-h-9 py-2 px-2 rounded-[var(--radius-sm)] border text-xs font-medium cursor-pointer transition-colors ${
                                quality === q.id
                                  ? 'bg-[var(--action-primary)]/18 border-[var(--action-primary)] text-[var(--text-primary)]'
                                  : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {q.label}
                            </button>
                          ))}
                        </div>
                        {quality === 'lossless' && (
                          <p className="text-[11px] text-[var(--text-muted)]">
                            Highest available bitrate. Larger files with reduced compression artifacts.
                          </p>
                        )}
                        {quality === 'custom' && (
                          <div className="p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <label htmlFor="custom-bitrate-input" className="text-[11px] text-[var(--text-secondary)]">
                                Target Video Bitrate (Mbps, VBR {MIN_CUSTOM_BITRATE_MBPS}–{MAX_CUSTOM_BITRATE_MBPS})
                              </label>
                              <input
                                id="custom-bitrate-input"
                                data-testid="custom-bitrate-input"
                                type="number"
                                min={MIN_CUSTOM_BITRATE_MBPS}
                                max={MAX_CUSTOM_BITRATE_MBPS}
                                step="0.5"
                                value={customBitrateMbps}
                                onChange={(e) =>
                                  setCustomBitrateMbps(
                                    validateCustomBitrateMbps(parseFloat(e.target.value), resolution, fps)
                                  )
                                }
                                className="w-20 px-2 py-1 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs text-right tabular-nums text-[var(--text-primary)]"
                              />
                            </div>
                            <p className="text-[10px] text-[var(--text-muted)]">
                              Target bitrate guides browser VBR rate control; actual output size depends on scene motion.
                            </p>
                          </div>
                        )}
                      </div>

                      {activeTranscriptCues > 0 && (
                        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              data-testid="burn-captions-checkbox"
                              checked={includeCaptions}
                              onChange={(e) => setIncludeCaptions(e.target.checked)}
                              className="accent-[var(--action-primary)] w-3.5 h-3.5 cursor-pointer"
                            />
                            <span>
                              {captionsWillBurnIn
                                ? 'Burn styled captions into video frames'
                                : project.captionConfig?.enabled
                                ? 'Export clean video (captions omitted from video frames)'
                                : 'Captions currently disabled in Studio'}
                            </span>
                          </label>
                          <button
                            type="button"
                            onClick={() => setCategory('subtitles')}
                            className="text-[var(--text-accent)] hover:underline shrink-0 cursor-pointer"
                          >
                            Export .SRT/.VTT
                          </button>
                        </div>
                      )}

                      <p className="text-[11px] text-[var(--text-muted)]">
                        Depends on scene motion and encoder rate control · {expectsAudio ? 'Includes audio mix' : 'Video only'}
                        {sizeRange && <> · Est. temp storage ~{formatBytes(estimateConservativeOpfsRequirementBytes(sizeRange.highBytes))}</>}
                      </p>

                      {format === 'mp4' && (
                        <label className="flex items-center justify-between px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] cursor-pointer">
                          <span>Stream Directly to Disk (OPFS Streaming for 4K / Long Clips)</span>
                          <input
                            type="checkbox"
                            checked={
                              streamToDisk ||
                              estimateExportBytes(
                                resolvedRange.durationMs,
                                { resolution, fps, quality, customBitrateMbps },
                                projectExpectsAudio(project)
                              ) >
                                150 * 1024 * 1024
                            }
                            onChange={(e) => setStreamToDisk(e.target.checked)}
                            className="accent-[var(--action-primary)] w-3.5 h-3.5 cursor-pointer"
                          />
                        </label>
                      )}

                      <AdvancedSection title="Advanced Encoder & Capability Info">
                        <div className="space-y-2 text-xs">
                          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                            <span className="flex items-center gap-2 text-[var(--text-secondary)] shrink-0">
                              <Cpu className="w-4 h-4 text-[var(--text-accent)]" />
                              Encoder Engine
                            </span>
                            {format === 'webm' ? (
                              <span className="px-2 py-0.5 rounded-full bg-[var(--action-primary)]/15 text-[var(--text-accent)] border border-[var(--action-primary)]/30 font-medium text-right">
                                MediaRecorder WebM ({preferredWebmCodec.toUpperCase()} + Opus)
                              </span>
                            ) : webCodecsReady === null ? (
                              <span className="text-[var(--text-muted)]">Checking...</span>
                            ) : webCodecsReady ? (
                              <span className="px-2 py-0.5 rounded-full bg-[var(--status-success)]/15 text-[var(--status-success-text)] border border-[var(--status-success)]/30 font-medium text-right">
                                WebCodecs H.264 MP4
                                {mp4AudioSupport && mp4AudioSupport !== 'checking'
                                  ? ` + ${mp4AudioSupport.muxerCodec.toUpperCase()}`
                                  : mp4AudioSupport === null
                                  ? ' (video only)'
                                  : ''}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-[var(--status-warning)]/15 text-[var(--status-warning-text)] border border-[var(--status-warning)]/30 font-medium flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3" />
                                WebCodecs MP4 unavailable
                              </span>
                            )}
                          </div>

                          {format === 'webm' && (
                            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                              <span className="text-[var(--text-secondary)]">WebM Video Codec</span>
                              <select
                                aria-label="WebM video codec"
                                value={preferredWebmCodec}
                                onChange={(e) =>
                                  setPreferredWebmCodec(e.target.value as 'auto' | 'vp9' | 'vp8')
                                }
                                className="px-2 py-1 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-primary)]"
                              >
                                <option value="auto">Auto (VP9 preferred)</option>
                                {capabilities?.webmVp9Supported !== false && (
                                  <option value="vp9">VP9 (WebM)</option>
                                )}
                                {capabilities?.webmVp8Supported !== false && (
                                  <option value="vp8">VP8 (Legacy WebM)</option>
                                )}
                              </select>
                            </div>
                          )}

                          <p className="text-[10px] text-[var(--text-muted)] leading-relaxed">
                            Hardware acceleration preference:{' '}
                            {capabilities?.mp4H264HardwarePreferred
                              ? 'Requested (`prefer-hardware` supported; browser driver confirms actual execution internally).'
                              : 'Software or browser default path.'}{' '}
                            AV1/HEVC/ProRes and external FFmpeg WASM runtimes are omitted to keep local offline exports lean and CSP-strict.
                          </p>
                        </div>
                      </AdvancedSection>
                    </div>
                  )}

                  {format === 'gif' && (
                    <div className="space-y-3 text-xs">
                      <div className="space-y-1.5">
                        <label className="text-[var(--text-secondary)] block">GIF Width</label>
                        <div className="grid grid-cols-3 gap-2">
                          {([480, 720, 1080] as const).map((w) => (
                            <button
                              key={w}
                              onClick={() => setGifWidth(w)}
                              className={`min-h-9 py-2 rounded-[var(--radius-sm)] border font-medium cursor-pointer transition-colors ${
                                gifWidth === w
                                  ? 'bg-[var(--action-primary)]/18 border-[var(--action-primary)] text-[var(--text-primary)]'
                                  : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {w}px
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[var(--text-secondary)] block">GIF Frame Rate</label>
                        <div className="grid grid-cols-3 gap-2">
                          {([10, 15, 24] as const).map((f) => (
                            <button
                              key={f}
                              onClick={() => setGifFps(f)}
                              aria-pressed={gifFps === f}
                              className={`min-h-9 py-2 rounded-[var(--radius-sm)] border font-medium cursor-pointer transition-colors ${
                                gifFps === f
                                  ? 'bg-[var(--action-primary)]/18 border-[var(--action-primary)] text-[var(--text-primary)]'
                                  : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {f} fps
                            </button>
                          ))}
                        </div>
                      </div>

                      <label className="flex items-center justify-between px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] cursor-pointer">
                        <span className="text-[var(--text-primary)]">Infinite Loop</span>
                        <input
                          type="checkbox"
                          checked={gifLoop}
                          onChange={(e) => setGifLoop(e.target.checked)}
                          className="accent-[var(--action-primary)] w-4 h-4"
                        />
                      </label>

                      {(() => {
                        const gEst = estimateGifOutputBytes(resolvedRange.durationMs, gifWidth, gifFps);
                        return (
                          <p className="px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                            GIF uses 256-color palette quantization (~{formatBytes(gEst.lowBytes)} – {formatBytes(gEst.highBytes)}) and has no audio track. Keep GIF clips short or use 480px/720px for smaller files.
                          </p>
                        );
                      })()}
                    </div>
                  )}

                  {format === 'batch' && (
                    <div className="space-y-2 text-xs">
                      <p className="text-[var(--text-secondary)]">
                        One-click sequential export across multiple outputs (your project composition stays untouched):
                      </p>
                      <label className="flex items-center justify-between px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] cursor-pointer">
                        <span className="text-[var(--text-primary)]">16:9 1080p60 MP4 (YouTube / Web)</span>
                        <input
                          type="checkbox"
                          checked={batchInclude169}
                          onChange={(e) => setBatchInclude169(e.target.checked)}
                          className="accent-[var(--action-primary)] w-4 h-4"
                        />
                      </label>
                      <label className="flex items-center justify-between px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] cursor-pointer">
                        <span className="text-[var(--text-primary)]">9:16 Vertical 1080p60 MP4 (Reels / Shorts)</span>
                        <input
                          type="checkbox"
                          checked={batchInclude916}
                          onChange={(e) => setBatchInclude916(e.target.checked)}
                          className="accent-[var(--action-primary)] w-4 h-4"
                        />
                      </label>
                      <label className="flex items-center justify-between px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] cursor-pointer">
                        <span className="text-[var(--text-primary)]">1:1 Square 1080p60 MP4 (LinkedIn / Feed)</span>
                        <input
                          type="checkbox"
                          data-testid="batch-include-1x1"
                          checked={batchInclude11}
                          onChange={(e) => setBatchInclude11(e.target.checked)}
                          className="accent-[var(--action-primary)] w-4 h-4"
                        />
                      </label>
                      <label className="flex items-center justify-between px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] cursor-pointer">
                        <span className="text-[var(--text-primary)]">720px 15fps Loop GIF (README / Docs)</span>
                        <input
                          type="checkbox"
                          checked={batchIncludeGif}
                          onChange={(e) => setBatchIncludeGif(e.target.checked)}
                          className="accent-[var(--action-primary)] w-4 h-4"
                        />
                      </label>
                      <label className="flex items-center justify-between px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] cursor-pointer">
                        <span className="text-[var(--text-primary)]">High-Res Cover PNG Thumbnail</span>
                        <input
                          type="checkbox"
                          checked={batchIncludePng}
                          onChange={(e) => setBatchIncludePng(e.target.checked)}
                          className="accent-[var(--action-primary)] w-4 h-4"
                        />
                      </label>
                    </div>
                  )}

                  <ExportPresetPanel
                    project={project}
                    format={format}
                    resolution={resolution}
                    fps={fps}
                    quality={quality}
                    customBitrateMbps={customBitrateMbps}
                    gifWidth={gifWidth}
                    gifFps={gifFps}
                    effectiveAspectRatio={effectiveRatio}
                    selectedExportPresetId={selectedExportPresetId}
                    applyPresetRecommendedCam={applyPresetRecommendedCam}
                    customPresets={customPresets}
                    isSavingPreset={isSavingPreset}
                    newPresetName={newPresetName}
                    renamingPresetId={renamingPresetId}
                    renameDraft={renameDraft}
                    webCodecsReady={webCodecsReady}
                    aspectPreviewUrl={aspectPreviewUrl}
                    isGeneratingAspectPreview={isGeneratingAspectPreview}
                    onGenerateAspectPreview={async (aspect) => {
                      if (isGeneratingAspectPreview) return;
                      setIsGeneratingAspectPreview(true);
                      const ac = new AbortController();
                      try {
                        const res = await exportCompositeImageFrame(
                          project,
                          {
                            format: 'png',
                            timelineMs: currentTimeMs,
                            resolution: '720p',
                            aspectRatioOverride: aspect,
                            includeCaptions,
                          },
                          ac.signal
                        );
                        const nextUrl = URL.createObjectURL(res.blob);
                        if (aspectPreviewUrlRef.current) URL.revokeObjectURL(aspectPreviewUrlRef.current);
                        setAspectPreviewUrl(nextUrl);
                      } catch (err) {
                        addToast(
                          err instanceof Error ? err.message : 'Unable to preview output aspect.',
                          'error'
                        );
                      } finally {
                        setIsGeneratingAspectPreview(false);
                      }
                    }}
                    onSelectBuiltInPreset={(presetId) => {
                      if (aspectPreviewUrlRef.current) {
                        URL.revokeObjectURL(aspectPreviewUrlRef.current);
                        setAspectPreviewUrl(null);
                      }
                      const preset = PUBLISHING_EXPORT_PRESETS.find((p) => p.id === presetId);
                      if (!preset) return;
                      setSelectedExportPresetId(preset.id);
                      setFormat(preset.format);
                      setResolution(preset.resolution);
                      setFps(preset.fps);
                      if (preset.gifWidth) setGifWidth(preset.gifWidth);
                      if (preset.gifFps) setGifFps(preset.gifFps);
                      setQuality(preset.quality);
                      setAspectRatioOverride(
                        preset.aspectRatio === 'auto' ? undefined : preset.aspectRatio
                      );
                    }}
                    onSelectCustomPreset={(cp) => {
                      setSelectedExportPresetId(cp.id);
                      setFormat(cp.format);
                      setResolution(cp.resolution);
                      setFps(cp.fps);
                      if (cp.gifWidth) setGifWidth(cp.gifWidth);
                      if (cp.gifFps) setGifFps(cp.gifFps);
                      setQuality(cp.quality);
                      if (cp.customBitrateMbps) setCustomBitrateMbps(cp.customBitrateMbps);
                      setAspectRatioOverride(cp.aspectRatio === 'auto' ? undefined : cp.aspectRatio);
                    }}
                    onApplyOverrideToProject={(aspect, includeRec) => {
                      if (selectedExportPresetId && includeRec) {
                        applyPublishingPreset(selectedExportPresetId, true);
                      } else {
                        updateCanvasStyle({ aspectRatio: aspect });
                      }
                      addToast(`Applied ${aspect} aspect ratio to saved project.`, 'success');
                    }}
                    onSetApplyPresetRecommendedCam={setApplyPresetRecommendedCam}
                    onSetCustomPresets={setCustomPresets}
                    onSetSelectedExportPresetId={setSelectedExportPresetId}
                    onSetIsSavingPreset={setIsSavingPreset}
                    onSetNewPresetName={setNewPresetName}
                    onSetRenamingPresetId={setRenamingPresetId}
                    onSetRenameDraft={setRenameDraft}
                    onToast={addToast}
                  />
                </>
              )}

              {/* AUDIO-ONLY CATEGORY */}
              {category === 'audio' && (
                <div className="space-y-3 text-xs" data-testid="export-audio-panel">
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'wav', label: 'WAV PCM' },
                        { id: 'm4a', label: 'M4A (AAC/Opus)', disabled: mp4AudioSupport === null },
                        { id: 'webm-opus', label: 'Opus WebM' },
                      ] as const
                    ).map((af) => (
                      <button
                        key={af.id}
                        aria-pressed={audioFormat === af.id}
                        type="button"
                        data-testid={`audio-format-${af.id}`}
                        disabled={'disabled' in af && af.disabled}
                        onClick={() => setAudioFormat(af.id)}
                        className={`min-h-9 py-2 px-2 rounded-[var(--radius-sm)] border font-medium cursor-pointer transition-colors disabled:opacity-45 ${
                          audioFormat === af.id
                            ? 'bg-[var(--action-primary)]/18 border-[var(--action-primary)] text-[var(--text-primary)]'
                            : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {af.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label htmlFor="audio-sample-rate" className="text-[11px] text-[var(--text-secondary)] block">
                        Sample Rate
                      </label>
                      <select
                        id="audio-sample-rate"
                        data-testid="audio-sample-rate"
                        value={audioSampleRate}
                        onChange={(e) => setAudioSampleRate(Number(e.target.value) as 44100 | 48000)}
                        className="w-full min-h-9 px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                      >
                        <option value={48000}>48 kHz (Video Standard)</option>
                        <option value={44100}>44.1 kHz (Audio / CD)</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="audio-channels" className="text-[11px] text-[var(--text-secondary)] block">
                        Channels
                      </label>
                      <select
                        id="audio-channels"
                        data-testid="audio-channels"
                        value={audioChannels}
                        onChange={(e) => setAudioChannels(Number(e.target.value) as 1 | 2)}
                        className="w-full min-h-9 px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                      >
                        <option value={2}>Stereo (2 channels)</option>
                        <option value={1}>Mono (1 channel downmix)</option>
                      </select>
                    </div>
                  </div>

                  <div className="px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1 text-[11px] text-[var(--text-secondary)]">
                    <div className="flex items-center justify-between">
                      <span>Estimated audio size</span>
                      <span className="font-mono text-[var(--text-primary)]">
                        ~{formatBytes(
                          estimateAudioOutputBytes(
                            resolvedRange.durationMs,
                            audioFormat,
                            audioSampleRate,
                            audioChannels
                          )
                        )}
                      </span>
                    </div>
                    <p className="text-[10px] text-[var(--text-muted)]">
                      Includes non-muted source clips, voiceovers, music bed, click SFX, Voice Enhance, and fades. Muted tracks remain excluded.
                    </p>
                  </div>
                </div>
              )}

              {/* STILL IMAGE CATEGORY */}
              {category === 'image' && (
                <div className="space-y-3 text-xs" data-testid="export-image-panel">
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'png', label: 'PNG (Lossless)' },
                        { id: 'jpeg', label: 'JPEG' },
                        { id: 'webp', label: 'WebP', disabled: capabilities?.webpSupported === false },
                      ] as const
                    ).map((im) => (
                      <button
                        key={im.id}
                        aria-pressed={imageFormat === im.id}
                        type="button"
                        data-testid={`image-format-${im.id}`}
                        disabled={'disabled' in im && im.disabled}
                        onClick={() => setImageFormat(im.id)}
                        className={`min-h-9 py-2 rounded-[var(--radius-sm)] border font-medium cursor-pointer transition-colors disabled:opacity-45 ${
                          imageFormat === im.id
                            ? 'bg-[var(--action-primary)]/18 border-[var(--action-primary)] text-[var(--text-primary)]'
                            : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {im.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label htmlFor="image-frame-sec" className="text-[11px] text-[var(--text-secondary)] block">
                        Frame Timestamp (sec)
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          id="image-frame-sec"
                          data-testid="image-frame-sec"
                          type="number"
                          step="0.05"
                          min="0"
                          value={imageFrameSec}
                          onChange={(e) => setImageFrameSec(e.target.value)}
                          className="w-full min-h-9 px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs tabular-nums text-[var(--text-primary)]"
                        />
                        <button
                          type="button"
                          onClick={() => setImageFrameSec((currentTimeMs / 1000).toFixed(2))}
                          className="px-2 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] shrink-0 cursor-pointer"
                        >
                          Playhead
                        </button>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[var(--text-secondary)] block">Resolution</label>
                      <select
                        aria-label="Image resolution"
                        value={resolution}
                        onChange={(e) => setResolution(e.target.value as ExportResolution)}
                        className="w-full min-h-9 px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                      >
                        <option value="720p">720p</option>
                        <option value="1080p">1080p</option>
                        <option value="1440p">1440p</option>
                        <option value="4k">4K</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* SUBTITLES CATEGORY */}
              {category === 'subtitles' && (
                <div className="space-y-3 text-xs" data-testid="export-subtitles-panel">
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'srt', label: 'SubRip (.srt)' },
                        { id: 'vtt', label: 'WebVTT (.vtt)' },
                        { id: 'txt', label: 'Transcript (.txt)' },
                      ] as const
                    ).map((sf) => (
                      <button
                        key={sf.id}
                        aria-pressed={subtitleFormat === sf.id}
                        type="button"
                        data-testid={`subtitle-format-${sf.id}`}
                        onClick={() => setSubtitleFormat(sf.id)}
                        className={`min-h-9 py-2 rounded-[var(--radius-sm)] border font-medium cursor-pointer transition-colors ${
                          subtitleFormat === sf.id
                            ? 'bg-[var(--action-primary)]/18 border-[var(--action-primary)] text-[var(--text-primary)]'
                            : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {sf.label}
                      </button>
                    ))}
                  </div>

                  {subtitleFormat === 'txt' && (
                    <label className="flex items-center justify-between px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] cursor-pointer">
                      <span className="text-[var(--text-primary)]">Include timestamps in plain text</span>
                      <input
                        type="checkbox"
                        checked={includeTxtTimestamps}
                        onChange={(e) => setIncludeTxtTimestamps(e.target.checked)}
                        className="accent-[var(--action-primary)] w-4 h-4"
                      />
                    </label>
                  )}

                  {activeTranscriptCues === 0 ? (
                    <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--status-warning)]/10 border border-[var(--status-warning)]/35 text-[11px] text-[var(--status-warning-text)]">
                      No captions or transcript entries exist in this project yet. Open the{' '}
                      <strong>Captions</strong> tab in Studio to generate captions or import an `.srt`/`.vtt` file.
                    </div>
                  ) : (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Uses your edited timeline timing (deleted cuts are omitted and selected-range timestamps rebase cleanly to 00:00). Note: standalone subtitle files do not modify or embed muxed tracks inside MP4 containers.
                    </p>
                  )}
                </div>
              )}

              {/* EDITABLE PROJECT ARCHIVE CATEGORY */}
              {category === 'archive' && (
                <div className="space-y-3 text-xs" data-testid="export-archive-panel">
                  <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5">
                    <p className="font-medium text-[var(--text-primary)]">Portable .framely Editable Archive</p>
                    <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                      Bundles `project.json` and your original source media into a standard store-mode ZIP archive for backup or moving projects between browsers.
                    </p>
                  </div>
                  {projectHasPrivacyOverlays(project) && (
                    <div
                      role="alert"
                      className="p-3 rounded-[var(--radius-sm)] bg-[var(--status-warning)]/10 border border-[var(--status-warning)]/35 text-[11px] text-[var(--status-warning-text)]"
                    >
                      {UNREDACTED_ARCHIVE_WARNING}
                    </div>
                  )}
                </div>
              )}

              {/* QUEUE CATEGORY */}
              {category === 'queue' && (
                <ExportQueuePanel
                  jobs={queueJobs}
                  isRunning={isExporting}
                  hasCaptions={activeTranscriptCues > 0}
                  hasChapters={(project.chapters?.length ?? 0) > 0}
                  onAddCurrentConfigJob={enqueueJob}
                  onAddAllChaptersJobs={enqueueAllChapters}
                  onRemoveJob={(id) => setQueueJobs((prev) => prev.filter((j) => j.id !== id))}
                  onMoveJob={(id, dir) => {
                    setQueueJobs((prev) => {
                      const idx = prev.findIndex((j) => j.id === id);
                      if (idx === -1) return prev;
                      const target = idx + dir;
                      if (target < 0 || target >= prev.length) return prev;
                      const copy = [...prev];
                      const [moved] = copy.splice(idx, 1);
                      copy.splice(target, 0, moved);
                      return copy;
                    });
                  }}
                  onRetryJob={(id) =>
                    setQueueJobs((prev) =>
                      prev.map((j) => (j.id === id ? { ...j, status: 'queued', errorMessage: undefined } : j))
                    )
                  }
                  onRunQueue={() => void handleRunQueue()}
                  onClearDoneJobs={() =>
                    setQueueJobs((prev) => prev.filter((j) => j.status === 'queued' || j.status === 'running'))
                  }
                />
              )}

              <AdvancedSection title={`Export History (${historyEntries.length})`}>
                <ExportHistoryPanel
                  entries={historyEntries}
                  onRemoveEntry={(id) => setHistoryEntries(removeExportHistoryEntry(id))}
                  onClearAll={() => setHistoryEntries(clearExportHistory())}
                />
              </AdvancedSection>
            </>
          )}

          {isExporting && (
            <div className="space-y-4 py-2" role="status" aria-live="polite">
              {batchStatus && (
                <div className="space-y-1.5">
                  <div className="px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--action-primary)]/15 border border-[var(--action-primary)]/30 text-xs font-medium text-[var(--text-accent)]">
                    {batchStatus}
                  </div>
                  {batchQueue.length > 0 && (
                    <ul className="space-y-1 text-[11px]" data-testid="batch-queue-status">
                      {batchQueue.map((q) => (
                        <li
                          key={q.label}
                          className="flex items-center justify-between px-2.5 py-1 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
                        >
                          <span className="truncate text-[var(--text-secondary)]">{q.label}</span>
                          <span
                            className={`ml-2 font-medium capitalize shrink-0 ${
                              q.status === 'done'
                                ? 'text-[var(--status-success-text)]'
                                : q.status === 'running'
                                ? 'text-[var(--text-accent)]'
                                : q.status === 'failed'
                                ? 'text-[var(--status-danger-text)]'
                                : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {q.status}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between text-xs gap-2">
                <span className="flex items-center gap-2 text-[var(--text-primary)] font-medium min-w-0 truncate">
                  <Loader2 className="w-4 h-4 motion-safe:animate-spin text-[var(--text-accent)] shrink-0" />
                  {statusPhaseLabel}
                </span>
                <span className="font-mono text-[var(--text-accent)] font-semibold flex items-center gap-2 shrink-0">
                  {progress?.speedMultiplier && progress.speedMultiplier > 0 && (
                    <span className="text-[11px] text-[var(--status-success-text)] font-normal">
                      {progress.speedMultiplier.toFixed(1)}x realtime
                    </span>
                  )}
                  <span>{Math.min(99, progress?.percent ?? 0)}%</span>
                </span>
              </div>

              <div role="progressbar" aria-label="Export progress" aria-valuenow={Math.min(99, progress?.percent ?? 0)} className="h-2.5 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-subtle)] overflow-hidden">
                <div
                  className="h-full bg-[var(--action-primary)] transition-all duration-150"
                  style={{ width: `${Math.min(99, progress?.percent ?? 0)}%` }}
                />
              </div>

              {progress && (
                <div className="grid grid-cols-3 gap-2 text-xs font-mono text-[var(--text-secondary)]">
                  <div className="px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                    <span className="block text-[10px] text-[var(--text-muted)] uppercase">
                      {category === 'audio' ? 'Chunks' : 'Frames'}
                    </span>
                    {progress.currentFrame} / {progress.totalFrames}
                  </div>
                  <div className="px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                    <span className="block text-[10px] text-[var(--text-muted)] uppercase">Elapsed</span>
                    {formatMs(progress.elapsedMs)}
                  </div>
                  <div className="px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                    <span className="block text-[10px] text-[var(--text-muted)] uppercase">ETA</span>
                    {formatMs(progress.etaMs)}
                  </div>
                </div>
              )}

              <p className="text-[11px] text-[var(--text-muted)]">
                Keep this browser tab open until rendering and file validation finish. If encoding feels slow, lower resolution or frame rate.
              </p>

              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="w-full min-h-11 py-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                Cancel Export
              </button>
            </div>
          )}

          {results.length > 0 && (
            <div className="space-y-4" role="status" aria-live="polite">
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {results.map((item) => (
                  <div
                    key={item.filename}
                    className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-chrome)] border border-[var(--border-subtle)] space-y-1.5"
                  >
                    <div className="flex items-center gap-3">
                      <CheckCircle2 className="w-5 h-5 text-[var(--status-success-text)] shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                          {item.filename}
                        </p>
                        <p className="text-xs text-[var(--status-success-text)] tabular-nums">
                          Measured output: {formatBytes(item.blob.size)} · rendered in{' '}
                          {(item.elapsedMs / 1000).toFixed(1)}s
                          {item.hasAudioTrack !== undefined &&
                            ` · ${
                              item.hasAudioTrack
                                ? `Audio (${item.audioCodec?.toUpperCase() ?? 'Included'})`
                                : 'Video only'
                            }`}
                        </p>
                      </div>
                      {item.url && (
                        <button
                          type="button"
                          onClick={() => triggerDownload(item.url!, item.filename)}
                          className="min-h-9 px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
                        >
                          Save
                        </button>
                      )}
                      {item.url && capabilities?.webShareSupported && (
                        <button
                          type="button"
                          aria-label={`Share ${item.filename}`}
                          onClick={() => void handleShareFile(item)}
                          className="min-h-9 px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] text-xs cursor-pointer"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    {item.diagnostics && (
                      <p className="text-[11px] text-[var(--text-secondary)] pl-8">
                        {item.diagnostics.encoderLabel}
                        {item.diagnostics.throughputFps ? ` · ${item.diagnostics.throughputFps} fps avg` : ''}
                        {item.validation ? ` · ${item.validation.note}` : ''}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                {results[0]?.url && (
                  <button
                    type="button"
                    onClick={() =>
                      results.forEach((r) => r.url && triggerDownload(r.url, r.filename))
                    }
                    className="flex-1 min-h-11 py-2.5 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    {results.length > 1 ? 'Download All Again' : 'Download Again'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setResults((prev) => {
                      disposeDownloads(prev);
                      return [];
                    })
                  }
                  className="min-h-11 px-4 py-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] cursor-pointer"
                >
                  New Export
                </button>
              </div>
            </div>
          )}
        </div>

        {(category === 'video' || category === 'image') && unreviewedPrivacyMasks.length > 0 && !isExporting && results.length === 0 && (
          <div
            role="alert"
            data-testid="export-uncertain-privacy-warning"
            className="mx-3 sm:mx-4 mb-2 p-3 rounded-[var(--radius-sm)] bg-[var(--status-warning)]/10 border border-[var(--status-warning)]/35 space-y-2 text-[11px]"
          >
            <p className="font-medium text-[var(--status-warning-text)]">
              Review uncertain moving privacy mask ({unreviewedPrivacyMasks.length})
            </p>
            <p className="text-[var(--text-secondary)] leading-relaxed">
              2D mask tracking stopped early on an occlusion or scene cut and held the last box. Inspect the highlighted segment in Overlays to make sure no sensitive info is exposed.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  useProjectStore.getState().setActiveInspectorTab('overlays');
                  useProjectStore.getState().setSelectedAnnotationId(unreviewedPrivacyMasks[0].id);
                }}
                className="px-2.5 py-1 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-medium cursor-pointer"
              >
                Inspect in Overlays
              </button>
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={allowUncertainPrivacyExport}
                  onChange={(e) => {
                    setAllowUncertainPrivacyExport(e.target.checked);
                    if (e.target.checked) setExportError(null);
                  }}
                />
                <span>Export anyway (verified)</span>
              </label>
            </div>
          </div>
        )}

        {/* Footer Primary CTA */}
        {!isExporting && results.length === 0 && category !== 'queue' && (
          <div className="export-footer">
            {sizeRange && (
              <div className="size-summary">
                <span>Approximate size range ({format.toUpperCase()} VBR)</span>
                <strong data-testid="export-size-estimate" aria-live="polite">
                  ~{formatBytes(sizeRange.lowBytes)} – {formatBytes(sizeRange.highBytes)}
                </strong>
              </div>
            )}
            <div className="export-actions shrink-0 grid grid-cols-2 gap-2 border-t border-[var(--divider-subtle)] bg-[var(--bg-chrome)] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex sm:p-4">
              <button
                type="button"
                onClick={() => void handleStartExport()}
                disabled={category === 'subtitles' && activeTranscriptCues === 0}
                className="col-span-2 min-h-11 px-3 sm:flex-1 py-2.5 rounded-[var(--radius-sm)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                {category === 'audio'
                  ? `Export ${audioFormat === 'wav' ? 'WAV Audio' : audioFormat === 'm4a' ? 'M4A Audio' : 'Opus WebM Audio'}`
                  : category === 'image'
                  ? `Export ${imageFormat.toUpperCase()} Image`
                  : category === 'subtitles'
                  ? `Export ${subtitleFormat.toUpperCase()} Subtitles`
                  : category === 'archive'
                  ? 'Export .framely Archive'
                  : format === 'batch'
                  ? 'Run Batch Export Pack'
                  : format === 'gif'
                  ? 'Export Animated GIF'
                  : format === 'webm'
                  ? 'Export WebM Video'
                  : 'Export MP4 Video'}
              </button>
              <button
                type="button"
                data-testid="export-png-frame-btn"
                onClick={() => void handleCaptureThumbnailPng()}
                disabled={isCapturingPng}
                aria-busy={isCapturingPng}
                className="min-h-11 justify-center px-2.5 py-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                title="Capture current styled frame as high-res PNG"
              >
                {isCapturingPng ? (
                  <Loader2 className="w-3.5 h-3.5 motion-safe:animate-spin text-[var(--text-accent)]" />
                ) : (
                  <ImageIcon className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                )}
                {isCapturingPng ? 'Capturing PNG...' : 'PNG Frame'}
              </button>
              <button
                type="button"
                data-testid="open-thumbnail-studio-btn"
                onClick={() => {
                  setOpen(false);
                  setThumbnailModalOpen(true);
                }}
                className="min-h-11 justify-center px-2.5 py-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--action-primary)]/40 text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                title="Open interactive cover thumbnail designer"
              >
                <FileImage className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                Design Cover
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
