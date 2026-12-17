import type {
  AnnotationSegment,
  AspectRatio,
  Clip,
  Project,
  SourceCropRect,
  ZoomSegment,
} from '../../types/project';
import type { TelemetryTrack } from '../../types/telemetry';
import { mapTimelineToSource, sourceToTimelineMs } from '../compositor/timelineMath';

export type AutoZoomPresetMode = 'restrained' | 'balanced' | 'detailed';

export interface ZoomSuggestion {
  id: string;
  segment: Omit<ZoomSegment, 'id'>;
  source: 'click' | 'dwell' | 'motion';
  reason: string;
}

export interface FramingSuggestion {
  targetAspect: AspectRatio;
  sourceCrop: SourceCropRect;
  subjectCenterX: number;
  subjectCenterY: number;
  wideContentWarning: boolean;
  confidenceLabel: 'saliency-heuristic' | 'manual-center';
  reason: string;
}

export interface ChapterSuggestion {
  id: string;
  timeMs: number;
  title: string;
  source: 'transcript-pause' | 'clip-boundary' | 'activity-peak';
  selected: boolean;
}

export interface SampledLumaFrame {
  timeMs: number;
  width: number;
  height: number;
  /** Row-major normalized grayscale luma values (length = width * height) */
  luma: Float32Array;
}

export interface TrackedMaskSegmentResult {
  segments: Omit<AnnotationSegment, 'id'>[];
  trackedUntilMs: number;
  stoppedEarly: boolean;
  stopReason?: string;
}

const ZOOM_PRESET_CONFIG: Record<
  AutoZoomPresetMode,
  {
    mergeGapMs: number;
    holdMs: number;
    scale: number;
    maxSegments: number;
    includeDwell: boolean;
    dwellMinMs: number;
  }
> = {
  restrained: {
    mergeGapMs: 3600,
    holdMs: 2200,
    scale: 1.45,
    maxSegments: 5,
    includeDwell: false,
    dwellMinMs: 1100,
  },
  balanced: {
    mergeGapMs: 2200,
    holdMs: 1850,
    scale: 1.75,
    maxSegments: 10,
    includeDwell: true,
    dwellMinMs: 750,
  },
  detailed: {
    mergeGapMs: 1200,
    holdMs: 1500,
    scale: 1.95,
    maxSegments: 16,
    includeDwell: true,
    dwellMinMs: 550,
  },
};

interface CursorPointCandidate {
  timelineMs: number;
  x: number;
  y: number;
  source: 'click' | 'dwell';
  reason: string;
}

/**
 * Generates reviewable smart-zoom suggestions from cursor click clusters, hover dwells,
 * or precomputed motion segments while filtering out overlaps with existing zoom keyframes.
 */
export function suggestSmartZooms(options: {
  telemetry?: TelemetryTrack;
  clips: Clip[];
  existingZooms?: ZoomSegment[];
  motionFallback?: ZoomSegment[];
  mode?: AutoZoomPresetMode;
}): ZoomSuggestion[] {
  const mode = options.mode ?? 'balanced';
  const cfg = ZOOM_PRESET_CONFIG[mode];
  const existing = options.existingZooms ?? [];
  const candidates: CursorPointCandidate[] = [];

  if (options.telemetry && options.telemetry.cursorEvents.length > 0) {
    const events = options.telemetry.cursorEvents;
    for (const ev of events) {
      if (ev.type === 'click' || ev.type === 'mousedown') {
        const tMs = sourceToTimelineMs(options.clips, ev.t);
        if (tMs === null) continue;
        candidates.push({
          timelineMs: tMs,
          x: ev.x,
          y: ev.y,
          source: 'click',
          reason: `Pointer click at ${(tMs / 1000).toFixed(1)}s`,
        });
      }
    }

    if (cfg.includeDwell && events.length >= 6) {
      let anchor = events[0];
      for (let i = 1; i < events.length; i++) {
        const cur = events[i];
        const dist = Math.hypot(cur.x - anchor.x, cur.y - anchor.y);
        if (dist > 0.04) {
          const span = cur.t - anchor.t;
          if (span >= cfg.dwellMinMs) {
            const tMs = sourceToTimelineMs(options.clips, anchor.t + Math.round(span * 0.4));
            if (
              tMs !== null &&
              !candidates.some((c) => Math.abs(c.timelineMs - tMs) < 1200)
            ) {
              candidates.push({
                timelineMs: tMs,
                x: anchor.x,
                y: anchor.y,
                source: 'dwell',
                reason: `Cursor focus dwell (${(span / 1000).toFixed(1)}s)`,
              });
            }
          }
          anchor = cur;
        }
      }
    }
  }

  candidates.sort((a, b) => a.timelineMs - b.timelineMs);

  const built: ZoomSuggestion[] = [];
  for (const pt of candidates) {
    const prev = built[built.length - 1];
    if (prev && pt.timelineMs - prev.segment.endTimeMs < cfg.mergeGapMs) {
      prev.segment.endTimeMs = Math.max(prev.segment.endTimeMs, Math.round(pt.timelineMs + cfg.holdMs * 0.72));
      prev.segment.targetX = Number(Math.max(0.14, Math.min(0.86, prev.segment.targetX * 0.45 + pt.x * 0.55)).toFixed(3));
      prev.segment.targetY = Number(Math.max(0.14, Math.min(0.86, prev.segment.targetY * 0.45 + pt.y * 0.55)).toFixed(3));
      continue;
    }

    const startTimeMs = Math.max(0, Math.round(pt.timelineMs - 240));
    const endTimeMs = startTimeMs + cfg.holdMs;
    const overlapsExisting = existing.some(
      (z) => startTimeMs < z.endTimeMs + 250 && endTimeMs > z.startTimeMs - 250
    );
    if (overlapsExisting) continue;

    built.push({
      id: `z_sug_${built.length}_${startTimeMs}`,
      source: pt.source,
      reason: pt.reason,
      segment: {
        startTimeMs,
        endTimeMs,
        scale: cfg.scale,
        targetX: Number(Math.max(0.14, Math.min(0.86, pt.x)).toFixed(3)),
        targetY: Number(Math.max(0.14, Math.min(0.86, pt.y)).toFixed(3)),
        preset: mode === 'restrained' ? 'smooth' : mode === 'detailed' ? 'bouncy' : 'snappy',
      },
    });
  }

  if (built.length === 0 && options.motionFallback && options.motionFallback.length > 0) {
    return options.motionFallback
      .filter(
        (z) =>
          !existing.some(
            (ex) => z.startTimeMs < ex.endTimeMs + 250 && z.endTimeMs > ex.startTimeMs - 250
          )
      )
      .slice(0, cfg.maxSegments)
      .map((z, idx) => ({
        id: `z_motion_${idx}_${z.startTimeMs}`,
        source: 'motion',
        reason: `Frame activity hotspot at ${(z.startTimeMs / 1000).toFixed(1)}s`,
        segment: {
          startTimeMs: z.startTimeMs,
          endTimeMs: z.endTimeMs,
          scale: Math.min(cfg.scale, z.scale),
          targetX: z.targetX,
          targetY: z.targetY,
          preset: z.preset,
        },
      }));
  }

  return built.slice(0, cfg.maxSegments);
}

/**
 * Deterministic spatial saliency crop recommender for portrait/square framing (`9:16`, `4:5`, `1:1`).
 * Never blindly crops dense screen content; returns reviewable coordinates plus a warning
 * when visual edges span most of the horizontal frame.
 */
export function analyzeSmartFramingFromImageData(options: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  targetAspect: AspectRatio;
}): FramingSuggestion {
  const { rgba, width, height, targetAspect } = options;
  const colEnergy = new Float64Array(width);
  let rowWeightedSum = 0;
  let totalEnergy = 0;

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = (y * width + x) * 4;
      const rightIdx = idx + 4;
      const downIdx = idx + width * 4;
      const luma = 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
      const lumaR = 0.299 * rgba[rightIdx] + 0.587 * rgba[rightIdx + 1] + 0.114 * rgba[rightIdx + 2];
      const lumaD = 0.299 * rgba[downIdx] + 0.587 * rgba[downIdx + 1] + 0.114 * rgba[downIdx + 2];
      const grad = Math.abs(luma - lumaR) + Math.abs(luma - lumaD);
      if (grad > 12) {
        // Slightly bias upper-center subject zone over extreme corners/taskbars
        const yWeight = y < height * 0.85 ? 1.0 : 0.45;
        const wGrad = grad * yWeight;
        colEnergy[x] += wGrad;
        rowWeightedSum += (y / height) * wGrad;
        totalEnergy += wGrad;
      }
    }
  }

  let subjectX = 0.5;
  let subjectY = 0.45;
  let activeCols = 0;

  if (totalEnergy > 0) {
    let xSum = 0;
    const avgCol = totalEnergy / Math.max(1, width);
    for (let x = 0; x < width; x++) {
      xSum += (x / width) * colEnergy[x];
      if (colEnergy[x] > avgCol * 0.65) activeCols += 1;
    }
    subjectX = Math.max(0.18, Math.min(0.82, xSum / totalEnergy));
    subjectY = Math.max(0.2, Math.min(0.75, rowWeightedSum / totalEnergy));
  }

  const coverageRatio = activeCols / Math.max(1, width);
  const wideContentWarning = coverageRatio > 0.72;

  // Target horizontal crop fraction for narrower social compositions while respecting [0..0.42] clamp
  const cropWidthFraction =
    targetAspect === '9:16' ? 0.36 : targetAspect === '4:5' ? 0.26 : targetAspect === '1:1' ? 0.22 : 0;

  if (cropWidthFraction <= 0) {
    return {
      targetAspect,
      sourceCrop: { top: 0, right: 0, bottom: 0, left: 0 },
      subjectCenterX: Number(subjectX.toFixed(3)),
      subjectCenterY: Number(subjectY.toFixed(3)),
      wideContentWarning: false,
      confidenceLabel: 'saliency-heuristic',
      reason: 'Landscape framing uses full stage width cleanly.',
    };
  }

  // Distribute total horizontal trim proportionally around subject center so subject remains centered
  const rawLeft = Math.max(0, Math.min(cropWidthFraction, (subjectX - 0.5) * 1.15 + cropWidthFraction / 2));
  const rawRight = Math.max(0, Math.min(0.42, cropWidthFraction - rawLeft));
  const left = Number(Math.min(0.42, rawLeft).toFixed(3));
  const right = Number(Math.min(0.42, rawRight).toFixed(3));

  return {
    targetAspect,
    sourceCrop: { top: 0, right, bottom: 0, left },
    subjectCenterX: Number(subjectX.toFixed(3)),
    subjectCenterY: Number(subjectY.toFixed(3)),
    wideContentWarning,
    confidenceLabel: totalEnergy > 0 ? 'saliency-heuristic' : 'manual-center',
    reason: wideContentWarning
      ? `Dense wide content spans ~${Math.round(coverageRatio * 100)}% of width; review crop before applying.`
      : `Centered near horizontal activity peak (${Math.round(subjectX * 100)}%) for ${targetAspect}.`,
  };
}

/**
 * Computes conservative deterministic chapter & highlight suggestions from existing
 * transcript pauses, clip boundaries, and cursor click bursts without inventing AI summaries.
 */
export function suggestChaptersFromProject(project: Project): ChapterSuggestion[] {
  const suggestions: ChapterSuggestion[] = [];
  const totalMs = project.clips.reduce(
    (sum, c) =>
      sum + (c.isFreeze ? Math.max(300, c.freezeDurationMs ?? 1500) : Math.max(100, Math.round((c.sourceEndMs - c.sourceStartMs) / Math.max(0.25, c.speed)))),
    0
  );
  if (totalMs < 2000) return [];

  const pushCandidate = (
    timeMs: number,
    title: string,
    source: ChapterSuggestion['source']
  ) => {
    const clamped = Math.max(0, Math.min(totalMs - 300, Math.round(timeMs)));
    if (suggestions.some((s) => Math.abs(s.timeMs - clamped) < 3500)) return;
    suggestions.push({
      id: `chap_sug_${suggestions.length}_${clamped}`,
      timeMs: clamped,
      title: title.trim().slice(0, 48) || `Section ${suggestions.length + 1}`,
      source,
      selected: true,
    });
  };

  const activeWords = (project.transcript ?? []).filter((w) => !w.deleted && w.word.trim().length > 0);
  if (activeWords.length > 0) {
    const firstTimelineMs = sourceToTimelineMs(project.clips, activeWords[0].startMs) ?? 0;
    const firstSnippet = activeWords
      .slice(0, 4)
      .map((w) => w.word.replace(/[^\w\s'-]/g, ''))
      .join(' ')
      .trim();
    pushCandidate(
      firstTimelineMs < 1500 ? 0 : firstTimelineMs,
      firstSnippet ? `${firstSnippet}...` : 'Intro',
      'transcript-pause'
    );

    for (let i = 1; i < activeWords.length; i++) {
      const prev = activeWords[i - 1];
      const cur = activeWords[i];
      const gap = cur.startMs - prev.endMs;
      const prevSentenceEnd = /[.!?]$/.test(prev.word.trim());
      if (gap >= 950 || (prevSentenceEnd && gap >= 450)) {
        const tMs = sourceToTimelineMs(project.clips, cur.startMs);
        if (tMs === null) continue;
        const snippet = activeWords
          .slice(i, i + 4)
          .map((w) => w.word.replace(/[^\w\s'-]/g, ''))
          .join(' ')
          .trim();
        pushCandidate(
          tMs,
          snippet ? `${snippet}...` : `Part ${suggestions.length + 1}`,
          'transcript-pause'
        );
      }
    }
  } else {
    pushCandidate(0, 'Intro', 'clip-boundary');
  }

  // Add non-intro clip stitch boundaries (ignoring tiny freeze inserts)
  let cursorMs = 0;
  project.clips.forEach((clip, idx) => {
    const dur = clip.isFreeze
      ? Math.max(300, clip.freezeDurationMs ?? 1500)
      : Math.max(100, Math.round((clip.sourceEndMs - clip.sourceStartMs) / Math.max(0.25, clip.speed)));
    if (idx > 0 && !clip.isFreeze && dur >= 2000) {
      pushCandidate(cursorMs, `Clip ${idx + 1}`, 'clip-boundary');
    }
    cursorMs += dur;
  });

  // Add click cluster highlights if sparse
  const clicks = (project.telemetry?.cursorEvents ?? []).filter(
    (e) => e.type === 'click' || e.type === 'mousedown'
  );
  for (const c of clicks) {
    if (suggestions.length >= 8) break;
    const tMs = sourceToTimelineMs(project.clips, c.t);
    if (tMs !== null && tMs >= 3000) {
      pushCandidate(tMs, `Action · ${(tMs / 1000).toFixed(0)}s`, 'activity-peak');
    }
  }

  return suggestions.sort((a, b) => a.timeMs - b.timeMs).slice(0, 10);
}

export function extractLumaFrameFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  timeMs: number
): SampledLumaFrame {
  const luma = new Float32Array(width * height);
  for (let i = 0; i < luma.length; i++) {
    const o = i * 4;
    luma[i] = 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
  }
  return { timeMs, width, height, luma };
}

function normalizedPatchCorrelation(
  frame: SampledLumaFrame,
  template: Float32Array,
  tplMean: number,
  tplVar: number,
  bx: number,
  by: number,
  bw: number,
  bh: number
): number {
  let sum = 0;
  const n = bw * bh;
  if (n <= 0 || tplVar <= 1e-4) return 0;

  for (let dy = 0; dy < bh; dy++) {
    const rowOff = (by + dy) * frame.width + bx;
    for (let dx = 0; dx < bw; dx++) {
      sum += frame.luma[rowOff + dx];
    }
  }
  const mean = sum / n;

  let num = 0;
  let patchVar = 0;
  for (let dy = 0; dy < bh; dy++) {
    const rowOff = (by + dy) * frame.width + bx;
    const tplOff = dy * bw;
    for (let dx = 0; dx < bw; dx++) {
      const a = frame.luma[rowOff + dx] - mean;
      const b = template[tplOff + dx] - tplMean;
      num += a * b;
      patchVar += a * a;
    }
  }
  const denom = Math.sqrt(patchVar * tplVar);
  return denom > 1e-4 ? num / denom : 0;
}

/**
 * Deterministic bounded template-correlation tracker for moving privacy masks or callouts.
 * Searches a local neighborhood (+/- 14% per step) across sequential luma frames and stops
 * cleanly whenever normalized correlation drops below `minConfidence` (preventing silent drift).
 */
export function trackOverlayRegionAcrossFrames(options: {
  frames: SampledLumaFrame[];
  initialSegment: AnnotationSegment;
  minConfidence?: number;
}): TrackedMaskSegmentResult {
  const { frames, initialSegment } = options;
  const minConf = options.minConfidence ?? 0.62;
  if (frames.length < 2) {
    return {
      segments: [],
      trackedUntilMs: initialSegment.endTimeMs,
      stoppedEarly: false,
    };
  }

  const f0 = frames[0];
  const bw = Math.max(4, Math.min(f0.width - 2, Math.round(initialSegment.width * f0.width)));
  const bh = Math.max(3, Math.min(f0.height - 2, Math.round(initialSegment.height * f0.height)));
  let curX = Math.max(0, Math.min(f0.width - bw, Math.round(initialSegment.x * f0.width)));
  let curY = Math.max(0, Math.min(f0.height - bh, Math.round(initialSegment.y * f0.height)));

  const extractTemplate = (frame: SampledLumaFrame, x: number, y: number) => {
    const tpl = new Float32Array(bw * bh);
    let sum = 0;
    for (let dy = 0; dy < bh; dy++) {
      const rowOff = (y + dy) * frame.width + x;
      const tOff = dy * bw;
      for (let dx = 0; dx < bw; dx++) {
        const val = frame.luma[rowOff + dx];
        tpl[tOff + dx] = val;
        sum += val;
      }
    }
    const mean = sum / tpl.length;
    let varSum = 0;
    for (let i = 0; i < tpl.length; i++) {
      const d = tpl[i] - mean;
      varSum += d * d;
    }
    return { tpl, mean, varSum };
  };

  let ref = extractTemplate(f0, curX, curY);
  if (ref.varSum <= 1e-4) {
    return {
      segments: [],
      trackedUntilMs: f0.timeMs,
      stoppedEarly: true,
      stopReason: 'Selected region lacks visual texture to track reliably; adjust mask manually.',
    };
  }

  const trackedPoints: { timeMs: number; x: number; y: number }[] = [
    { timeMs: f0.timeMs, x: curX / f0.width, y: curY / f0.height },
  ];

  const maxDx = Math.max(6, Math.round(f0.width * 0.14));
  const maxDy = Math.max(4, Math.round(f0.height * 0.14));
  let stoppedEarly = false;
  let stopReason: string | undefined;
  let lastGoodMs = f0.timeMs;

  for (let i = 1; i < frames.length; i++) {
    const fr = frames[i];
    if (fr.width !== f0.width || fr.height !== f0.height) break;

    const minSearchX = Math.max(0, curX - maxDx);
    const maxSearchX = Math.min(fr.width - bw, curX + maxDx);
    const minSearchY = Math.max(0, curY - maxDy);
    const maxSearchY = Math.min(fr.height - bh, curY + maxDy);

    let bestScore = normalizedPatchCorrelation(
      fr,
      ref.tpl,
      ref.mean,
      ref.varSum,
      curX,
      curY,
      bw,
      bh
    );
    let bestX = curX;
    let bestY = curY;

    // Fine 1px local scan (+/- 4px) + coarse 2px scan across full search box
    for (let sy = minSearchY; sy <= maxSearchY; sy++) {
      const fineY = Math.abs(sy - curY) <= 4;
      for (let sx = minSearchX; sx <= maxSearchX; sx++) {
        const fineX = Math.abs(sx - curX) <= 4;
        if (!(fineY && fineX) && ((sx - curX) % 2 !== 0 || (sy - curY) % 2 !== 0)) continue;
        const score = normalizedPatchCorrelation(fr, ref.tpl, ref.mean, ref.varSum, sx, sy, bw, bh);
        if (score > bestScore) {
          bestScore = score;
          bestX = sx;
          bestY = sy;
        }
      }
    }

    // Refine 1px around best match
    for (let sy = Math.max(0, bestY - 1); sy <= Math.min(fr.height - bh, bestY + 1); sy++) {
      for (let sx = Math.max(0, bestX - 1); sx <= Math.min(fr.width - bw, bestX + 1); sx++) {
        const score = normalizedPatchCorrelation(fr, ref.tpl, ref.mean, ref.varSum, sx, sy, bw, bh);
        if (score > bestScore) {
          bestScore = score;
          bestX = sx;
          bestY = sy;
        }
      }
    }

    if (bestScore < minConf) {
      stoppedEarly = true;
      stopReason = `Tracking stopped safely at ${(fr.timeMs / 1000).toFixed(1)}s (match confidence ${(Math.max(0, bestScore) * 100).toFixed(0)}% < ${Math.round(minConf * 100)}%) to avoid drifting.`;
      break;
    }

    curX = bestX;
    curY = bestY;
    lastGoodMs = fr.timeMs;
    trackedPoints.push({ timeMs: fr.timeMs, x: curX / fr.width, y: curY / fr.height });
    if (bestScore >= 0.85) {
      ref = extractTemplate(fr, curX, curY);
    }
  }

  // Collapse adjacent segments with minimal movement (<0.8%) to keep timeline lightweight
  const segments: Omit<AnnotationSegment, 'id'>[] = [];
  for (let i = 0; i < trackedPoints.length; i++) {
    const pt = trackedPoints[i];
    const nextMs =
      i + 1 < trackedPoints.length
        ? trackedPoints[i + 1].timeMs
        : Math.max(pt.timeMs + 350, Math.min(initialSegment.endTimeMs, lastGoodMs + 350));
    const prev = segments[segments.length - 1];
    if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) < 0.008) {
      prev.endTimeMs = nextMs;
    } else {
      segments.push({
        ...initialSegment,
        startTimeMs: pt.timeMs,
        endTimeMs: nextMs,
        x: Number(pt.x.toFixed(4)),
        y: Number(pt.y.toFixed(4)),
      });
    }
  }

  // When tracking halts early on a privacy mask before endTimeMs, preserve a safe-hold segment
  // flagged `trackingUncertain: true` so sensitive content is never silently exposed mid-clip.
  if (stoppedEarly && initialSegment.type.startsWith('privacy-') && segments.length > 0) {
    const tail = segments[segments.length - 1];
    if (tail.endTimeMs < initialSegment.endTimeMs) {
      segments.push({
        ...initialSegment,
        startTimeMs: tail.endTimeMs,
        endTimeMs: initialSegment.endTimeMs,
        x: tail.x,
        y: tail.y,
        trackingUncertain: true,
        trackingNote: stopReason,
      });
    }
  }

  return {
    segments: segments.slice(0, 24),
    trackedUntilMs: lastGoodMs,
    stoppedEarly,
    stopReason,
  };
}

/**
 * Decodes sampled frames from a video Blob on an offscreen 160x90 canvas for either
 * Smart Framing or Bounded Moving-Mask Tracking, releasing the object URL safely in finally.
 */
export async function sampleVideoFramesRgba(options: {
  videoBlob: Blob;
  clips: Clip[];
  timesMs: number[];
  sampleWidth?: number;
  sampleHeight?: number;
  signal?: AbortSignal;
}): Promise<{ timeMs: number; width: number; height: number; rgba: Uint8ClampedArray }[]> {
  const w = options.sampleWidth ?? 160;
  const h = options.sampleHeight ?? 90;
  const url = URL.createObjectURL(options.videoBlob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const frames: { timeMs: number; width: number; height: number; rgba: Uint8ClampedArray }[] = [];

  try {
    if (!ctx) return [];
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error('Failed to decode video frames.'));
    });

    for (const tMs of options.timesMs) {
      if (options.signal?.aborted) break;
      const mapping = mapTimelineToSource(options.clips, tMs);
      if (!mapping) continue;
      const targetSec = mapping.sourceTimeMs / 1000;
      if (Math.abs(video.currentTime - targetSec) > 0.025) {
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
      frames.push({
        timeMs: tMs,
        width: w,
        height: h,
        rgba: new Uint8ClampedArray(ctx.getImageData(0, 0, w, h).data),
      });
    }
    return frames;
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
