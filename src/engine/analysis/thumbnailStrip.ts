import { loadMediaBlob } from '../../db/database';

export interface FilmstripFrame {
  timeMs: number;
  dataUrl: string;
}

const filmstripCache = new Map<string, FilmstripFrame[]>();
const pendingExtractions = new Map<string, Promise<FilmstripFrame[]>>();

export function getCachedFilmstrip(blobId: string): FilmstripFrame[] | undefined {
  return filmstripCache.get(blobId);
}

export function clearFilmstripCache(blobId?: string): void {
  if (blobId) {
    filmstripCache.delete(blobId);
  } else {
    filmstripCache.clear();
  }
}

function yieldIdle(): Promise<void> {
  return new Promise((resolve) => {
    const win = typeof window !== 'undefined' ? window : undefined;
    const ric = win && 'requestIdleCallback' in win
      ? (win as unknown as { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback
      : null;
    if (ric) {
      ric(() => resolve(), { timeout: 60 });
    } else {
      setTimeout(resolve, 12);
    }
  });
}

/**
 * Asynchronously extracts 8-10 lightweight `120x68` JPEG thumbnails across a media blob
 * on idle frames without stalling UI interaction or video playback. Cached per `blobId`.
 */
export async function extractClipFilmstrip(
  blobId: string,
  durationMs: number,
  signal?: AbortSignal
): Promise<FilmstripFrame[]> {
  const cached = filmstripCache.get(blobId);
  if (cached && cached.length > 0) return cached;

  const existing = pendingExtractions.get(blobId);
  if (existing) return existing;

  const task = (async (): Promise<FilmstripFrame[]> => {
    const rec = await loadMediaBlob(blobId);
    if (!rec || signal?.aborted) return [];

    const url = URL.createObjectURL(rec.blob);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';

    try {
      video.src = url;
      await new Promise<void>((resolve, reject) => {
        video.onloadeddata = () => resolve();
        video.onerror = () => reject(new Error('Filmstrip video load failed'));
        setTimeout(resolve, 1800);
      });

      const realDurMs =
        Number.isFinite(video.duration) && video.duration > 0
          ? video.duration * 1000
          : Math.max(1000, durationMs);
      const count = Math.min(10, Math.max(6, Math.round(realDurMs / 1500)));

      const canvas = document.createElement('canvas');
      canvas.width = 120;
      canvas.height = 68;
      const ctx = canvas.getContext('2d');
      if (!ctx) return [];

      const frames: FilmstripFrame[] = [];
      for (let i = 0; i < count; i++) {
        if (signal?.aborted) break;
        const tMs = Math.round(((i + 0.5) / count) * realDurMs);
        const targetSec = Math.min(Math.max(0.02, tMs / 1000), Math.max(0.05, realDurMs / 1000 - 0.04));

        if (Math.abs(video.currentTime - targetSec) > 0.015) {
          await new Promise<void>((resolve) => {
            const onSeeked = () => {
              video.removeEventListener('seeked', onSeeked);
              resolve();
            };
            video.addEventListener('seeked', onSeeked);
            video.currentTime = targetSec;
            setTimeout(() => {
              video.removeEventListener('seeked', onSeeked);
              resolve();
            }, 350);
          });
        }

        if (video.readyState >= 2) {
          ctx.fillStyle = '#09090b';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          frames.push({
            timeMs: tMs,
            dataUrl: canvas.toDataURL('image/jpeg', 0.62),
          });
        }
        await yieldIdle();
      }

      if (frames.length > 0 && !signal?.aborted) {
        filmstripCache.set(blobId, frames);
      }
      return frames;
    } catch {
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
