import { loadMediaBlob } from '../../db/database';
import type { Project } from '../../types/project';

export interface LoadedExportMediaAssets {
  videoMap: Map<string, HTMLVideoElement>;
  webcamVideo: HTMLVideoElement | null;
  customBgImg: HTMLImageElement | null;
  brandLogoImg: HTMLImageElement | null;
  dispose: () => void;
}

async function loadVideoElementFromBlobId(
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
    video.onerror = () => reject(new Error(`Could not load video blob ${blobId}`));
  });
  return { video, url };
}

async function loadImageFromBlobId(
  blobId: string,
  urlsToRevoke: string[]
): Promise<HTMLImageElement | null> {
  const rec = await loadMediaBlob(blobId);
  if (!rec) return null;
  const url = URL.createObjectURL(rec.blob);
  urlsToRevoke.push(url);
  const img = new Image();
  img.src = url;
  await new Promise<void>((resolve) => {
    img.onload = () => resolve();
    img.onerror = () => resolve();
  });
  return img;
}

/**
 * Loads all source video clips, webcam layer, custom background image, and brand watermark
 * needed for shared preview/export compositor parity, with deterministic cleanup.
 */
export async function loadExportMediaAssets(
  project: Project,
  signal: AbortSignal
): Promise<LoadedExportMediaAssets> {
  const urlsToRevoke: string[] = [];
  const videoMap = new Map<string, HTMLVideoElement>();
  let webcamVideo: HTMLVideoElement | null = null;
  let customBgImg: HTMLImageElement | null = null;
  let brandLogoImg: HTMLImageElement | null = null;

  const dispose = () => {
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
    urlsToRevoke.forEach((u) => URL.revokeObjectURL(u));
    urlsToRevoke.length = 0;
  };

  try {
    if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
    if (project.media.captureSource !== 'audio') {
      const primary = await loadVideoElementFromBlobId(project.media.screenBlobId);
      if (!primary) throw new Error('Source screen recording not found in IndexedDB.');
      videoMap.set(project.media.screenBlobId, primary.video);
      urlsToRevoke.push(primary.url);
    }
    if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');

    for (const clip of project.clips) {
      if (clip.sourceBlobId && !videoMap.has(clip.sourceBlobId)) {
        const extra = await loadVideoElementFromBlobId(clip.sourceBlobId);
        if (extra) {
          videoMap.set(clip.sourceBlobId, extra.video);
          urlsToRevoke.push(extra.url);
        }
        if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      }
    }

    if (project.media.webcamBlobId && project.webcamConfig.enabled) {
      const cam = await loadVideoElementFromBlobId(project.media.webcamBlobId);
      if (cam) {
        webcamVideo = cam.video;
        urlsToRevoke.push(cam.url);
      }
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
    }

    if (project.canvasStyle.backgroundType === 'image' && project.canvasStyle.customImageId) {
      customBgImg = await loadImageFromBlobId(project.canvasStyle.customImageId, urlsToRevoke);
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
    }

    if (project.brandWatermark?.logoBlobId) {
      brandLogoImg = await loadImageFromBlobId(project.brandWatermark.logoBlobId, urlsToRevoke);
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
    }

    return { videoMap, webcamVideo, customBgImg, brandLogoImg, dispose };
  } catch (err) {
    dispose();
    throw err;
  }
}
