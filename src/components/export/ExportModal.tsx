import { useDialogFocus } from '../ui/Overlay';
import { useEffect, useRef, useState } from 'react';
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
  Plus,
  Edit3,
  Copy,
  Trash2,
  RotateCcw,
} from 'lucide-react';
import { loadMediaBlob } from '../../db/database';
import { renderFrame } from '../../engine/compositor/renderFrame';
import { getCanvasDimensions, mapTimelineToSource } from '../../engine/compositor/timelineMath';
import {
  exportAnimatedGif,
  type GifExportSettings,
} from '../../engine/export/gifExporter';
import {
  estimateExportBytes,
  estimateExportSizeRange,
  exportWithWebCodecs,
  isWebCodecsSupported,
  type ExportProgress,
} from '../../engine/export/webcodecsExporter';
import {
  buildWebmFallbackDisclosure,
  classifyExportError,
  type WebmFallbackDisclosure,
} from '../../engine/export/exportErrorClassifier';
import {
  findSupportedMp4AudioCodec,
  type Mp4AudioCodecSupport,
} from '../../engine/export/audioCodecSupport';
import { projectExpectsAudio } from '../../engine/audio/audioProcessor';
import { sanitizeExportFilename } from '../../engine/export/filenameUtils';
import { exportWithWebmFallback } from '../../engine/export/webmFallback';
import {
  clearCustomExportPresets,
  formatExportQualityLabel,
  loadCustomExportPresets,
  persistCustomExportPresets,
  PUBLISHING_EXPORT_PRESETS,
  type CustomExportPreset,
} from '../../engine/presets/exportPresets';
import { getEditedDurationMs, useProjectStore } from '../../store/useProjectStore';
import { LowStorageBanner } from '../common/LowStorageBanner';
import { AdvancedSection } from '../editor/InspectorControls';
import type {
  AspectRatio,
  ExportFps,
  ExportResolution,
  ExportSettings,
  Project,
} from '../../types/project';

type ExportFormat = 'mp4' | 'webm' | 'gif' | 'batch';

interface CompletedDownload {
  blob: Blob;
  filename: string;
  extension?: 'mp4' | 'webm';
  elapsedMs: number;
  url?: string;
  streamedToDisk?: boolean;
  hasAudioTrack?: boolean;
  audioCodec?: 'aac' | 'opus';
  audioOmittedReason?: string;
  cleanup?: () => Promise<void>;
}

function disposeDownloads(items: CompletedDownload[]): void {
  for (const item of items) {
    if (item.url) URL.revokeObjectURL(item.url);
    if (item.cleanup) void item.cleanup();
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatMs(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

async function seekPngFrame(video: HTMLVideoElement, sourceTimeMs: number): Promise<void> {
  const sourceSec = sourceTimeMs / 1000;
  const lastFrameSec = Number.isFinite(video.duration) && video.duration > 0.05
    ? video.duration - 0.03
    : sourceSec;
  const targetSec = Math.max(0, Math.min(sourceSec, lastFrameSec));
  const frameReady = () => !video.seeking && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
  if (Math.abs(video.currentTime - targetSec) <= 0.001 && frameReady()) return;

  await new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timeout);
      video.removeEventListener('seeked', checkFrame);
      video.removeEventListener('loadeddata', checkFrame);
      video.removeEventListener('error', onError);
      if (error) reject(error);
      else resolve();
    };
    const checkFrame = () => {
      if (frameReady() && Math.abs(video.currentTime - targetSec) <= 0.01) finish();
    };
    const onError = () => finish(new Error('Unable to decode the selected PNG frame.'));
    const timeout = setTimeout(() => {
      finish(new Error('The selected frame did not finish decoding. Try exporting it again.'));
    }, 8000);
    video.addEventListener('seeked', checkFrame);
    video.addEventListener('loadeddata', checkFrame);
    video.addEventListener('error', onError);
    video.currentTime = targetSec;
  });
}

export function ExportModal() {
  const isOpen = useProjectStore((s) => s.isExportModalOpen);
  const project = useProjectStore((s) => s.project);
  const currentTimeMs = useProjectStore((s) => s.currentTimeMs);
  const setOpen = useProjectStore((s) => s.setExportModalOpen);
  const setThumbnailModalOpen = useProjectStore((s) => s.setThumbnailModalOpen);
  const setIsPlaying = useProjectStore((s) => s.setIsPlaying);
  const addToast = useProjectStore((s) => s.addToast);

  const [format, setFormat] = useState<ExportFormat>('mp4');
  const [resolution, setResolution] = useState<ExportResolution>('1080p');
  const [fps, setFps] = useState<ExportFps>(60);
  const [quality, setQuality] = useState<'draft' | 'standard' | 'high' | 'lossless'>('high');
  const [streamToDisk, setStreamToDisk] = useState(false);
  const [selectedExportPresetId, setSelectedExportPresetId] = useState<string | null>(null);
  const [applyPresetRecommendedCam, setApplyPresetRecommendedCam] = useState(false);
  const [customPresets, setCustomPresets] = useState<CustomExportPreset[]>(() =>
    loadCustomExportPresets()
  );
  const [isSavingPreset, setIsSavingPreset] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [renamingPresetId, setRenamingPresetId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const applyPublishingPreset = useProjectStore((s) => s.applyPublishingPreset);
  const updateCanvasStyle = useProjectStore((s) => s.updateCanvasStyle);

  const [gifWidth, setGifWidth] = useState<GifExportSettings['width']>(720);
  const [gifFps, setGifFps] = useState<GifExportSettings['fps']>(15);
  const [gifLoop, setGifLoop] = useState(true);

  const [batchInclude169, setBatchInclude169] = useState(true);
  const [batchInclude916, setBatchInclude916] = useState(true);
  const [batchInclude11, setBatchInclude11] = useState(false);
  const [batchIncludeGif, setBatchIncludeGif] = useState(true);
  const [batchIncludePng, setBatchIncludePng] = useState(true);
  const [batchStatus, setBatchStatus] = useState('');
  const [batchQueue, setBatchQueue] = useState<
    { label: string; status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled' }[]
  >([]);

  const [webCodecsReady, setWebCodecsReady] = useState<boolean | null>(null);
  const [mp4AudioSupport, setMp4AudioSupport] = useState<Mp4AudioCodecSupport | null | 'checking'>(
    'checking'
  );
  const [allowSilentFallback, setAllowSilentFallback] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isCapturingPng, setIsCapturingPng] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [pendingFallback, setPendingFallback] = useState<{
    disclosure: WebmFallbackDisclosure;
    mode: 'mp4' | 'batch';
  } | null>(null);
  const [results, setResults] = useState<CompletedDownload[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const resultsRef = useRef<CompletedDownload[]>([]);
  resultsRef.current = results;

  useEffect(() => {
    if (isOpen) {
      setIsPlaying(false);
      setWebCodecsReady(null);
      setMp4AudioSupport('checking');
      setAllowSilentFallback(false);
      setPendingFallback(null);
      void isWebCodecsSupported(resolution, fps).then(setWebCodecsReady);
      void findSupportedMp4AudioCodec(48000, 2).then(setMp4AudioSupport);
    } else {
      setResults((prev) => {
        disposeDownloads(prev);
        return [];
      });
      setProgress(null);
      setExportError(null);
      setPendingFallback(null);
      setBatchStatus('');
      setBatchQueue([]);
      setCustomPresets(loadCustomExportPresets());
    }
  }, [isOpen, resolution, fps, setIsPlaying]);

  useEffect(() => {
    setPendingFallback(null);
  }, [format, resolution, fps]);

  useEffect(() => {
    return () => {
      disposeDownloads(resultsRef.current);
    };
  }, []);

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const handleClose = () => {
    if (isExporting) abortRef.current?.abort();
    setOpen(false);
  };
  useDialogFocus(isOpen, handleClose, dialogRef, closeRef);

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

  const ratio = project.canvasStyle.aspectRatio;
  const dimensions = getCanvasDimensions(
    ratio,
    project.media.width,
    project.media.height,
    resolution,
    project.canvasStyle.customAspectRatio
  );
  const outputSpec = format === 'gif'
    ? `GIF · ${gifWidth}px wide · ${gifFps} fps`
    : format === 'batch'
    ? `Batch pack · ${resolution.toUpperCase()} video`
    : `${format.toUpperCase()} · ${dimensions.width} × ${dimensions.height} · ${fps} fps`;
  const triggerDownload = (url: string, filename: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const renderThumbnailPngBlob = async (targetProject: Project): Promise<CompletedDownload> => {
    const startWall = performance.now();
    const urls: string[] = [];
    let sv: HTMLVideoElement | null = null;
    let wv: HTMLVideoElement | null = null;
    const loadImage = async (blobId: string | undefined) => {
      if (!blobId) return null;
      const record = await loadMediaBlob(blobId);
      if (!record) return null;
      const url = URL.createObjectURL(record.blob);
      urls.push(url);
      const image = new Image();
      image.src = url;
      try {
        await image.decode();
        return image;
      } catch {
        return null;
      }
    };
    try {
      const dims = getCanvasDimensions(
        targetProject.canvasStyle.aspectRatio,
        targetProject.media.width,
        targetProject.media.height,
        resolution,
        targetProject.canvasStyle.customAspectRatio
      );
      const mapping = mapTimelineToSource(targetProject.clips, currentTimeMs);
      const screenRec = await loadMediaBlob(mapping?.clip.sourceBlobId ?? targetProject.media.screenBlobId);
      if (!screenRec) throw new Error('Source media not found.');
      const screenUrl = URL.createObjectURL(screenRec.blob);
      urls.push(screenUrl);

      sv = document.createElement('video');
      sv.muted = true;
      sv.playsInline = true;
      sv.preload = 'auto';
      sv.src = screenUrl;
      await new Promise<void>((resolve, reject) => {
        sv!.onloadeddata = () => resolve();
        sv!.onerror = () => reject(new Error('Unable to decode video frame for PNG capture.'));
      });

      if (mapping) await seekPngFrame(sv, mapping.sourceTimeMs);

      if (targetProject.media.webcamBlobId && targetProject.webcamConfig.enabled) {
        const camRec = await loadMediaBlob(targetProject.media.webcamBlobId);
        if (camRec) {
          const camUrl = URL.createObjectURL(camRec.blob);
          urls.push(camUrl);
          wv = document.createElement('video');
          wv.muted = true;
          wv.playsInline = true;
          wv.preload = 'auto';
          wv.src = camUrl;
          await new Promise<void>((r) => {
            wv!.onloadeddata = () => r();
            wv!.onerror = () => r();
          });
          if (mapping && !wv.error) await seekPngFrame(wv, mapping.sourceTimeMs);
        }
      }

      const [logoImg, customBgImage] = await Promise.all([
        loadImage(targetProject.brandWatermark?.logoBlobId),
        loadImage(targetProject.canvasStyle.backgroundType === 'image' ? targetProject.canvasStyle.customImageId : undefined),
      ]);

      const segCam =
        wv && !wv.error && targetProject.webcamConfig.enabled && targetProject.webcamConfig.bgMode !== 'original'
          ? await import('../../engine/vision/cameraSegmenter').then(({ processWebcamFrame }) =>
              processWebcamFrame(wv!, targetProject.webcamConfig)
            )
          : null;

      const canvas = document.createElement('canvas');
      canvas.width = dims.width;
      canvas.height = dims.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Unable to create PNG canvas context.');

      renderFrame(
        ctx,
        targetProject,
        currentTimeMs,
        {
          screenVideo: sv,
          webcamVideo: wv?.error ? null : wv,
          segmentedWebcam: segCam,
          brandLogoImage: logoImg,
          customBgImage,
        },
        dims.width,
        dims.height
      );

      const pngBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png')
      );
      if (!pngBlob) throw new Error('PNG capture failed.');

      return {
        blob: pngBlob,
        filename: sanitizeExportFilename(`${targetProject.title || 'framely'}-thumbnail`, 'png'),
        elapsedMs: performance.now() - startWall,
      };
    } finally {
      if (sv) {
        sv.pause();
        sv.removeAttribute('src');
        sv.load();
      }
      if (wv) {
        wv.pause();
        wv.removeAttribute('src');
        wv.load();
      }
      urls.forEach((u) => URL.revokeObjectURL(u));
    }
  };

  const handleCaptureThumbnailPng = async () => {
    if (isCapturingPng) return;
    setExportError(null);
    setIsCapturingPng(true);
    try {
      const res = await renderThumbnailPngBlob(project);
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
    let res: CompletedDownload;
    if (useWebm) {
      res = await exportWithWebmFallback(targetProject, settings, setProgress, signal);
    } else {
      const canWc = await isWebCodecsSupported(settings.resolution, settings.fps);
      if (!canWc) {
        throw new Error(
          `WebCodecs H.264 configuration is not supported at ${settings.resolution.toUpperCase()} ${settings.fps}fps in this browser.`
        );
      }
      res = await exportWithWebCodecs(targetProject, settings, setProgress, signal);
    }

    if (suffix) {
      const dot = res.filename.lastIndexOf('.');
      const fallbackExt = res.extension === 'webm' ? '.webm' : '.mp4';
      const base = dot > 0 ? res.filename.slice(0, dot) : res.filename;
      const ext = dot > 0 ? res.filename.slice(dot) : fallbackExt;
      res = { ...res, filename: `${base}-${suffix}${ext}` };
    }
    return res;
  };

  const handleStartExport = async (confirmedWebmFallback = false) => {
    setResults((prev) => {
      disposeDownloads(prev);
      return [];
    });
    setExportError(null);
    setPendingFallback(null);
    setProgress(null);
    setBatchStatus('');

    // Gate WebCodecs unavailability upfront instead of silently substituting WebM
    if (!confirmedWebmFallback && format === 'mp4') {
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
      if (format === 'batch') {
        const videoContainerLabel = confirmedWebmFallback ? 'WebM' : 'MP4';
        const jobs: { label: string; run: () => Promise<CompletedDownload> }[] = [];

        if (batchInclude169) {
          jobs.push({
            label: `Exporting 16:9 1080p60 ${videoContainerLabel}...`,
            run: () =>
              runVideoExport(
                { ...project, canvasStyle: { ...project.canvasStyle, aspectRatio: '16:9' } },
                { resolution: '1080p', fps: 60, quality: 'high', allowSilentFallback },
                controller.signal,
                '16x9',
                confirmedWebmFallback
              ),
          });
        }
        if (batchInclude916) {
          jobs.push({
            label: `Exporting 9:16 Vertical ${videoContainerLabel}...`,
            run: () =>
              runVideoExport(
                {
                  ...project,
                  canvasStyle: {
                    ...project.canvasStyle,
                    aspectRatio: '9:16',
                  },
                },
                { resolution: '1080p', fps: 60, quality: 'high', allowSilentFallback },
                controller.signal,
                '9x16-vertical',
                confirmedWebmFallback
              ),
          });
        }
        if (batchInclude11) {
          jobs.push({
            label: `Exporting 1:1 Square 1080p60 ${videoContainerLabel}...`,
            run: () =>
              runVideoExport(
                {
                  ...project,
                  canvasStyle: {
                    ...project.canvasStyle,
                    aspectRatio: '1:1',
                  },
                },
                { resolution: '1080p', fps: 60, quality: 'high', allowSilentFallback },
                controller.signal,
                '1x1-square',
                confirmedWebmFallback
              ),
          });
        }
        if (batchIncludeGif) {
          jobs.push({
            label: 'Exporting 720px 15fps GIF...',
            run: () =>
              exportAnimatedGif(
                project,
                { width: 720, fps: 15, loop: true },
                setProgress,
                controller.signal
              ),
          });
        }
        if (batchIncludePng) {
          jobs.push({
            label: 'Capturing Cover PNG...',
            run: () => renderThumbnailPngBlob(project),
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
            setBatchQueue((prev) =>
              prev.map((q, qIdx) => (qIdx === idx ? { ...q, status: 'done' } : q))
            );
          } catch (jobErr) {
            const aborted = controller.signal.aborted || (jobErr instanceof DOMException && jobErr.name === 'AbortError');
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
          { width: gifWidth, fps: gifFps, loop: gifLoop },
          setProgress,
          controller.signal
        );
        const url = URL.createObjectURL(res.blob);
        completed.push({ ...res, url });
        triggerDownload(url, res.filename);
      } else {
        const useWebm = format === 'webm' || confirmedWebmFallback;
        const estBytes = estimateExportBytes(
          getEditedDurationMs(project.clips),
          { resolution, fps, quality },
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
          const safeName = `${(project.title || 'demo').replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase()}.mp4`;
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
            resolution,
            fps,
            quality,
            streamToDisk: shouldStream,
            directWritableStream,
            allowSilentFallback,
          },
          controller.signal,
          undefined,
          useWebm
        );
        if (res.streamedToDisk) {
          completed.push(res);
        } else {
          const url = URL.createObjectURL(res.blob);
          completed.push({ ...res, url });
          triggerDownload(url, res.filename);
        }
      }

      setResults(completed);
      addToast(
        completed.length > 1
          ? `Batch exported ${completed.length} files`
          : `Exported ${completed[0].filename}`,
        'success'
      );
    } catch (err) {
      if (completed.length > 0) {
        // Preserve already-finished outputs when a later batch item fails or is cancelled
        setResults(completed);
      } else {
        disposeDownloads(completed);
      }
      const failure = classifyExportError(err);
      if (failure.kind === 'abort') {
        addToast(
          completed.length > 0
            ? `Batch cancelled — preserved ${completed.length} completed file${completed.length > 1 ? 's' : ''}`
            : 'Export cancelled',
          'info'
        );
      } else {
        setExportError(failure.message);
        addToast(failure.message, 'error');
        if (
          failure.canOfferWebmFallback &&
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

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-modal-title"
        aria-describedby="export-output-summary"
        className="w-full max-w-lg max-h-[calc(100dvh_-_1rem)] sm:max-h-[90dvh] rounded-t-[var(--radius-media)] sm:rounded-[var(--radius-media)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] shadow-[var(--shadow-dialog)] flex flex-col overflow-hidden"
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
            <p id="export-output-summary" className="mt-1.5 text-sm font-medium text-[var(--text-primary)] tabular-nums">
              Output {ratio === 'auto' ? 'at source ratio' : ratio} <span aria-hidden="true">·</span> {outputSpec}
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
              Source {project.media.width} × {project.media.height}
            </p>
          </div>
          <button
            type="button"
            ref={closeRef}
            onClick={handleClose}
            aria-label="Close export modal"
            className="size-10 inline-grid place-items-center shrink-0 rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 p-4 sm:p-5 space-y-5 overflow-y-auto overscroll-contain">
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
                  <button
                    type="button"
                    onClick={() => void handleStartExport()}
                    className="px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--status-danger)] hover:opacity-90 text-white font-semibold text-[11px] shrink-0 cursor-pointer"
                  >
                    Retry Export
                  </button>
                </div>
              )}

              {format === 'mp4' &&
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
                          to preserve your audio track, or opt in to silent video-only MP4.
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

              {format === 'mp4' &&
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


              {/* Format Switcher */}
              <div
                role="group"
                aria-label="Export format"
                className="grid grid-cols-4 gap-1.5 p-1 rounded-[var(--radius-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
              >
                <button
                  type="button"
                  aria-pressed={format === 'mp4'}
                  onClick={() => setFormat('mp4')}
                  className={`py-2 rounded-[var(--radius-sm)] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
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
                  className={`py-2 rounded-[var(--radius-sm)] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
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
                  className={`py-2 rounded-[var(--radius-sm)] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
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
                  className={`py-2 rounded-[var(--radius-sm)] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    format === 'batch'
                      ? 'bg-[var(--action-primary)] text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  Batch Pack
                </button>
              </div>

              {(format === 'mp4' || format === 'webm') && (
                <>
                  <div className="space-y-3 text-xs">
                    <div className="space-y-1.5">
                      <label className="text-[var(--text-secondary)] block">Resolution</label>
                        <div className="grid grid-cols-3 gap-2">
                        {(['720p', '1080p', '4k'] as ExportResolution[]).map((res) => (
                          <button
                            key={res}
                            type="button"
                            onClick={() => setResolution(res)}
                            className={`py-2 rounded-[var(--radius-sm)] border font-medium uppercase cursor-pointer transition-colors ${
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

                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <label className="text-[var(--text-secondary)] block">Frame Rate</label>
                        <div className="grid grid-cols-2 gap-2">
                          {([30, 60] as ExportFps[]).map((f) => (
                            <button
                              key={f}
                              type="button"
                              onClick={() => setFps(f)}
                              className={`py-2 rounded-[var(--radius-sm)] border font-medium cursor-pointer transition-colors ${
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
                        <div className="grid grid-cols-4 gap-2">
                          {(
                            [
                              { id: 'draft', label: 'Draft' },
                              { id: 'standard', label: 'Standard' },
                              { id: 'high', label: 'High' },
                              { id: 'lossless', label: 'Maximum' },
                            ] as const
                          ).map((q) => (
                            <button
                              key={q.id}
                              type="button"
                              onClick={() => {
                                setQuality(q.id);
                                if (q.id === 'draft') {
                                  setResolution('720p');
                                  setFps(30);
                                }
                              }}
                              className={`py-2 px-2 rounded-[var(--radius-sm)] border text-xs font-medium cursor-pointer transition-colors ${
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
                      </div>
                    </div>

                      {(() => {
                        const effectiveContainer = format === 'webm' ? 'webm' : 'mp4';
                        const expectsAudio = projectExpectsAudio(project);
                        const range = estimateExportSizeRange(
                          getEditedDurationMs(project.clips),
                          { resolution, fps, quality },
                          expectsAudio,
                          effectiveContainer
                        );
                        return (
                          <div className="px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-0.5 text-xs text-[var(--text-secondary)]">
                            <div className="flex items-center justify-between gap-2">
                              <span>Approximate size range ({effectiveContainer.toUpperCase()} VBR)</span>
                              <span
                                data-testid="export-size-estimate"
                                className="font-mono tabular-nums text-[var(--text-primary)]"
                              >
                                ~{formatBytes(range.lowBytes)} – {formatBytes(range.highBytes)}
                              </span>
                            </div>
                            <p className="text-[10px] text-[var(--text-muted)]">
                              Depends on scene motion and encoder rate control ·{' '}
                              {expectsAudio ? 'Includes audio mix' : 'Video only'}.
                            </p>
                          </div>
                        );
                      })()}

                    {format === 'mp4' && (
                      <label className="flex items-center justify-between px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] cursor-pointer">
                        <span>Stream Directly to Disk (Zero-RAM for 4K / Long Clips)</span>
                        <input
                          type="checkbox"
                          checked={
                            streamToDisk ||
                            estimateExportBytes(
                              getEditedDurationMs(project.clips),
                              { resolution, fps, quality },
                              projectExpectsAudio(project)
                            ) >
                              150 * 1024 * 1024
                          }
                          onChange={(e) => setStreamToDisk(e.target.checked)}
                          className="accent-[var(--action-primary)] w-3.5 h-3.5 cursor-pointer"
                        />
                      </label>
                    )}

                    <AdvancedSection title="Advanced Encoder & Fallback">
                      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs">
                        <span className="flex items-center gap-2 text-[var(--text-secondary)] shrink-0">
                          <Cpu className="w-4 h-4 text-[var(--text-accent)]" />
                          Encoder Engine
                        </span>
                        {format === 'webm' ? (
                          <span className="px-2 py-0.5 rounded-full bg-[var(--action-primary)]/15 text-[var(--text-accent)] border border-[var(--action-primary)]/30 font-medium">
                            MediaRecorder WebM (Opus audio)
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
                    </AdvancedSection>
                  </div>
                </>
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
                          className={`py-2 rounded-[var(--radius-sm)] border font-medium cursor-pointer transition-colors ${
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
                          className={`py-2 rounded-[var(--radius-sm)] border font-medium cursor-pointer transition-colors ${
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
                </div>
              )}

              {format === 'batch' && (
                <div className="space-y-2 text-xs">
                  <p className="text-[var(--text-secondary)]">
                    One-click sequential export across all launch channels:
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

              {/* Publishing & Custom Export Presets (Format + Export Settings, Explicit Disclosure) */}
              <div className="space-y-2.5">
                <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                  <p className="text-sm text-[var(--text-primary)] font-medium">
                    Export Presets
                  </p>
                  <div className="flex items-center gap-1.5">
                    {format !== 'batch' && (
                      <button
                        type="button"
                        data-testid="save-custom-export-preset-btn"
                        onClick={() => {
                          setIsSavingPreset((v) => !v);
                          setNewPresetName(`${ratio === 'auto' ? 'Auto' : ratio} ${resolution.toUpperCase()} ${format.toUpperCase()}`);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-accent)] cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        Save Current
                      </button>
                    )}
                    {customPresets.length > 0 && (
                      <button
                        type="button"
                        data-testid="restore-default-export-presets-btn"
                        onClick={() => {
                          const cleared = clearCustomExportPresets();
                          setCustomPresets(cleared);
                          if (selectedExportPresetId?.startsWith('custom_exp_')) {
                            setSelectedExportPresetId(null);
                          }
                          addToast('Custom export presets cleared; built-in defaults preserved.', 'info');
                        }}
                        title="Remove all custom export presets and keep built-in defaults"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                {isSavingPreset && format !== 'batch' && (
                  <div className="p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--brand-periwinkle)]/40 flex items-center gap-2">
                    <input
                      type="text"
                      data-testid="custom-export-preset-name-input"
                      value={newPresetName}
                      onChange={(e) => setNewPresetName(e.target.value)}
                      placeholder="Preset name..."
                      aria-label="Custom export preset name"
                      className="flex-1 min-w-0 bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-[var(--radius-xs)] px-2 py-1 text-xs text-[var(--text-primary)]"
                    />
                    <button
                      type="button"
                      data-testid="confirm-save-export-preset-btn"
                      onClick={() => {
                        const trimmed = newPresetName.trim();
                        if (!trimmed) return;
                        const now = Date.now();
                        const preset: CustomExportPreset = {
                          id: `custom_exp_${now.toString(36)}`,
                          name: trimmed,
                          aspectRatio: ratio,
                          format,
                          resolution,
                          fps,
                          gifWidth,
                          gifFps,
                          quality,
                          createdAt: now,
                          updatedAt: now,
                        };
                        const next = [preset, ...customPresets];
                        persistCustomExportPresets(next);
                        setCustomPresets(next);
                        setSelectedExportPresetId(preset.id);
                        setIsSavingPreset(false);
                        setNewPresetName('');
                        addToast(`Saved export preset "${trimmed}".`, 'success');
                      }}
                      className="px-2.5 py-1 rounded-[var(--radius-xs)] bg-[var(--action-primary)] text-white text-xs font-medium cursor-pointer"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsSavingPreset(false)}
                      className="px-2 py-1 rounded-[var(--radius-xs)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                {customPresets.length > 0 && (
                  <div className="space-y-1.5" data-testid="custom-export-presets-list">
                    <p className="text-[11px] font-medium text-[var(--text-muted)]">Saved Custom Presets</p>
                    {customPresets.map((cp) => {
                      const active = selectedExportPresetId === cp.id;
                      const mp4Unsupported = cp.format === 'mp4' && webCodecsReady === false;
                      return (
                        <div
                          key={cp.id}
                          data-testid={`custom-export-preset-${cp.id}`}
                          className={`p-2 rounded-[var(--radius-sm)] border flex items-center justify-between gap-2 transition-colors ${
                            active
                              ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)]'
                              : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)]'
                          }`}
                        >
                          {renamingPresetId === cp.id ? (
                            <div className="flex items-center gap-1.5 flex-1 min-w-0">
                              <input
                                type="text"
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                aria-label="Rename custom export preset"
                                className="flex-1 min-w-0 bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded px-2 py-0.5 text-xs text-[var(--text-primary)]"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const nextName = renameDraft.trim();
                                  if (nextName) {
                                    const next = customPresets.map((p) =>
                                      p.id === cp.id ? { ...p, name: nextName, updatedAt: Date.now() } : p
                                    );
                                    persistCustomExportPresets(next);
                                    setCustomPresets(next);
                                  }
                                  setRenamingPresetId(null);
                                }}
                                className="px-2 py-0.5 rounded bg-[var(--action-primary)] text-white text-[11px] cursor-pointer"
                              >
                                OK
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedExportPresetId(cp.id);
                                  setFormat(cp.format);
                                  setResolution(cp.resolution);
                                  setFps(cp.fps);
                                  if (cp.gifWidth) setGifWidth(cp.gifWidth);
                                  if (cp.gifFps) setGifFps(cp.gifFps);
                                  setQuality(cp.quality);
                                  if (cp.aspectRatio !== 'auto' && cp.aspectRatio !== ratio) {
                                    updateCanvasStyle({ aspectRatio: cp.aspectRatio as AspectRatio });
                                  }
                                }}
                                className="flex-1 min-w-0 text-left cursor-pointer"
                              >
                                <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                                  {cp.name}
                                </div>
                                <div className="text-[11px] text-[var(--text-secondary)] truncate">
                                  {cp.aspectRatio} · {cp.format.toUpperCase()} · {cp.format === 'gif' ? `${cp.gifWidth ?? 720}px ${cp.gifFps ?? 15}fps` : `${cp.resolution.toUpperCase()} ${cp.fps}fps`} ({formatExportQualityLabel(cp.quality)})
                                  {mp4Unsupported ? ' — MP4 WebCodecs unsupported in this browser' : ''}
                                </div>
                              </button>
                              <div className="flex items-center gap-0.5 shrink-0">
                                {active && format !== 'batch' && (
                                  <button
                                    type="button"
                                    title="Update preset with current settings"
                                    onClick={() => {
                                      const next = customPresets.map((p) =>
                                        p.id === cp.id
                                          ? {
                                              ...p,
                                              aspectRatio: ratio,
                                              format,
                                              resolution,
                                              fps,
                                              gifWidth,
                                              gifFps,
                                              quality,
                                              updatedAt: Date.now(),
                                            }
                                          : p
                                      );
                                      persistCustomExportPresets(next);
                                      setCustomPresets(next);
                                      addToast(`Updated "${cp.name}".`, 'success');
                                    }}
                                    className="px-1.5 py-0.5 rounded text-[10px] font-medium text-[var(--text-accent)] hover:bg-[var(--bg-hover)] cursor-pointer"
                                  >
                                    Update
                                  </button>
                                )}
                                <button
                                  type="button"
                                  aria-label={`Rename ${cp.name}`}
                                  title="Rename preset"
                                  onClick={() => {
                                    setRenamingPresetId(cp.id);
                                    setRenameDraft(cp.name);
                                  }}
                                  className="size-7 inline-grid place-items-center rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                                >
                                  <Edit3 className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Duplicate ${cp.name}`}
                                  title="Duplicate preset"
                                  onClick={() => {
                                    const now = Date.now();
                                    const copy: CustomExportPreset = {
                                      ...cp,
                                      id: `custom_exp_${now.toString(36)}`,
                                      name: `${cp.name} (Copy)`,
                                      createdAt: now,
                                      updatedAt: now,
                                    };
                                    const next = [copy, ...customPresets];
                                    persistCustomExportPresets(next);
                                    setCustomPresets(next);
                                  }}
                                  className="size-7 inline-grid place-items-center rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                                >
                                  <Copy className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Delete ${cp.name}`}
                                  title="Delete preset"
                                  onClick={() => {
                                    const next = customPresets.filter((p) => p.id !== cp.id);
                                    persistCustomExportPresets(next);
                                    setCustomPresets(next);
                                    if (selectedExportPresetId === cp.id) setSelectedExportPresetId(null);
                                  }}
                                  className="size-7 inline-grid place-items-center rounded text-[var(--text-secondary)] hover:text-[var(--status-danger-text)] hover:bg-[var(--bg-hover)] cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Built-in export presets">
                  {PUBLISHING_EXPORT_PRESETS.map((preset) => {
                    const active = selectedExportPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`export-preset-${preset.id}`}
                        aria-pressed={active}
                        onClick={() => {
                          setSelectedExportPresetId(preset.id);
                          setFormat(preset.format);
                          setResolution(preset.resolution);
                          setFps(preset.fps);
                          if (preset.gifFps) setGifFps(preset.gifFps);
                          setQuality(preset.quality);
                          applyPublishingPreset(
                            preset.id,
                            Boolean(preset.recommendedComposition && applyPresetRecommendedCam)
                          );
                        }}
                        className={`p-2 rounded-[var(--radius-sm)] border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                            : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <div className="text-xs font-medium text-[var(--text-primary)] leading-snug">
                          {preset.name}
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] leading-snug mt-0.5">
                          {preset.destination}
                        </div>
                      </button>
                    );
                  })}
                </div>
                {selectedExportPresetId && (() => {
                  const activePreset = PUBLISHING_EXPORT_PRESETS.find((p) => p.id === selectedExportPresetId);
                  if (!activePreset) return null;
                  return (
                    <div
                      data-testid="export-preset-disclosure"
                      className="p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] space-y-1.5"
                    >
                      <p>{activePreset.disclosure}</p>
                      {activePreset.recommendedComposition && project.media.webcamBlobId && (
                        <label className="inline-flex items-center gap-2 text-[11px] text-[var(--text-primary)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={applyPresetRecommendedCam}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setApplyPresetRecommendedCam(checked);
                              if (checked) {
                                applyPublishingPreset(activePreset.id, true);
                              }
                            }}
                            className="accent-[var(--action-primary)] w-3.5 h-3.5 cursor-pointer"
                          />
                          <span>Apply recommended 9:16 Vertical Stack camera layout</span>
                        </label>
                      )}
                    </div>
                  );
                })()}
              </div>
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

              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-[var(--text-primary)] font-medium capitalize">
                  <Loader2 className="w-4 h-4 motion-safe:animate-spin text-[var(--text-accent)]" />
                  {progress?.phase === 'encoding'
                    ? 'Rendering & Encoding Frames...'
                    : progress?.phase === 'audio'
                    ? 'Encoding Audio Track...'
                    : progress?.phase === 'muxing'
                    ? 'Muxing Container...'
                    : 'Preparing Media...'}
                </span>
                <span className="font-mono text-[var(--text-accent)] font-semibold flex items-center gap-2">
                  {progress?.speedMultiplier && progress.speedMultiplier > 0 && (
                    <span className="text-[11px] text-[var(--status-success-text)] font-normal">
                      {progress.speedMultiplier.toFixed(1)}x realtime
                    </span>
                  )}
                  <span>{progress?.percent ?? 0}%</span>
                </span>
              </div>

              <div className="h-2.5 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-subtle)] overflow-hidden">
                <div
                  className="h-full bg-[var(--action-primary)] transition-all duration-150"
                  style={{ width: `${progress?.percent ?? 0}%` }}
                />
              </div>

              {progress && (
                <div className="grid grid-cols-3 gap-2 text-xs font-mono text-[var(--text-secondary)]">
                  <div className="px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                    <span className="block text-[10px] text-[var(--text-muted)] uppercase">Frames</span>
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

              <button
                onClick={() => abortRef.current?.abort()}
                className="w-full py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                Cancel Export
              </button>
            </div>
          )}

          {results.length > 0 && (
            <div className="space-y-4" role="status" aria-live="polite">
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {results.map((item) => (
                  <div
                    key={item.filename}
                    className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-chrome)] border border-[var(--border-subtle)] flex items-center gap-3"
                  >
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
                              ? `Video + ${item.audioCodec?.toUpperCase() ?? 'Audio'}`
                              : 'Video only'
                          }`}
                      </p>
                    </div>
                    {item.url && (
                      <button
                        onClick={() => triggerDownload(item.url!, item.filename)}
                        className="px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
                      >
                        Save
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex gap-2">
                {results[0]?.url && (
                  <button
                    onClick={() =>
                      results.forEach((r) => r.url && triggerDownload(r.url, r.filename))
                    }
                    className="flex-1 py-2.5 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    {results.length > 1 ? 'Download All Again' : 'Download Again'}
                  </button>
                )}
                <button
                  onClick={() =>
                    setResults((prev) => {
                      disposeDownloads(prev);
                      return [];
                    })
                  }
                  className="px-4 py-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] cursor-pointer"
                >
                  New Export
                </button>
              </div>


            </div>
          )}
        </div>
        {!isExporting && results.length === 0 && (
          <div className="shrink-0 grid grid-cols-2 gap-2 border-t border-[var(--divider-subtle)] bg-[var(--bg-chrome)] p-3 sm:flex sm:p-4">
            <button
              type="button"
              onClick={() => void handleStartExport()}
              className="col-span-2 min-h-11 px-3 sm:flex-1 py-2.5 rounded-[var(--radius-sm)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {format === 'batch'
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
              className="justify-center px-2.5 py-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 disabled:cursor-wait"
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
              className="justify-center px-2.5 py-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--action-primary)]/40 text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
              title="Open interactive cover thumbnail designer"
            >
              <FileImage className="w-3.5 h-3.5 text-[var(--text-accent)]" />
              Design Cover
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
