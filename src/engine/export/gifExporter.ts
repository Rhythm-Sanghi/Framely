import type { AspectRatio, ExportRangeSpec, Project } from '../../types/project';
import { renderFrame } from '../compositor/renderFrame';
import { mapTimelineToSource } from '../compositor/timelineMath';
import { acquireScreenWakeLock, createBackgroundClock } from './exportClock';
import {
  applyNonDestructiveExportOverrides,
  resolveExportRange,
  resolveOutputDimensions,
  type ExportDiagnostics,
} from './exportConfig';
import { loadExportMediaAssets, type LoadedExportMediaAssets } from './exportMediaAssets';
import { sanitizeExportFilename } from './filenameUtils';
import { validateCompletedOutput, type OutputValidationResult } from './outputValidator';
import type { ExportProgress } from './webcodecsExporter';

export interface GifExportSettings {
  width: 480 | 720 | 1080;
  fps: 10 | 15 | 24;
  loop: boolean;
  range?: ExportRangeSpec;
  aspectRatioOverride?: AspectRatio;
  includeCaptions?: boolean;
  outputFilename?: string;
}

export interface GifExportResult {
  blob: Blob;
  filename: string;
  elapsedMs: number;
  width: number;
  height: number;
  durationMs: number;
  diagnostics: ExportDiagnostics;
  validation: OutputValidationResult;
}

export async function exportAnimatedGif(
  project: Project,
  settings: GifExportSettings,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal
): Promise<GifExportResult> {
  const startWallMs = performance.now();
  const effectiveProject = applyNonDestructiveExportOverrides(project, {
    aspectRatioOverride: settings.aspectRatioOverride,
    includeCaptions: settings.includeCaptions,
  });

  const baseDims = resolveOutputDimensions(effectiveProject, { resolution: '720p' });
  const aspect = baseDims.width / Math.max(1, baseDims.height);
  const width = settings.width;
  const height = Math.max(2, Math.round(width / aspect / 2) * 2);

  const resolvedRange = resolveExportRange(effectiveProject, settings.range, settings.fps);
  const rangeStartMs = resolvedRange.startMs;
  const editedDurationMs = resolvedRange.durationMs;
  const totalFrames = Math.max(1, Math.ceil((editedDurationMs / 1000) * settings.fps));

  onProgress({
    phase: 'preparing',
    currentFrame: 0,
    totalFrames,
    percent: 0,
    elapsedMs: 0,
    etaMs: -1,
  });

  let mediaAssets: LoadedExportMediaAssets | null = null;
  let usedSegmentation = false;

  const worker = new Worker(new URL('../../workers/gifWorker.ts', import.meta.url), {
    type: 'module',
  });
  const clock = createBackgroundClock();
  const wakeLock = await acquireScreenWakeLock();

  let resolveReady: (() => void) | null = null;
  let resolveDone: ((buf: ArrayBuffer) => void) | null = null;
  let rejectWorker: ((err: Error) => void) | null = null;
  const frameDoneWaiters: (() => void)[] = [];
  let inFlightWorkerFrames = 0;

  const onAbort = () => {
    const abortErr = new DOMException('Export cancelled', 'AbortError');
    rejectWorker?.(abortErr as unknown as Error);
    frameDoneWaiters.splice(0).forEach((w) => w());
    worker.terminate();
  };
  signal.addEventListener('abort', onAbort, { once: true });

  try {
    if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');

    mediaAssets = await loadExportMediaAssets(effectiveProject, signal);
    const { videoMap, webcamVideo, customBgImg, brandLogoImg } = mediaAssets;
    const primaryVideo = videoMap.get(effectiveProject.media.screenBlobId) ?? null;
    if (!primaryVideo && effectiveProject.media.captureSource !== 'audio') {
      throw new Error('Source screen recording not found.');
    }

    const canvas =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(width, height)
        : Object.assign(document.createElement('canvas'), { width, height });
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D
      | null;
    if (!ctx) throw new Error('Unable to create GIF canvas context.');

    worker.onerror = (err) => {
      rejectWorker?.(new Error(err.message || 'GIF encoding worker failed'));
      frameDoneWaiters.splice(0).forEach((w) => w());
    };

    worker.onmessage = (e) => {
      const t = e.data?.type;
      if (t === 'READY') {
        resolveReady?.();
      } else if (t === 'FRAME_DONE') {
        inFlightWorkerFrames = Math.max(0, inFlightWorkerFrames - 1);
        const w = frameDoneWaiters.shift();
        w?.();
      } else if (t === 'DONE') {
        resolveDone?.(e.data.buffer as ArrayBuffer);
      }
    };

    await new Promise<void>((resolve, reject) => {
      if (signal.aborted) {
        reject(new DOMException('Export cancelled', 'AbortError'));
        return;
      }
      resolveReady = resolve;
      rejectWorker = reject;
      worker.postMessage({
        type: 'INIT',
        width,
        height,
        fps: settings.fps,
        loop: settings.loop,
      });
    });

    const lastSeekSecMap = new WeakMap<HTMLVideoElement, number>();
    const minSeekDeltaSec = Math.min(0.012, 0.45 / settings.fps);

    const seekElementIfNeeded = async (video: HTMLVideoElement, rawSec: number) => {
      const maxSec =
        Number.isFinite(video.duration) && video.duration > 0.05
          ? Math.max(0, video.duration - 0.03)
          : rawSec;
      const clamped = Math.max(0, Math.min(rawSec, maxSec));
      const prevSec = lastSeekSecMap.get(video);
      if (prevSec !== undefined && Math.abs(prevSec - clamped) < minSeekDeltaSec) return;
      if (Math.abs(video.currentTime - clamped) >= minSeekDeltaSec) {
        video.currentTime = clamped;
        await new Promise<void>((r) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            video.removeEventListener('seeked', finish);
            r();
          };
          const timer = setTimeout(finish, 200);
          video.addEventListener('seeked', finish);
        });
      }
      lastSeekSecMap.set(video, clamped);
    };

    let emaMsPerFrame = 0;
    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      const localMs = (i / settings.fps) * 1000;
      const timelineMs = rangeStartMs + localMs;
      const mapping = mapTimelineToSource(effectiveProject.clips, timelineMs);
      const activeScreenVideo =
        (mapping?.clip.sourceBlobId ? videoMap.get(mapping.clip.sourceBlobId) : null) ??
        primaryVideo;

      if (mapping) {
        const rawSec = mapping.sourceTimeMs / 1000;
        const seekTasks: Promise<void>[] = [];
        if (activeScreenVideo) seekTasks.push(seekElementIfNeeded(activeScreenVideo, rawSec));
        if (webcamVideo) seekTasks.push(seekElementIfNeeded(webcamVideo, rawSec));
        if (seekTasks.length > 0) await Promise.all(seekTasks);
      }

      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');

      let segmentedWebcam: CanvasImageSource | null = null;
      if (
        webcamVideo &&
        effectiveProject.webcamConfig.enabled &&
        effectiveProject.webcamConfig.bgMode !== 'original'
      ) {
        usedSegmentation = true;
        const { processWebcamFrame } = await import('../vision/cameraSegmenter');
        segmentedWebcam = await processWebcamFrame(webcamVideo, effectiveProject.webcamConfig);
      }

      renderFrame(
        ctx,
        effectiveProject,
        timelineMs,
        {
          screenVideo: activeScreenVideo,
          webcamVideo,
          segmentedWebcam,
          customBgImage: customBgImg,
          brandLogoImage: brandLogoImg,
        },
        width,
        height
      );

      while (inFlightWorkerFrames >= 2) {
        if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
        await new Promise<void>((resolve) => frameDoneWaiters.push(resolve));
      }
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');

      const imgData = ctx.getImageData(0, 0, width, height);
      inFlightWorkerFrames++;
      worker.postMessage(
        { type: 'FRAME', buffer: imgData.data.buffer, byteLength: imgData.data.byteLength },
        [imgData.data.buffer]
      );

      const elapsedMs = performance.now() - startWallMs;
      const pct = Math.min(94, Math.round(((i + 1) / totalFrames) * 94));
      const instant = elapsedMs / (i + 1);
      emaMsPerFrame = emaMsPerFrame === 0 ? instant : emaMsPerFrame * 0.8 + instant * 0.2;
      const etaMs = i + 1 >= 3 && elapsedMs >= 250 ? emaMsPerFrame * (totalFrames - i - 1) : -1;
      const speedMultiplier = elapsedMs > 120 ? Number((localMs / elapsedMs).toFixed(2)) : undefined;
      onProgress({
        phase: 'encoding',
        currentFrame: i + 1,
        totalFrames,
        percent: pct,
        elapsedMs,
        etaMs,
        speedMultiplier,
      });
      if (i % 8 === 7) await clock.yieldTick();
    }

    while (inFlightWorkerFrames > 0) {
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      await new Promise<void>((resolve) => frameDoneWaiters.push(resolve));
    }

    onProgress({
      phase: 'muxing',
      currentFrame: totalFrames,
      totalFrames,
      percent: 97,
      elapsedMs: performance.now() - startWallMs,
      etaMs: 0,
    });

    const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      if (signal.aborted) {
        reject(new DOMException('Export cancelled', 'AbortError'));
        return;
      }
      resolveDone = resolve;
      rejectWorker = reject;
      worker.postMessage({ type: 'FINISH' });
    });

    const blob = new Blob([buffer], { type: 'image/gif' });

    onProgress({
      phase: 'validating',
      currentFrame: totalFrames,
      totalFrames,
      percent: 99,
      elapsedMs: performance.now() - startWallMs,
      etaMs: 0,
    });
    const validation = await validateCompletedOutput(blob, 'gif');
    if (validation.status === 'invalid') {
      throw new Error(validation.note);
    }

    const elapsedFinal = performance.now() - startWallMs;
    return {
      blob,
      filename: sanitizeExportFilename(settings.outputFilename?.trim() || project.title, 'gif'),
      elapsedMs: elapsedFinal,
      width,
      height,
      durationMs: editedDurationMs,
      diagnostics: {
        encoderLabel: `Animated GIF Worker (${width}px · ${settings.fps} fps)`,
        encoderPath: 'gif-worker',
        width,
        height,
        fps: settings.fps,
        hardwareAccelerationRequested: false,
        hardwareAccelerationConfirmed: false,
        softwareFallbackUsed: false,
        throughputFps: Number((totalFrames / Math.max(0.05, elapsedFinal / 1000)).toFixed(1)),
        speedMultiplier: Number(((editedDurationMs / 1000) / Math.max(0.05, elapsedFinal / 1000)).toFixed(2)),
        exportDurationMs: elapsedFinal,
        warningNotes: [],
      },
      validation,
    };
  } finally {
    signal.removeEventListener('abort', onAbort);
    if (usedSegmentation) {
      await import('../vision/cameraSegmenter')
        .then((m) => m.disposeCameraSegmenter())
        .catch(() => {});
    }
    worker.terminate();
    clock.dispose();
    await wakeLock.release();
    mediaAssets?.dispose();
  }
}
