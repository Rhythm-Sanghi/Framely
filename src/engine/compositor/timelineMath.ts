import {
  clampCustomAspectRatio,
  type AspectRatio,
  type ChapterMarker,
  type Clip,
  type CustomAspectRatio,
  type ExportResolution,
  type Project,
  type VoiceoverClip,
} from '../../types/project';

export interface TimelineSourceMapping {
  clip: Clip;
  clipIndex: number;
  sourceTimeMs: number;
  speed: number;
}

export function getClipDurationMs(clip: Clip): number {
  if (clip.isFreeze) {
    return Math.max(200, clip.freezeDurationMs ?? 2000);
  }
  return Math.max(0, clip.sourceEndMs - clip.sourceStartMs) / clip.speed;
}

export function sourceToTimelineMs(clips: Clip[], sourceTimeMs: number): number | null {
  let cursor = 0;
  for (const clip of clips) {
    const dur = getClipDurationMs(clip);
    if (!clip.isFreeze && sourceTimeMs >= clip.sourceStartMs && sourceTimeMs <= clip.sourceEndMs) {
      return cursor + (sourceTimeMs - clip.sourceStartMs) / clip.speed;
    }
    cursor += dur;
  }
  return null;
}

export function mapTimelineToSource(
  clips: Clip[],
  timelineMs: number
): TimelineSourceMapping | null {
  if (clips.length === 0) return null;

  let cursor = 0;
  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const clipDuration = getClipDurationMs(clip);
    if (timelineMs <= cursor + clipDuration || i === clips.length - 1) {
      if (clip.isFreeze) {
        return {
          clip,
          clipIndex: i,
          sourceTimeMs: clip.sourceStartMs,
          speed: 1,
        };
      }
      const localElapsed = Math.max(0, Math.min(timelineMs - cursor, clipDuration));
      const sourceTimeMs = Math.min(
        clip.sourceEndMs,
        clip.sourceStartMs + localElapsed * clip.speed
      );
      return {
        clip,
        clipIndex: i,
        sourceTimeMs,
        speed: clip.speed,
      };
    }
    cursor += clipDuration;
  }

  return null;
}

export function getClipTimelineBounds(
  clips: Clip[],
  clipIndex: number
): { startMs: number; endMs: number } {
  let startMs = 0;
  for (let i = 0; i < clips.length; i++) {
    const dur = getClipDurationMs(clips[i]);
    if (i === clipIndex) {
      return { startMs, endMs: startMs + dur };
    }
    startMs += dur;
  }
  return { startMs: 0, endMs: 0 };
}

export function getCanvasDimensions(
  aspectRatio: AspectRatio,
  sourceWidth: number,
  sourceHeight: number,
  resolution: ExportResolution = '1080p',
  customAspectRatio?: CustomAspectRatio
): { width: number; height: number } {
  const baseHeight =
    resolution === '4k'
      ? 2160
      : resolution === '1440p'
      ? 1440
      : resolution === '1080p'
      ? 1080
      : 720;

  // Force even integer dimensions for H.264 WebCodecs encoders
  const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);

  switch (aspectRatio) {
    case '16:9':
      return { width: even((baseHeight * 16) / 9), height: even(baseHeight) };
    case '9:16':
      return { width: even(baseHeight), height: even((baseHeight * 16) / 9) };
    case '1:1':
      return { width: even(baseHeight), height: even(baseHeight) };
    case '4:5':
      return { width: even(baseHeight), height: even((baseHeight * 5) / 4) };
    case '4:3':
      return { width: even((baseHeight * 4) / 3), height: even(baseHeight) };
    case 'custom': {
      const custom = clampCustomAspectRatio(customAspectRatio);
      if (resolution === '1080p') {
        return { width: custom.width, height: custom.height };
      }
      const scale =
        resolution === '4k' ? 2 : resolution === '1440p' ? 1440 / 1080 : 720 / 1080;
      const w = Math.max(320, Math.min(3840, even(custom.width * scale)));
      const h = Math.max(320, Math.min(3840, even(custom.height * scale)));
      return { width: w, height: h };
    }
    case 'auto': {
      const ratio = sourceWidth > 0 && sourceHeight > 0 ? sourceWidth / sourceHeight : 16 / 9;
      if (ratio >= 1) {
        return { width: even(baseHeight * ratio), height: even(baseHeight) };
      }
      return { width: even(baseHeight), height: even(baseHeight / ratio) };
    }
  }
}

/**
 * Returns sorted unique timeline edit boundary timestamps (clip cuts, chapters,
 * zoom/layout/overlay segment edges, and start/end) for boundary jumping and snapping.
 */
export function getEditBoundariesMs(project: Project): number[] {
  const pts = new Set<number>([0]);
  let cursor = 0;
  for (let i = 0; i < project.clips.length; i++) {
    cursor += getClipDurationMs(project.clips[i]);
    pts.add(Math.round(cursor));
  }
  for (const ch of project.chapters ?? []) pts.add(Math.round(ch.timeMs));
  for (const z of project.zoomSegments ?? []) {
    pts.add(Math.round(z.startTimeMs));
    pts.add(Math.round(z.endTimeMs));
  }
  for (const l of project.layoutSegments ?? []) {
    pts.add(Math.round(l.startTimeMs));
    pts.add(Math.round(l.endTimeMs));
  }
  for (const a of project.annotations ?? []) {
    pts.add(Math.round(a.startTimeMs));
    pts.add(Math.round(a.endTimeMs));
  }
  return Array.from(pts)
    .filter((t) => Number.isFinite(t) && t >= 0 && t <= Math.round(cursor))
    .sort((a, b) => a - b);
}

function mergeCutRanges(ranges: { startTimeMs: number; endTimeMs: number }[]) {
  const sorted = [...ranges]
    .filter((r) => r.endTimeMs > r.startTimeMs)
    .sort((a, b) => a.startTimeMs - b.startTimeMs);
  const merged: { startTimeMs: number; endTimeMs: number }[] = [];
  for (const r of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && r.startTimeMs <= prev.endTimeMs) {
      prev.endTimeMs = Math.max(prev.endTimeMs, r.endTimeMs);
    } else {
      merged.push({ startTimeMs: r.startTimeMs, endTimeMs: r.endTimeMs });
    }
  }
  return merged;
}

export function shiftTimelinePointForCuts(
  tMs: number,
  ranges: { startTimeMs: number; endTimeMs: number }[],
  newTotalMs: number
): number {
  let removedBefore = 0;
  for (const r of mergeCutRanges(ranges)) {
    if (tMs <= r.startTimeMs) break;
    if (tMs >= r.endTimeMs) {
      removedBefore += r.endTimeMs - r.startTimeMs;
    } else {
      removedBefore += tMs - r.startTimeMs;
      break;
    }
  }
  return Math.max(0, Math.min(Math.round(tMs - removedBefore), newTotalMs));
}

export function shiftChaptersForCuts(
  chapters: ChapterMarker[] | undefined,
  ranges: { startTimeMs: number; endTimeMs: number }[],
  newTotalMs: number
): ChapterMarker[] | undefined {
  if (!chapters) return undefined;
  return chapters
    .map((ch) => ({
      ...ch,
      timeMs: shiftTimelinePointForCuts(ch.timeMs, ranges, newTotalMs),
    }))
    .sort((a, b) => a.timeMs - b.timeMs);
}

export function shiftSegmentsForCuts<T extends { startTimeMs: number; endTimeMs: number }>(
  segments: T[] | undefined,
  ranges: { startTimeMs: number; endTimeMs: number }[],
  newTotalMs: number,
  minDurationMs = 200
): T[] | undefined {
  if (!segments) return undefined;
  const out: T[] = [];
  for (const seg of segments) {
    const startTimeMs = shiftTimelinePointForCuts(seg.startTimeMs, ranges, newTotalMs);
    const endTimeMs = shiftTimelinePointForCuts(seg.endTimeMs, ranges, newTotalMs);
    if (endTimeMs - startTimeMs >= minDurationMs) {
      out.push({ ...seg, startTimeMs, endTimeMs });
    }
  }
  return out;
}

export function shiftVoiceoversForCuts(
  voiceovers: VoiceoverClip[] | undefined,
  ranges: { startTimeMs: number; endTimeMs: number }[],
  newTotalMs: number
): VoiceoverClip[] | undefined {
  if (!voiceovers) return undefined;
  return voiceovers
    .map((v) => ({
      ...v,
      startTimeMs: Math.max(0, Math.min(newTotalMs - 100, shiftTimelinePointForCuts(v.startTimeMs, ranges, newTotalMs))),
    }))
    .filter((v) => v.startTimeMs < newTotalMs)
    .sort((a, b) => a.startTimeMs - b.startTimeMs);
}
