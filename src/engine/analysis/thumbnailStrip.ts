import { loadMediaBlob } from '../../db/database';

export interface FilmstripFrame {
  timeMs: number;
  dataUrl: string;
}

export type FilmstripStatus = 'loading' | 'ready' | 'unavailable';

const MAX_CACHED_BLOBS = 12;
const filmstripCache = new Map<string, FilmstripFrame[]>();
const pendingExtractions = new Map<string, Promise<FilmstripFrame[]>>();

function touchLru(blobId: string, frames: FilmstripFrame[]): void {
  if (filmstripCache.has(blobId)) {
    filmstripCache.delete(blobId);
  }
  filmstripCache.set(blobId, frames);
  while (filmstripCache.size > MAX_CACHED_BLOBS) {
    const oldest = filmstripCache.keys().next().value;
    if (oldest !== undefined) {
      filmstripCache.delete(oldest);
    } else {
      break;
    }
  }
}

export function getCachedFilmstrip(blobId: string): FilmstripFrame[] | undefined {
  const existing = filmstripCache.get(blobId);
  if (existing) {
    // Refresh LRU recency
    filmstripCache.delete(blobId);
    filmstripCache.set(blobId, existing);
  }
  return existing;
}

export function clearFilmstripCache(blobId?: string): void {
  if (blobId) {
    filmstripCache.delete(blobId);
    pendingExtractions.delete(blobId);
  } else {
    filmstripCache.clear();
    pendingExtractions.clear();
  }
}

function yieldIdle(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(() => resolve(), { timeout: 50 });
    } else {
      setTimeout(resolve, 12);
    }
  });
}

/**
 * Extracts evenly spaced thumbnails across a source recording with bounded LRU caching,
 * non-blocking idle yields, and progressive frame callbacks so early frames appear immediately.
 */
export async function extractClipFilmstrip(
  blobId: string,
  durationMs: number,
  signal?: AbortSignal,
  onProgress?: (frames: FilmstripFrame[], status: FilmstripStatus) => void
): Promise<FilmstripFrame[]> {
  const cached = getCachedFilmstrip(blobId);
  if (cached && cached.length > 0) {
    onProgress?.(cached, 'ready');
    return cached;
  }

  const existing = pendingExtractions.get(blobId);
  if (existing) {
    const res = await existing;
    if (!signal?.aborted) {
      onProgress?.(res, res.length > 0 ? 'ready' : 'unavailable');
    }
    return res;
  }

  const task = (async (): Promise<FilmstripFrame[]> => {
    const rec = await loadMediaBlob(blobId);
    if (!rec || rec.blob.size === 0 || rec.mimeType.startsWith('audio/') || signal?.aborted) {
      onProgress?.([], 'unavailable');
      return [];
    }

    const url = URL.createObjectURL(rec.blob);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';

    try {
      video.src = url;
      await new Promise<void>((resolve, reject) => {
        const onMeta = () => resolve();
        const onErr = () => reject(new Error('Filmstrip metadata load failed'));
        video.addEventListener('loadedmetadata', onMeta, { once: true });
        video.addEventListener('error', onErr, { once: true });
      });

      if (signal?.aborted) return [];

      const safeDurMs = Number.isFinite(video.duration) && video.duration > 0
        ? video.duration * 1000
        : Math.max(1000, durationMs);

      const frameCount = safeDurMs > 120_000 ? 16 : safeDurMs > 20_000 ? 14 : 12;
      const thumbW = 120;
      const thumbH = 68;
      const canvas = document.createElement('canvas');
      canvas.width = thumbW;
      canvas.height = thumbH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        onProgress?.([], 'unavailable');
        return [];
      }

      const frames: FilmstripFrame[] = [];
      for (let i = 0; i < frameCount; i++) {
        if (signal?.aborted) break;
        const frac = frameCount <= 1 ? 0 : i / (frameCount - 1);
        const tMs = Math.min(Math.max(0, safeDurMs - 60), Math.round(frac * safeDurMs));

        try {
          await new Promise<void>((resolve) => {
            let done = false;
            const finish = () => {
              if (done) return;
              done = true;
              clearTimeout(timer);
              video.removeEventListener('seeked', finish);
              resolve();
            };
            const timer = window.setTimeout(finish, 650);
            video.addEventListener('seeked', finish, { once: true });
            video.currentTime = tMs / 1000;
          });

          if (signal?.aborted) break;

          if (video.readyState >= 2) {
            ctx.fillStyle = '#0c0c0e';
            ctx.fillRect(0, 0, thumbW, thumbH);
            const vw = Math.max(1, video.videoWidth || 16);
            const vh = Math.max(1, video.videoHeight || 9);
            const scale = Math.max(thumbW / vw, thumbH / vh);
            const dw = vw * scale;
            const dh = vh * scale;
            ctx.drawImage(video, (thumbW - dw) / 2, (thumbH - dh) / 2, dw, dh);
            frames.push({
              timeMs: tMs,
              dataUrl: canvas.toDataURL('image/jpeg', 0.66),
            });
            onProgress?.([...frames], 'loading');
          }
        } catch {
          // Skip transient seek failures gracefully
        }

        await yieldIdle();
      }

      if (frames.length > 0 && !signal?.aborted) {
        touchLru(blobId, frames);
        onProgress?.(frames, 'ready');
      } else if (!signal?.aborted) {
        onProgress?.([], 'unavailable');
      }
      return frames;
    } catch {
      if (!signal?.aborted) onProgress?.([], 'unavailable');
      return [];
    } finally {
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      pendingExtractions.delete(blobId);
    }
  })();

  pendingExtractions.set(blobId, task);
  return task;
}
