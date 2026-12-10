import { useEffect, useRef, useState } from 'react';
import {
  X,
  Download,
  CheckCircle2,
  Cpu,
  Coffee,
  Heart,
  Loader2,
  AlertTriangle,
  Film,
  Image as ImageIcon,
  FileImage,
  Layers,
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
  exportWithWebCodecs,
  isWebCodecsSupported,
  type ExportProgress,
} from '../../engine/export/webcodecsExporter';
import {
  findSupportedMp4AudioCodec,
  type Mp4AudioCodecSupport,
} from '../../engine/export/audioCodecSupport';
import { projectExpectsAudio } from '../../engine/audio/audioProcessor';
import { sanitizeExportFilename } from '../../engine/export/filenameUtils';
import { exportWithWebmFallback } from '../../engine/export/webmFallback';
import { processWebcamFrame } from '../../engine/vision/cameraSegmenter';
import { buildUpiPayUri, SUPPORT_CONFIG } from '../../config/support';
import { getEditedDurationMs, useProjectStore } from '../../store/useProjectStore';
import { LowStorageBanner } from '../common/LowStorageBanner';
import { AdvancedSection } from '../editor/InspectorControls';
import type {
  ExportFps,
  ExportResolution,
  ExportSettings,
  Project,
} from '../../types/project';

type ExportFormat = 'mp4' | 'webm' | 'gif' | 'batch';

interface CompletedDownload {
  blob: Blob;
  filename: string;
  elapsedMs: number;
  url?: string;
  streamedToDisk?: boolean;
  hasAudioTrack?: boolean;
  audioCodec?: 'aac' | 'opus';
  audioOmittedReason?: string;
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

export function ExportModal() {
  const isOpen = useProjectStore((s) => s.isExportModalOpen);
  const project = useProjectStore((s) => s.project);
  const currentTimeMs = useProjectStore((s) => s.currentTimeMs);
  const setOpen = useProjectStore((s) => s.setExportModalOpen);
  const setThumbnailModalOpen = useProjectStore((s) => s.setThumbnailModalOpen);
  const setSupportModalOpen = useProjectStore((s) => s.setSupportModalOpen);
  const setIsPlaying = useProjectStore((s) => s.setIsPlaying);
  const addToast = useProjectStore((s) => s.addToast);

  const [format, setFormat] = useState<ExportFormat>('mp4');
  const [resolution, setResolution] = useState<ExportResolution>('1080p');
  const [fps, setFps] = useState<ExportFps>(60);
  const [quality, setQuality] = useState<'draft' | 'standard' | 'high' | 'lossless'>('high');
  const [streamToDisk, setStreamToDisk] = useState(false);

  const [gifWidth, setGifWidth] = useState<GifExportSettings['width']>(720);
  const [gifFps, setGifFps] = useState<GifExportSettings['fps']>(15);
  const [gifLoop, setGifLoop] = useState(true);

  const [batchInclude169, setBatchInclude169] = useState(true);
  const [batchInclude916, setBatchInclude916] = useState(true);
  const [batchIncludeGif, setBatchIncludeGif] = useState(true);
  const [batchIncludePng, setBatchIncludePng] = useState(true);
  const [batchStatus, setBatchStatus] = useState('');

  const [webCodecsReady, setWebCodecsReady] = useState<boolean | null>(null);
  const [mp4AudioSupport, setMp4AudioSupport] = useState<Mp4AudioCodecSupport | null | 'checking'>(
    'checking'
  );
  const [allowSilentFallback, setAllowSilentFallback] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isCapturingPng, setIsCapturingPng] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [results, setResults] = useState<CompletedDownload[]>([]);
  const [supportDismissed, setSupportDismissed] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (isOpen) {
      setIsPlaying(false);
      setWebCodecsReady(null);
      setMp4AudioSupport('checking');
      setAllowSilentFallback(false);
      void isWebCodecsSupported(resolution, fps).then(setWebCodecsReady);
      void findSupportedMp4AudioCodec(48000, 2).then(setMp4AudioSupport);
    } else {
      setResults((prev) => {
        prev.forEach((r) => r.url && URL.revokeObjectURL(r.url));
        return [];
      });
      setProgress(null);
      setExportError(null);
      setBatchStatus('');
    }
  }, [isOpen, resolution, fps, setIsPlaying]);

  useEffect(() => {
    return () => {
      results.forEach((r) => r.url && URL.revokeObjectURL(r.url));
    };
  }, [results]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (isExporting) {
          abortRef.current?.abort();
        }
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isExporting, setOpen]);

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
    try {
      const dims = getCanvasDimensions(
        targetProject.canvasStyle.aspectRatio,
        targetProject.media.width,
        targetProject.media.height,
        resolution
      );
      const screenRec = await loadMediaBlob(targetProject.media.screenBlobId);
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

      const mapping = mapTimelineToSource(targetProject.clips, currentTimeMs);
      if (mapping) {
        const maxSec =
          Number.isFinite(sv.duration) && sv.duration > 0.05
            ? Math.max(0, sv.duration - 0.03)
            : mapping.sourceTimeMs / 1000;
        const rawSec = Math.max(0, Math.min(mapping.sourceTimeMs / 1000, maxSec));
        // Nudge 0s -> 5ms so Chromium always completes a frame decode before one-shot drawImage
        const targetSec = rawSec < 0.005 && maxSec >= 0.005 ? 0.005 : rawSec;
        if (Math.abs(sv.currentTime - targetSec) > 0.001) {
          await new Promise<void>((r) => {
            sv!.onseeked = () => r();
            setTimeout(r, 400);
            sv!.currentTime = targetSec;
          });
        }
      }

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
          if (mapping) {
            const camMaxSec =
              Number.isFinite(wv.duration) && wv.duration > 0.05
                ? Math.max(0, wv.duration - 0.03)
                : mapping.sourceTimeMs / 1000;
            const rawCamSec = Math.max(0, Math.min(mapping.sourceTimeMs / 1000, camMaxSec));
            const camTargetSec = rawCamSec < 0.005 && camMaxSec >= 0.005 ? 0.005 : rawCamSec;
            if (Math.abs(wv.currentTime - camTargetSec) > 0.001) {
              await new Promise<void>((r) => {
                wv!.onseeked = () => r();
                setTimeout(r, 400);
                wv!.currentTime = camTargetSec;
              });
            }
          }
        }
      }

      let logoImg: HTMLImageElement | null = null;
      if (targetProject.brandWatermark?.logoBlobId) {
        const logoRec = await loadMediaBlob(targetProject.brandWatermark.logoBlobId);
        if (logoRec) {
          const logoUrl = URL.createObjectURL(logoRec.blob);
          urls.push(logoUrl);
          logoImg = new Image();
          logoImg.src = logoUrl;
          await new Promise<void>((r) => {
            logoImg!.onload = () => r();
            logoImg!.onerror = () => r();
          });
        }
      }

      const segCam =
        wv && targetProject.webcamConfig.enabled && targetProject.webcamConfig.bgMode !== 'original'
          ? await processWebcamFrame(wv, targetProject.webcamConfig)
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
          webcamVideo: wv,
          segmentedWebcam: segCam,
          brandLogoImage: logoImg,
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
    setIsCapturingPng(true);
    try {
      const res = await renderThumbnailPngBlob(project);
      const pngUrl = URL.createObjectURL(res.blob);
      triggerDownload(pngUrl, res.filename);
      setTimeout(() => URL.revokeObjectURL(pngUrl), 5000);
      addToast('Downloaded high-res Thumbnail PNG.', 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Thumbnail capture failed', 'error');
    } finally {
      setIsCapturingPng(false);
    }
  };

  const runVideoExport = async (
    targetProject: Project,
    settings: ExportSettings,
    signal: AbortSignal,
    suffix?: string,
    forceWebm = false
  ): Promise<CompletedDownload> => {
    const canWc = !forceWebm && (await isWebCodecsSupported(settings.resolution, settings.fps));
    let res: CompletedDownload;
    if (canWc) {
      try {
        res = await exportWithWebCodecs(targetProject, settings, setProgress, signal);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        // Surface real source/storage/audio-capability errors instead of silently discarding audio
        if (
          err instanceof Error &&
          /not found|storage|quota|disk|unable to create|AudioEncoder|cannot encode MP4 audio/i.test(
            err.message
          )
        ) {
          throw err;
        }
        res = await exportWithWebmFallback(targetProject, settings, setProgress, signal);
      }
    } else {
      res = await exportWithWebmFallback(targetProject, settings, setProgress, signal);
    }

    if (suffix) {
      const dot = res.filename.lastIndexOf('.');
      const base = dot > 0 ? res.filename.slice(0, dot) : res.filename;
      const ext = dot > 0 ? res.filename.slice(dot) : '.mp4';
      res = { ...res, filename: `${base}-${suffix}${ext}` };
    }
    return res;
  };

  const handleStartExport = async () => {
    const controller = new AbortController();
    abortRef.current = controller;

    results.forEach((r) => r.url && URL.revokeObjectURL(r.url));
    setResults([]);
    setExportError(null);
    setProgress(null);
    setBatchStatus('');
    setIsExporting(true);

    try {
      const completed: CompletedDownload[] = [];

      if (format === 'batch') {
        const jobs: { label: string; run: () => Promise<CompletedDownload> }[] = [];

        if (batchInclude169) {
          jobs.push({
            label: 'Exporting 16:9 1080p60 MP4...',
            run: () =>
              runVideoExport(
                { ...project, canvasStyle: { ...project.canvasStyle, aspectRatio: '16:9' } },
                { resolution: '1080p', fps: 60, quality: 'high', allowSilentFallback },
                controller.signal,
                '16x9'
              ),
          });
        }
        if (batchInclude916) {
          jobs.push({
            label: 'Exporting 9:16 Vertical MP4...',
            run: () =>
              runVideoExport(
                {
                  ...project,
                  canvasStyle: {
                    ...project.canvasStyle,
                    aspectRatio: '9:16',
                    smartFollowCrop: true,
                  },
                },
                { resolution: '1080p', fps: 60, quality: 'high', allowSilentFallback },
                controller.signal,
                '9x16-vertical'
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

        for (let idx = 0; idx < jobs.length; idx++) {
          if (controller.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
          setBatchStatus(`${idx + 1} of ${jobs.length} · ${jobs[idx].label}`);
          const item = await jobs[idx].run();
          const url = URL.createObjectURL(item.blob);
          const withUrl = { ...item, url };
          completed.push(withUrl);
          triggerDownload(url, item.filename);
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
        const estBytes = estimateExportBytes(
          getEditedDurationMs(project.clips),
          { resolution, fps, quality },
          project.media.hasAudio && !project.audioConfig.muted
        );
        const shouldStream = streamToDisk || estBytes > 150 * 1024 * 1024;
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
          format === 'webm'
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
      if (err instanceof DOMException && err.name === 'AbortError') {
        addToast('Export cancelled', 'info');
      } else {
        const msg = err instanceof Error ? err.message : 'Export failed';
        setExportError(msg);
        addToast(msg, 'error');
      }
    } finally {
      setIsExporting(false);
      setProgress(null);
      setBatchStatus('');
      abortRef.current = null;
    }
  };

  const handleClose = () => {
    if (isExporting) {
      abortRef.current?.abort();
    }
    setOpen(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-modal-title"
        className="w-full max-w-lg max-h-[90vh] rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] shadow-[var(--shadow-dialog)] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Download className="w-4 h-4 text-[var(--text-accent)]" />
            <h2 id="export-modal-title" className="text-sm font-medium text-[var(--text-primary)]">
              {results.length > 0
                ? 'Export Complete'
                : isExporting
                ? 'Rendering Locally'
                : 'Export Video'}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close export modal"
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 overflow-y-auto">
          {!isExporting && results.length === 0 && (
            <>
              <LowStorageBanner active={isOpen} />
              {exportError && (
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
                              { id: 'lossless', label: 'Lossless' },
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
                      </div>
                    </div>

                      <div className="flex items-center justify-between px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
                        <span>Estimated output size (approximate)</span>
                        <span className="font-mono tabular-nums text-[var(--text-primary)]">
                          ~
                          {formatBytes(
                            estimateExportBytes(
                              getEditedDurationMs(project.clips),
                              { resolution, fps, quality },
                              project.media.hasAudio && !project.audioConfig.muted
                            )
                          )}
                        </span>
                      </div>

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
                              project.media.hasAudio && !project.audioConfig.muted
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
                            WebM Fallback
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
                    <label className="text-zinc-400 block">GIF Width</label>
                    <div className="grid grid-cols-3 gap-2">
                      {([480, 720, 1080] as const).map((w) => (
                        <button
                          key={w}
                          onClick={() => setGifWidth(w)}
                          className={`py-2 rounded-xl border font-medium cursor-pointer ${
                            gifWidth === w
                              ? 'bg-indigo-500/20 border-indigo-500 text-indigo-200'
                              : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                          }`}
                        >
                          {w}px
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-zinc-400 block">GIF Frame Rate</label>
                    <div className="grid grid-cols-3 gap-2">
                      {([10, 15, 24] as const).map((f) => (
                        <button
                          key={f}
                          onClick={() => setGifFps(f)}
                          className={`py-2 rounded-xl border font-medium cursor-pointer ${
                            gifFps === f
                              ? 'bg-indigo-500/20 border-indigo-500 text-indigo-200'
                              : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                          }`}
                        >
                          {f} fps
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 cursor-pointer">
                    <span className="text-zinc-300">Infinite Loop</span>
                    <input
                      type="checkbox"
                      checked={gifLoop}
                      onChange={(e) => setGifLoop(e.target.checked)}
                      className="accent-indigo-500 w-4 h-4"
                    />
                  </label>
                </div>
              )}

              {format === 'batch' && (
                <div className="space-y-2 text-xs">
                  <p className="text-zinc-400">
                    One-click sequential export across all launch channels:
                  </p>
                  <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 cursor-pointer">
                    <span className="text-zinc-200">16:9 1080p60 MP4 (YouTube / Web)</span>
                    <input
                      type="checkbox"
                      checked={batchInclude169}
                      onChange={(e) => setBatchInclude169(e.target.checked)}
                      className="accent-indigo-500 w-4 h-4"
                    />
                  </label>
                  <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 cursor-pointer">
                    <span className="text-zinc-200">9:16 Vertical 1080p60 MP4 (Reels / Shorts)</span>
                    <input
                      type="checkbox"
                      checked={batchInclude916}
                      onChange={(e) => setBatchInclude916(e.target.checked)}
                      className="accent-indigo-500 w-4 h-4"
                    />
                  </label>
                  <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 cursor-pointer">
                    <span className="text-zinc-200">720px 15fps Loop GIF (README / Docs)</span>
                    <input
                      type="checkbox"
                      checked={batchIncludeGif}
                      onChange={(e) => setBatchIncludeGif(e.target.checked)}
                      className="accent-indigo-500 w-4 h-4"
                    />
                  </label>
                  <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 cursor-pointer">
                    <span className="text-zinc-200">High-Res Cover PNG Thumbnail</span>
                    <input
                      type="checkbox"
                      checked={batchIncludePng}
                      onChange={(e) => setBatchIncludePng(e.target.checked)}
                      className="accent-indigo-500 w-4 h-4"
                    />
                  </label>
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleStartExport()}
                  className="flex-1 py-2.5 rounded-[var(--radius-sm)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white text-sm font-semibold transition-colors cursor-pointer"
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
                  onClick={() => void handleCaptureThumbnailPng()}
                  disabled={isCapturingPng}
                  className="px-3.5 py-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  title="Capture current styled frame as high-res PNG"
                >
                  {isCapturingPng ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ImageIcon className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                  )}
                  PNG Frame
                </button>
                <button
                  type="button"
                  data-testid="open-thumbnail-studio-btn"
                  onClick={() => {
                    setOpen(false);
                    setThumbnailModalOpen(true);
                  }}
                  className="px-3.5 py-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--action-primary)]/40 text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                  title="Open interactive cover thumbnail designer"
                >
                  <FileImage className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                  Design Cover
                </button>
              </div>
            </>
          )}

          {isExporting && (
            <div className="space-y-4 py-2" role="status" aria-live="polite">
              {batchStatus && (
                <div className="px-3 py-1.5 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-xs font-medium text-indigo-200">
                  {batchStatus}
                </div>
              )}

              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-zinc-200 font-medium capitalize">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
                  {progress?.phase === 'encoding'
                    ? 'Rendering & Encoding Frames...'
                    : progress?.phase === 'audio'
                    ? 'Encoding Audio Track...'
                    : progress?.phase === 'muxing'
                    ? 'Muxing Container...'
                    : 'Preparing Media...'}
                </span>
                <span className="font-mono text-indigo-300 font-semibold flex items-center gap-2">
                  {progress?.speedMultiplier && progress.speedMultiplier > 0 && (
                    <span className="text-[11px] text-emerald-300 font-normal">
                      {progress.speedMultiplier.toFixed(1)}x realtime
                    </span>
                  )}
                  <span>{progress?.percent ?? 0}%</span>
                </span>
              </div>

              <div className="h-2.5 rounded-full bg-zinc-900 border border-zinc-800 overflow-hidden">
                <div
                  className="h-full bg-[#596FC9] transition-all duration-150"
                  style={{ width: `${progress?.percent ?? 0}%` }}
                />
              </div>

              {progress && (
                <div className="grid grid-cols-3 gap-2 text-xs font-mono text-zinc-400">
                  <div className="px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800">
                    <span className="block text-[10px] text-zinc-500 uppercase">Frames</span>
                    {progress.currentFrame} / {progress.totalFrames}
                  </div>
                  <div className="px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800">
                    <span className="block text-[10px] text-zinc-500 uppercase">Elapsed</span>
                    {formatMs(progress.elapsedMs)}
                  </div>
                  <div className="px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800">
                    <span className="block text-[10px] text-zinc-500 uppercase">ETA</span>
                    {formatMs(progress.etaMs)}
                  </div>
                </div>
              )}

              <button
                onClick={() => abortRef.current?.abort()}
                className="w-full py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-zinc-300 cursor-pointer"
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
                    className="p-3 rounded-[var(--radius-sm)] bg-[var(--status-success)]/10 border border-[var(--status-success)]/35 flex items-center gap-3"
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
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-100 text-[11px] font-medium cursor-pointer"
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
                  onClick={() => setResults([])}
                  className="px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs text-zinc-300 cursor-pointer"
                >
                  New Export
                </button>
              </div>

              {!supportDismissed && (
                <div
                  data-testid="export-support-card"
                  className="relative p-4 rounded-xl bg-zinc-900/90 border border-zinc-800 space-y-3"
                >
                  <button
                    onClick={() => setSupportDismissed(true)}
                    className="absolute top-2.5 right-2.5 p-1 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                    aria-label="Dismiss support card"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                  <p className="text-xs text-zinc-300 leading-relaxed pr-5">
                    {SUPPORT_CONFIG.headline}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={SUPPORT_CONFIG.buyMeACoffeeUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-200 text-xs font-medium transition-colors"
                    >
                      <Coffee className="w-3.5 h-3.5" />
                      Buy Me a Coffee
                    </a>
                    <a
                      href={buildUpiPayUri()}
                      onClick={() => {
                        if (navigator.clipboard?.writeText) {
                          void navigator.clipboard.writeText(SUPPORT_CONFIG.upiId).catch(() => {});
                        }
                        addToast(
                          `UPI ID ${SUPPORT_CONFIG.upiId} copied — open Support for QR code on desktop.`,
                          'info'
                        );
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-200 text-xs font-medium transition-colors"
                    >
                      <Heart className="w-3.5 h-3.5" />
                      UPI / Chai ({SUPPORT_CONFIG.upiId})
                    </a>
                    <button
                      type="button"
                      data-testid="export-open-support-modal"
                      onClick={() => setSupportModalOpen(true)}
                      className="text-[11px] text-zinc-400 hover:text-zinc-200 underline underline-offset-4 px-1 py-1 cursor-pointer"
                    >
                      Show UPI QR
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
