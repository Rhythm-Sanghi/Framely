import type { Clip, Project, TranscriptWord } from '../../types/project';
import { getClipDurationMs } from '../compositor/timelineMath';
import { sanitizeExportFilename } from './filenameUtils';

export type SubtitleOutputFormat = 'srt' | 'vtt' | 'txt';

export interface TimelineSubtitleCue {
  startMs: number;
  endMs: number;
  text: string;
}

export interface SubtitleRangeOption {
  startMs: number;
  endMs: number;
}

export interface SubtitleExportOptions {
  maxWordsPerLine?: number;
  range?: SubtitleRangeOption;
  includeTimestampsInTxt?: boolean;
}

export function formatSrtTimestamp(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const h = Math.floor(safe / 3_600_000);
  const m = Math.floor((safe % 3_600_000) / 60_000);
  const s = Math.floor((safe % 60_000) / 1000);
  const rem = safe % 1000;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s
    .toString()
    .padStart(2, '0')},${rem.toString().padStart(3, '0')}`;
}

export function formatVttTimestamp(ms: number): string {
  return formatSrtTimestamp(ms).replace(',', '.');
}

function groupActiveWords(
  words: TranscriptWord[],
  maxWordsPerLine: number
): TranscriptWord[][] {
  const active = words.filter((w) => !w.deleted && w.word.trim().length > 0);
  if (active.length === 0) return [];

  const groups: TranscriptWord[][] = [];
  let current: TranscriptWord[] = [];
  const cap = Math.max(1, maxWordsPerLine);

  for (const word of active) {
    if (word.timing === 'phrase') {
      if (current.length > 0) {
        groups.push(current);
        current = [];
      }
      groups.push([word]);
      continue;
    }
    const prev = current[current.length - 1];
    const gap = prev ? word.startMs - prev.endMs : 0;
    if (current.length >= cap || (current.length > 0 && gap > 900)) {
      groups.push(current);
      current = [];
    }
    current.push(word);
  }

  if (current.length > 0) groups.push(current);
  return groups;
}

function normalizeCueText(words: TranscriptWord[]): string {
  return words
    .map((w) =>
      w.word
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .join('\n')
    )
    .filter(Boolean)
    .join(' ')
    .trim();
}

/**
 * Projects transcript words onto the edited timeline (skipping deleted cuts, handling speed ramps
 * and duplicated clips), clamps & rebases to an optional selected timeline range, and guarantees
 * strictly non-negative, positive-duration cues in sorted chronological order.
 */
export function buildTimelineSubtitleCues(
  words: TranscriptWord[],
  clips: Clip[],
  options: SubtitleExportOptions = {}
): TimelineSubtitleCue[] {
  const activeWords = words.filter((w) => !w.deleted && w.word.trim().length > 0);
  if (activeWords.length === 0) return [];

  const maxWords = Math.max(1, options.maxWordsPerLine ?? 6);
  const timelineInstances: { word: TranscriptWord; tStartMs: number; tEndMs: number }[] = [];

  if (clips.length === 0) {
    for (const w of activeWords) {
      const s = Math.max(0, w.startMs);
      const e = Math.max(s + 120, w.endMs);
      timelineInstances.push({ word: w, tStartMs: s, tEndMs: e });
    }
  } else {
    let cursor = 0;
    for (const clip of clips) {
      const clipDur = getClipDurationMs(clip);
      if (!clip.isFreeze && clipDur > 0) {
        for (const w of activeWords) {
          const overlapStart = Math.max(clip.sourceStartMs, w.startMs);
          const overlapEnd = Math.min(clip.sourceEndMs, Math.max(w.startMs + 80, w.endMs));
          if (overlapEnd <= overlapStart) continue;
          const tStartMs = cursor + (overlapStart - clip.sourceStartMs) / clip.speed;
          const tEndMs = cursor + (overlapEnd - clip.sourceStartMs) / clip.speed;
          timelineInstances.push({
            word: w,
            tStartMs: Math.max(0, Math.round(tStartMs)),
            tEndMs: Math.max(Math.round(tStartMs) + 100, Math.round(tEndMs)),
          });
        }
      }
      cursor += clipDur;
    }
  }

  if (timelineInstances.length === 0) return [];

  const rangeStart = options.range ? Math.max(0, options.range.startMs) : 0;
  const rangeEnd = options.range ? Math.max(rangeStart + 100, options.range.endMs) : Infinity;

  const clipped = timelineInstances
    .map((inst) => {
      if (!Number.isFinite(rangeEnd)) return inst;
      if (inst.tEndMs <= rangeStart || inst.tStartMs >= rangeEnd) return null;
      const start = Math.max(0, Math.round(Math.max(inst.tStartMs, rangeStart) - rangeStart));
      const end = Math.max(start + 100, Math.round(Math.min(inst.tEndMs, rangeEnd) - rangeStart));
      return {
        word: inst.word,
        tStartMs: start,
        tEndMs: end,
      };
    })
    .filter((v): v is { word: TranscriptWord; tStartMs: number; tEndMs: number } => v !== null)
    .sort((a, b) => a.tStartMs - b.tStartMs);

  if (clipped.length === 0) return [];

  // Regroup along rebased timeline while respecting phrase entries and timeline pauses
  const cues: TimelineSubtitleCue[] = [];
  let bucket: { word: TranscriptWord; tStartMs: number; tEndMs: number }[] = [];

  const flushBucket = () => {
    if (bucket.length === 0) return;
    const text = normalizeCueText(bucket.map((b) => b.word));
    if (text.length > 0) {
      const startMs = Math.max(0, bucket[0].tStartMs);
      const endMs = Math.max(startMs + 250, bucket[bucket.length - 1].tEndMs);
      cues.push({ startMs, endMs, text });
    }
    bucket = [];
  };

  for (const item of clipped) {
    if (item.word.timing === 'phrase') {
      flushBucket();
      bucket.push(item);
      flushBucket();
      continue;
    }
    const prev = bucket[bucket.length - 1];
    const gap = prev ? item.tStartMs - prev.tEndMs : 0;
    if (bucket.length >= maxWords || (bucket.length > 0 && gap > 900)) {
      flushBucket();
    }
    bucket.push(item);
  }
  flushBucket();

  // Guarantee non-negative monotonic order without zero-duration or inverted timestamps
  for (let i = 0; i < cues.length; i++) {
    cues[i].startMs = Math.max(0, cues[i].startMs);
    if (i > 0 && cues[i].startMs < cues[i - 1].endMs) {
      cues[i].startMs = cues[i - 1].endMs;
    }
    cues[i].endMs = Math.max(cues[i].startMs + 200, cues[i].endMs);
  }

  return cues;
}

export function serializeSubtitlesToSrt(
  words: TranscriptWord[],
  clips: Clip[],
  options: SubtitleExportOptions = {}
): string {
  const cues = buildTimelineSubtitleCues(words, clips, options);
  const lines: string[] = [];
  cues.forEach((cue, idx) => {
    lines.push(`${idx + 1}`);
    lines.push(`${formatSrtTimestamp(cue.startMs)} --> ${formatSrtTimestamp(cue.endMs)}`);
    lines.push(cue.text);
    lines.push('');
  });
  return lines.join('\n');
}

export function serializeSubtitlesToVtt(
  words: TranscriptWord[],
  clips: Clip[],
  options: SubtitleExportOptions = {}
): string {
  const cues = buildTimelineSubtitleCues(words, clips, options);
  const lines: string[] = ['WEBVTT', ''];
  for (const cue of cues) {
    lines.push(`${formatVttTimestamp(cue.startMs)} --> ${formatVttTimestamp(cue.endMs)}`);
    lines.push(cue.text);
    lines.push('');
  }
  return lines.join('\n');
}

export function serializeTranscriptToPlainText(
  words: TranscriptWord[],
  clips: Clip[],
  options: SubtitleExportOptions = {}
): string {
  const cues = buildTimelineSubtitleCues(words, clips, {
    ...options,
    maxWordsPerLine: options.maxWordsPerLine ?? 12,
  });
  if (options.includeTimestampsInTxt) {
    return cues
      .map((cue) => `[${formatSrtTimestamp(cue.startMs).slice(0, 8)}] ${cue.text.replace(/\n+/g, ' ')}`)
      .join('\n');
  }
  return cues.map((cue) => cue.text.replace(/\n+/g, ' ')).join('\n');
}

export function exportSubtitleBlob(
  project: Pick<Project, 'title' | 'transcript' | 'clips' | 'captionConfig'>,
  format: SubtitleOutputFormat,
  options: SubtitleExportOptions = {}
): { blob: Blob; filename: string; cueCount: number; durationMs: number; elapsedMs: number } {
  const startWall = performance.now();
  const words = project.transcript ?? [];
  const cues = buildTimelineSubtitleCues(words, project.clips, {
    maxWordsPerLine: options.maxWordsPerLine ?? project.captionConfig?.maxWordsPerLine ?? 6,
    range: options.range,
  });

  if (cues.length === 0) {
    throw new Error(
      'No active subtitle cues found for this timeline or range. Generate captions or import an .srt/.vtt file first.'
    );
  }

  let content = '';
  let mime = 'text/plain;charset=utf-8';
  if (format === 'srt') {
    content = serializeSubtitlesToSrt(words, project.clips, {
      ...options,
      maxWordsPerLine: options.maxWordsPerLine ?? project.captionConfig?.maxWordsPerLine ?? 6,
    });
    mime = 'application/x-subrip;charset=utf-8';
  } else if (format === 'vtt') {
    content = serializeSubtitlesToVtt(words, project.clips, {
      ...options,
      maxWordsPerLine: options.maxWordsPerLine ?? project.captionConfig?.maxWordsPerLine ?? 6,
    });
    mime = 'text/vtt;charset=utf-8';
  } else {
    content = serializeTranscriptToPlainText(words, project.clips, options);
  }

  const blob = new Blob([content], { type: mime });
  const durationMs = cues[cues.length - 1].endMs;

  return {
    blob,
    filename: sanitizeExportFilename(project.title, format),
    cueCount: cues.length,
    durationMs,
    elapsedMs: performance.now() - startWall,
  };
}

export { groupActiveWords };
