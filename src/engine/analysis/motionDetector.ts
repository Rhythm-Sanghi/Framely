import type { Clip, ZoomSegment } from '../../types/project';
import { mapTimelineToSource } from '../compositor/timelineMath';
import { getEditedDurationMs } from '../../store/useProjectStore';

interface MotionHotspot {
  timeMs: number;
  cx: number;
  cy: number;
  areaRatio: number;
  score: number;
}

/**
 * Samples frames at ~2fps across the edited timeline, computes lightweight pixel-diff
 * bounding boxes on a 160x90 analysis canvas, and proposes clean zoom keyframes
 * around UI activity hotspots (dialogs, menus, clicks, typing focus).
 */
export async function suggestZoomsFromMotion(
  videoBlob: Blob,
  clips: Clip[],
  onProgress?: (pct: number) => void
): Promise<ZoomSegment[]> {
  const totalMs = getEditedDurationMs(clips);
  if (totalMs < 1000) return [];

  const url = URL.createObjectURL(videoBlob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;

  const w = 160;
  const h = 90;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  try {
    if (!ctx) return [];

    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error('Failed to decode video for motion analysis'));
    });

    const stepMs = 500; // 2fps
    const totalSteps = Math.max(1, Math.floor(totalMs / stepMs));
    let prevData: Uint8ClampedArray | null = null;
    const hotspots: MotionHotspot[] = [];

    for (let step = 0; step <= totalSteps; step++) {
      const tMs = Math.min(totalMs - 20, step * stepMs);
      const mapping = mapTimelineToSource(clips, tMs);
      if (!mapping) continue;

      const targetSec = mapping.sourceTimeMs / 1000;
      if (Math.abs(video.currentTime - targetSec) > 0.03) {
        video.currentTime = targetSec;
        await new Promise<void>((resolve) => {
          const onSeeked = () => {
            video.removeEventListener('seeked', onSeeked);
            resolve();
          };
          video.addEventListener('seeked', onSeeked);
          setTimeout(resolve, 400);
        });
      }

      ctx.drawImage(video, 0, 0, w, h);
      const current = ctx.getImageData(0, 0, w, h).data;

      if (prevData) {
        let minX = w;
        let maxX = 0;
        let minY = h;
        let maxY = 0;
        let changedPixels = 0;
        let sumX = 0;
        let sumY = 0;

        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = (y * w + x) * 4;
            const diff =
              Math.abs(current[idx] - prevData[idx]) +
              Math.abs(current[idx + 1] - prevData[idx + 1]) +
              Math.abs(current[idx + 2] - prevData[idx + 2]);
            if (diff > 55) {
              changedPixels++;
              sumX += x;
              sumY += y;
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }

        const pixelRatio = changedPixels / (w * h);
        // Ignore tiny noise (<0.4%) and full-screen page scrolls/transitions (>45%)
        if (pixelRatio >= 0.004 && pixelRatio <= 0.45 && changedPixels > 0) {
          const bboxArea = ((maxX - minX + 1) * (maxY - minY + 1)) / (w * h);
          hotspots.push({
            timeMs: tMs,
            cx: sumX / changedPixels / w,
            cy: sumY / changedPixels / h,
            areaRatio: bboxArea,
            score: pixelRatio * (1 - bboxArea * 0.5),
          });
        }
      }

      prevData = new Uint8ClampedArray(current);
      onProgress?.(Math.round(((step + 1) / (totalSteps + 1)) * 100));
    }

    // Cluster nearby hotspots into clean, non-overlapping zoom segments
    const proposals: ZoomSegment[] = [];
    for (const hs of hotspots) {
      const prev = proposals[proposals.length - 1];
      if (
        prev &&
        hs.timeMs - prev.endTimeMs < 900 &&
        Math.hypot(hs.cx - prev.targetX, hs.cy - prev.targetY) < 0.22
      ) {
        // Extend existing zoom segment & smooth centroid
        prev.endTimeMs = Math.min(totalMs, hs.timeMs + 1400);
        prev.targetX = prev.targetX * 0.6 + hs.cx * 0.4;
        prev.targetY = prev.targetY * 0.6 + hs.cy * 0.4;
      } else if (!prev || hs.timeMs >= prev.endTimeMs + 500) {
        const start = Math.max(0, hs.timeMs - 250);
        const end = Math.min(totalMs, start + 2200);
        if (end - start >= 800) {
          const scale = hs.areaRatio < 0.08 ? 2.1 : hs.areaRatio < 0.2 ? 1.7 : 1.45;
          proposals.push({
            id: `zoom_${Math.random().toString(36).slice(2, 9)}`,
            startTimeMs: Math.round(start),
            endTimeMs: Math.round(end),
            scale: Number(scale.toFixed(1)),
            targetX: Math.max(0.15, Math.min(0.85, hs.cx)),
            targetY: Math.max(0.15, Math.min(0.85, hs.cy)),
            preset: 'snappy',
          });
        }
      }
    }

    return proposals.slice(0, 12);
  } finally {
    URL.revokeObjectURL(url);
  }
}
