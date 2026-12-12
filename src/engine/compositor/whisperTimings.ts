import type { TranscriptWord } from '../../types/project';

export interface WhisperOutput {
  text?: string;
  chunks?: { text: string; timestamp: [number | null, number | null] }[];
}

const fillerWords = new Set(['um', 'umm', 'uh', 'uhh', 'er', 'erm', 'ah', 'ahh', 'hmm', 'hm']);

export function isWordTimingUnsupported(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /cross attentions|cross.attention.*(?:unavailable|not found)|alignment_heads/i.test(message);
}

/** Convert model-supplied boundaries without assigning times to untimed text. */
export function readWhisperTimings(
  output: WhisperOutput,
  durationMs: number,
  timing: 'word' | 'phrase'
): TranscriptWord[] | null {
  const chunks = output.chunks?.filter((chunk) => chunk.text.trim()) ?? [];
  if (chunks.length === 0) return output.text?.trim() ? null : [];

  const cues: TranscriptWord[] = [];
  for (const chunk of chunks) {
    const [startSec, endSec] = chunk.timestamp ?? [];
    if (startSec == null || endSec == null || !Number.isFinite(startSec) || !Number.isFinite(endSec)) {
      return null;
    }
    const startMs = Math.max(0, Math.round(startSec * 1000));
    const endMs = Math.min(durationMs, Math.round(endSec * 1000));
    if (endMs <= startMs) return null;
    const word = chunk.text.trim();
    const normalized = word.toLowerCase().replace(/[^a-z0-9]/g, '');
    const previous = cues.at(-1);
    if (previous && normalized && startMs < previous.endMs - 180 &&
      cues.slice(-14).some((cue) => cue.word.toLowerCase().replace(/[^a-z0-9]/g, '') === normalized &&
        Math.abs(startMs - cue.startMs) <= 650)) continue;

    cues.push({
      id: `whisper-${cues.length}`,
      word,
      startMs,
      endMs,
      isFiller: timing === 'word' && fillerWords.has(normalized),
      ...(timing === 'phrase' ? { timing } : {}),
    });
  }
  return cues.sort((a, b) => a.startMs - b.startMs);
}
