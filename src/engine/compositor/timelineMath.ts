import type { AspectRatio, Clip, ExportResolution } from '../../types/project';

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
  resolution: ExportResolution = '1080p'
): { width: number; height: number } {
  const baseHeight = resolution === '4k' ? 2160 : resolution === '1080p' ? 1080 : 720;

  // Force even integer dimensions for H.264 WebCodecs encoders
  const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);

  switch (aspectRatio) {
    case '16:9':
      return { width: even((baseHeight * 16) / 9), height: even(baseHeight) };
    case '9:16':
      return { width: even(baseHeight), height: even((baseHeight * 16) / 9) };
    case '1:1':
      return { width: even(baseHeight), height: even(baseHeight) };
    case '4:3':
      return { width: even((baseHeight * 4) / 3), height: even(baseHeight) };
    case 'auto': {
      const ratio = sourceWidth > 0 && sourceHeight > 0 ? sourceWidth / sourceHeight : 16 / 9;
      if (ratio >= 1) {
        return { width: even(baseHeight * ratio), height: even(baseHeight) };
      }
      return { width: even(baseHeight), height: even(baseHeight / ratio) };
    }
  }
}
