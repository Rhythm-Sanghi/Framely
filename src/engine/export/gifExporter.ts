import { loadMediaBlob } from '../../db/database';
import { getEditedDurationMs } from '../../store/useProjectStore';
import type { Project } from '../../types/project';
import { renderFrame } from '../compositor/renderFrame';
import { getCanvasDimensions, mapTimelineToSource } from '../compositor/timelineMath';
import { disposeCameraSegmenter, processWebcamFrame } from '../vision/cameraSegmenter';
import { acquireScreenWakeLock, createBackgroundClock } from './exportClock';
import { sanitizeExportFilename } from './filenameUtils';
import type { ExportProgress } from './webcodecsExporter';

export interface GifExportSettings {
  width: 480 | 720 | 1080;
  fps: 10 | 15 | 24;
  loop: boolean;
}

async function loadVideoElement(
  blobId: string
): Promise<{ video: HTMLVideoElement; url: string } | null> {
  const rec = await loadMediaBlob(blobId);
  if (!rec) return null;
  const url = URL.createObjectURL(rec.blob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error(`Failed to load video ${blobId}`));
  });
  return { video, url };
}

export async function exportAnimatedGif(
  project: Project,
  settings: GifExportSettings,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal
): Promise<{ blob: Blob; filename: string; elapsedMs: number }> {
  const startWallMs = performance.now();
  const baseDims = getCanvasDimensions(
    project.canvasStyle.aspectRatio,
    project.media.width,
    project.media.height,
    '720p',
    project.canvasStyle.customAspectRatio
  );
  const aspect = baseDims.width / Math.max(1, baseDims.height);
  const width = settings.width;
  const height = Math.max(2, Math.round(width / aspect / 2) * 2);

  const editedDurationMs = Math.max(250, getEditedDurationMs(project.clips));
  const totalFrames = Math.max(1, Math.ceil((editedDurationMs / 1000) * settings.fps));

  const urls: string[] = [];
  const videoMap = new Map<string, HTMLVideoElement>();
  let webcamVideo: HTMLVideoElement | null = null;
  let customBgImg: HTMLImageElement | null = null;
  let brandLogoImg: HTMLImageElement | null = null;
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

    const primary = await loadVideoElement(project.media.screenBlobId);
    if (!primary) throw new Error('Source screen recording not found.');
    videoMap.set(project.media.screenBlobId, primary.video);
    urls.push(primary.url);
    if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');

    // Load any additional stitched clip source videos
    for (const clip of project.clips) {
      if (clip.sourceBlobId && !videoMap.has(clip.sourceBlobId)) {
        const extra = await loadVideoElement(clip.sourceBlobId);
        if (extra) {
          videoMap.set(clip.sourceBlobId, extra.video);
          urls.push(extra.url);
        }
        if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      }
    }

    if (project.media.webcamBlobId && project.webcamConfig.enabled) {
      const cam = await loadVideoElement(project.media.webcamBlobId);
      if (cam) {
        webcamVideo = cam.video;
        urls.push(cam.url);
      }
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
    }

    if (project.canvasStyle.backgroundType === 'image' && project.canvasStyle.customImageId) {
      const bgRec = await loadMediaBlob(project.canvasStyle.customImageId);
      if (bgRec) {
        const bgUrl = URL.createObjectURL(bgRec.blob);
        urls.push(bgUrl);
        customBgImg = new Image();
        customBgImg.src = bgUrl;
        await new Promise<void>((r) => {
          customBgImg!.onload = () => r();
          customBgImg!.onerror = () => r();
        });
      }
    }

    if (project.brandWatermark?.logoBlobId) {
      const logoRec = await loadMediaBlob(project.brandWatermark.logoBlobId);
      if (logoRec) {
        const logoUrl = URL.createObjectURL(logoRec.blob);
        urls.push(logoUrl);
        brandLogoImg = new Image();
        brandLogoImg.src = logoUrl;
        await new Promise<void>((r) => {
          brandLogoImg!.onload = () => r();
          brandLogoImg!.onerror = () => r();
        });
      }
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

    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      const timelineMs = (i / settings.fps) * 1000;
      const mapping = mapTimelineToSource(project.clips, timelineMs);
      const activeScreenVideo =
        (mapping?.clip.sourceBlobId ? videoMap.get(mapping.clip.sourceBlobId) : null) ??
        primary.video;

      if (mapping) {
        const rawSec = mapping.sourceTimeMs / 1000;
        const seekTasks: Promise<void>[] = [seekElementIfNeeded(activeScreenVideo, rawSec)];
        if (webcamVideo) {
          seekTasks.push(seekElementIfNeeded(webcamVideo, rawSec));
        }
        await Promise.all(seekTasks);
      }

      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');

      let segmentedWebcam: CanvasImageSource | null = null;
      if (webcamVideo && project.webcamConfig.enabled && project.webcamConfig.bgMode !== 'original') {
        usedSegmentation = true;
        segmentedWebcam = await processWebcamFrame(webcamVideo, project.webcamConfig);
      }

      renderFrame(
        ctx,
        project,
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

      // Pipeline up to 2 worker frames concurrently so decoding overlaps with LZW quantization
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
      const pct = Math.min(96, Math.round(((i + 1) / totalFrames) * 96));
      const etaMs = (elapsedMs / (i + 1)) * (totalFrames - i - 1);
      const speedMultiplier = elapsedMs > 50 ? Number((timelineMs / elapsedMs).toFixed(2)) : undefined;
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

    return {
      blob,
      filename: sanitizeExportFilename(project.title, 'gif'),
      elapsedMs: performance.now() - startWallMs,
    };
  } finally {
    signal.removeEventListener('abort', onAbort);
    if (usedSegmentation) disposeCameraSegmenter();
    worker.terminate();
    clock.dispose();
    await wakeLock.release();
    videoMap.forEach((v) => {
      v.pause();
      v.removeAttribute('src');
      v.load();
    });
    if (webcamVideo) {
      webcamVideo.pause();
      webcamVideo.removeAttribute('src');
      webcamVideo.load();
    }
    urls.forEach((u) => URL.revokeObjectURL(u));
  }
}
