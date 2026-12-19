import type { Clip, TranscriptWord } from '../../types/project';
import { serializeTranscriptToPlainText } from '../export/subtitlesExporter';

export interface AudioSegmentSlice {
  index: number;
  offsetMs: number;
  samples: Float32Array;
}

export interface FillerCandidate {
  wordId: string;
  word: string;
  startMs: number;
  endMs: number;
  kind: 'hesitation' | 'contextual';
  reason: string;
}

const HESITATION_FILLERS = new Set([
  'um',
  'umm',
  'uh',
  'uhh',
  'er',
  'erm',
  'ah',
  'ahh',
  'hmm',
  'hm',
  'mhm',
]);

const CONTEXTUAL_SOLO_WORDS = new Set(['like', 'basically', 'actually', 'literally']);

function normalizeToken(word: string): string {
  return word.toLowerCase().replace(/[^a-z0-9\p{L}\p{N}]/gu, '');
}

/**
 * Slices a mono 16 kHz audio stream into bounded overlapping segments so long
 * recordings transcribe chunk-by-chunk with intermediate progress, safe
 * cancellation between windows, and deterministic timestamp alignment.
 */
export function splitAudioIntoChunks(
  audio16k: Float32Array,
  sampleRate = 16000,
  chunkDurationSec = 30,
  overlapSec = 4
): AudioSegmentSlice[] {
  if (audio16k.length === 0) return [];
  const safeRate = Math.max(8000, sampleRate);
  const chunkSamples = Math.max(safeRate * 5, Math.round(chunkDurationSec * safeRate));
  const overlapSamples = Math.min(Math.floor(chunkSamples / 3), Math.round(overlapSec * safeRate));

  if (audio16k.length <= chunkSamples) {
    return [{ index: 0, offsetMs: 0, samples: audio16k }];
  }

  const stride = Math.max(1, chunkSamples - overlapSamples);
  const slices: AudioSegmentSlice[] = [];
  let start = 0;
  let index = 0;

  while (start < audio16k.length) {
    const end = Math.min(audio16k.length, start + chunkSamples);
    slices.push({
      index: index++,
      offsetMs: Math.round((start / safeRate) * 1000),
      samples: audio16k.slice(start, end),
    });
    if (end >= audio16k.length) break;
    start += stride;
  }

  return slices;
}

/**
 * Rebases words emitted for a chunk at `chunkOffsetMs` and deduplicates boundary
 * repetitions inside the overlap region against existing words.
 */
export function mergeTranscriptChunks(
  existing: TranscriptWord[],
  chunkWords: TranscriptWord[],
  chunkOffsetMs: number,
  overlapMs = 4000
): TranscriptWord[] {
  if (chunkWords.length === 0) return existing;
  const merged = existing.map((w) => ({ ...w }));
  const overlapBoundaryMs = chunkOffsetMs + overlapMs + 500;
  const tailWindow = merged.filter((w) => w.endMs >= Math.max(0, chunkOffsetMs - 300));

  for (const raw of chunkWords) {
    const shiftedStart = Math.max(0, Math.round(raw.startMs + chunkOffsetMs));
    const shiftedEnd = Math.max(shiftedStart + 20, Math.round(raw.endMs + chunkOffsetMs));
    const norm = normalizeToken(raw.word);

    const isOverlapDuplicate =
      shiftedStart <= overlapBoundaryMs &&
      tailWindow.some((prev) => {
        const prevNorm = normalizeToken(prev.word);
        if (!prevNorm || !norm) return false;
        if (prevNorm === norm && Math.abs(shiftedStart - prev.startMs) <= 950) {
          return true;
        }
        // Duplicate phrase overlapping same time span
        const overlapSpan = Math.min(prev.endMs, shiftedEnd) - Math.max(prev.startMs, shiftedStart);
        return overlapSpan > 250 && (prevNorm.includes(norm) || norm.includes(prevNorm));
      });

    if (isOverlapDuplicate) continue;

    const entry: TranscriptWord = {
      ...raw,
      id: `whisper-${merged.length}`,
      startMs: shiftedStart,
      endMs: shiftedEnd,
      isFiller: raw.isFiller || (raw.timing !== 'phrase' && HESITATION_FILLERS.has(norm)),
    };
    merged.push(entry);
    tailWindow.push(entry);
  }

  return merged.sort((a, b) => a.startMs - b.startMs);
}

/**
 * Identifies explicit hesitation sounds plus conservative contextual filler phrases
 * ("you know" or pause-flanked "like" / "basically" / "actually") for user review.
 * Never deletes transcript words automatically.
 */
export function detectContextualFillers(transcript: TranscriptWord[]): FillerCandidate[] {
  const active = transcript.filter((w) => !w.deleted && w.word.trim().length > 0);
  const results: FillerCandidate[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < active.length; i++) {
    const cur = active[i];
    if (cur.timing === 'phrase') continue;
    const norm = normalizeToken(cur.word);
    if (!norm) continue;

    if (cur.isFiller || HESITATION_FILLERS.has(norm)) {
      seenIds.add(cur.id);
      results.push({
        wordId: cur.id,
        word: cur.word,
        startMs: cur.startMs,
        endMs: cur.endMs,
        kind: 'hesitation',
        reason: 'Vocal hesitation sound',
      });
      continue;
    }

    const prev = i > 0 ? active[i - 1] : null;
    const next = i + 1 < active.length ? active[i + 1] : null;
    const prevGap = prev ? cur.startMs - prev.endMs : 500;
    const nextGap = next ? next.startMs - cur.endMs : 500;

    // Conservatively flag "you know" when flanked by a pause or ending in comma
    if (
      norm === 'you' &&
      next &&
      normalizeToken(next.word) === 'know' &&
      (prevGap >= 250 || /[,…]$/.test(next.word.trim()))
    ) {
      if (!seenIds.has(cur.id)) {
        seenIds.add(cur.id);
        results.push({
          wordId: cur.id,
          word: `${cur.word} ${next.word}`,
          startMs: cur.startMs,
          endMs: next.endMs,
          kind: 'contextual',
          reason: 'Pause-flanked "you know" (review carefully)',
        });
      }
      if (!seenIds.has(next.id)) {
        seenIds.add(next.id);
      }
      continue;
    }

    // Conservatively flag isolated discourse markers only when flanked by pauses (>= 300ms)
    if (CONTEXTUAL_SOLO_WORDS.has(norm) && prevGap >= 300 && nextGap >= 240) {
      seenIds.add(cur.id);
      results.push({
        wordId: cur.id,
        word: cur.word,
        startMs: cur.startMs,
        endMs: cur.endMs,
        kind: 'contextual',
        reason: `Pause-isolated "${norm}" (review carefully)`,
      });
    }
  }

  return results;
}

/**
 * Splits a multi-word phrase or word cue evenly at its whitespace midpoint so editors
 * can tighten long caption blocks without discarding timing bounds.
 */
export function splitTranscriptEntry(
  transcript: TranscriptWord[],
  wordId: string
): TranscriptWord[] {
  const idx = transcript.findIndex((w) => w.id === wordId && !w.deleted);
  if (idx === -1) return transcript;
  const target = transcript[idx];
  const tokens = target.word.trim().split(/\s+/).filter(Boolean);
  if (tokens.length < 2) return transcript;

  const mid = Math.ceil(tokens.length / 2);
  const leftText = tokens.slice(0, mid).join(' ');
  const rightText = tokens.slice(mid).join(' ');
  const span = Math.max(40, target.endMs - target.startMs);
  const splitMs = Math.round(target.startMs + (span * leftText.length) / Math.max(1, target.word.length));

  const left: TranscriptWord = {
    ...target,
    id: `${target.id}_a`,
    word: leftText,
    endMs: Math.max(target.startMs + 20, Math.min(target.endMs - 20, splitMs)),
  };
  const right: TranscriptWord = {
    ...target,
    id: `${target.id}_b`,
    word: rightText,
    startMs: left.endMs,
  };

  return [...transcript.slice(0, idx), left, right, ...transcript.slice(idx + 1)];
}

/**
 * Merges a transcript entry with the next active entry in chronological order.
 */
export function mergeTranscriptEntryWithNext(
  transcript: TranscriptWord[],
  wordId: string
): TranscriptWord[] {
  const activeIndices: number[] = [];
  transcript.forEach((w, idx) => {
    if (!w.deleted) activeIndices.push(idx);
  });
  const activePos = activeIndices.findIndex((origIdx) => transcript[origIdx].id === wordId);
  if (activePos === -1 || activePos >= activeIndices.length - 1) return transcript;

  const firstIdx = activeIndices[activePos];
  const secondIdx = activeIndices[activePos + 1];
  const first = transcript[firstIdx];
  const second = transcript[secondIdx];

  const merged: TranscriptWord = {
    id: first.id,
    word: `${first.word.trim()} ${second.word.trim()}`.trim(),
    startMs: Math.min(first.startMs, second.startMs),
    endMs: Math.max(first.endMs, second.endMs),
    isFiller: first.isFiller && second.isFiller,
    ...(first.timing === 'phrase' || second.timing === 'phrase' ? { timing: 'phrase' as const } : {}),
  };

  return transcript
    .map((w, idx) => (idx === firstIdx ? merged : w))
    .filter((_, idx) => idx !== secondIdx);
}

export function exportTranscriptToPlainText(words: TranscriptWord[], clips: Clip[]): string {
  return serializeTranscriptToPlainText(words, clips, {
    maxWordsPerLine: 8,
    includeTimestampsInTxt: true,
  });
}
