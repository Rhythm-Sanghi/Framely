import type { Project } from '../../types/project';
import { applyLookRecipe, type LookRecipe } from '../presets/lookRecipes';
import { renderFrame } from './renderFrame';
import { getCanvasDimensions } from './timelineMath';

let activeSourceSnapshot: { mediaId: string; frameKey: string; timelineTimeMs: number; canvas: HTMLCanvasElement } | null = null;
const snapshotListeners = new Set<() => void>();
const thumbnailCache = new Map<string, string>();
const MAX_CACHE_ENTRIES = 60;

export function subscribeToLookThumbnailSource(listener: () => void): () => void {
  snapshotListeners.add(listener);
  return () => { snapshotListeners.delete(listener); };
}

export function getLookThumbnailSourceId(): string | null {
  return activeSourceSnapshot?.frameKey ?? null;
}

/**
 * Captures a lightweight 320x180 snapshot from the active project screen video
 * so Studio Look thumbnails render the user's real recording through `renderFrame`.
 */
export function captureLookThumbnailSource(
  mediaId: string,
  screenVideo: HTMLVideoElement | null,
  timelineTimeMs: number
): void {
  if (!screenVideo || screenVideo.readyState < 2 || screenVideo.videoWidth <= 0) return;
  const frameKey = `${mediaId}:${screenVideo.currentSrc}:${Math.round(screenVideo.currentTime * 30)}:${Math.round(timelineTimeMs * 0.03)}`;
  if (activeSourceSnapshot?.frameKey === frameKey) return;

  const w = 320;
  const h = Math.max(120, Math.round((320 * screenVideo.videoHeight) / Math.max(1, screenVideo.videoWidth)));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return;
  try {
    ctx.drawImage(screenVideo, 0, 0, w, h);
    activeSourceSnapshot = { mediaId, frameKey, timelineTimeMs, canvas: c };
    snapshotListeners.forEach((listener) => listener());
  } catch {
    // Ignore tainted or unready frame
  }
}

export function clearLookThumbnailCache(): void {
  activeSourceSnapshot = null;
  thumbnailCache.clear();
}

export function renderLookThumbnailDataUrl(
  project: Project,
  recipe: LookRecipe
): string {
  if (activeSourceSnapshot?.mediaId !== project.media.screenBlobId) return '';
  const { frameKey, timelineTimeMs, canvas: sourceCanvas } = activeSourceSnapshot;
  const ar = project.canvasStyle.aspectRatio;
  const cacheKey = JSON.stringify([frameKey, recipe.id, project.canvasStyle, project.zoomSegments]);
  const cached = thumbnailCache.get(cacheKey);
  if (cached) return cached;

  const dims = getCanvasDimensions(ar, sourceCanvas.width, sourceCanvas.height, '720p');
  const maxW = 240;
  const scale = maxW / Math.max(dims.width, dims.height);
  const w = Math.max(48, Math.round(dims.width * scale));
  const h = Math.max(48, Math.round(dims.height * scale));

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');
  if (!ctx) return '';

  const previewProj: Project = {
    ...applyLookRecipe(project, recipe),
    // Keep thumbnails focused on Look aesthetics without unrelated overlay clutter
    captionConfig: project.captionConfig ? { ...project.captionConfig, enabled: false } : undefined,
    retentionBar: project.retentionBar ? { ...project.retentionBar, enabled: false } : undefined,
    lowerThird: project.lowerThird ? { ...project.lowerThird, enabled: false } : undefined,
    webcamConfig: { ...project.webcamConfig, enabled: false },
  };

  renderFrame(ctx, previewProj, timelineTimeMs, { screenVideo: sourceCanvas }, w, h);

  const dataUrl = out.toDataURL('image/jpeg', 0.84);
  if (thumbnailCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = thumbnailCache.keys().next().value;
    if (oldest) thumbnailCache.delete(oldest);
  }
  thumbnailCache.set(cacheKey, dataUrl);
  return dataUrl;
}
