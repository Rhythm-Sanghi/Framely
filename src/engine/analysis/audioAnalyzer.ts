import type { Clip, SilenceRegion } from '../../types/project';
import { mapTimelineToSource } from '../compositor/timelineMath';
import { getEditedDurationMs } from '../../store/useProjectStore';
import { webmAudioLeadInSeconds } from '../audio/webmTiming';

export async function decodeAudioFromBlob(blob: Blob): Promise<AudioBuffer | null> {
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const leadIn = webmAudioLeadInSeconds(new Uint8Array(arrayBuffer));
    const audioCtx = new AudioContext();
    try {
      const decoded = await audioCtx.decodeAudioData(arrayBuffer);
      // Restore the source clock once, before any analysis, resampling, trims
      // or speed changes. Silent samples already in the stream stay intact.
      const offset = Math.round(leadIn * decoded.sampleRate);
      if (!offset || !decoded.length) return decoded;
      // Untrusted timestamps must not turn a small file into a huge allocation.
      if (offset * decoded.numberOfChannels * Float32Array.BYTES_PER_ELEMENT > 128 * 1024 * 1024) {
        return null;
      }
      const aligned = audioCtx.createBuffer(
        decoded.numberOfChannels, offset + decoded.length, decoded.sampleRate
      );
      for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
        aligned.getChannelData(channel).set(decoded.getChannelData(channel), offset);
      }
      return aligned;
    } catch {
      return null;
    } finally {
      await audioCtx.close();
    }
  } catch {
    return null;
  }
}

export interface MonoAudioSummary {
  samples: Float32Array;
  sampleRate: number;
}

/**
 * Downsamples any decoded AudioBuffer into a compact mono 16kHz Float32Array (~6x smaller RAM)
 * so waveform extraction & silence detection stay memory-safe on long recordings.
 */
export function downsampleToMono16k(audioBuffer: AudioBuffer): MonoAudioSummary {
  const targetRate = 16000;
  const chCount = Math.max(1, audioBuffer.numberOfChannels);
  const srcRate = audioBuffer.sampleRate;
  const ratio = Math.max(1, srcRate / targetRate);
  const outLen = Math.max(1, Math.floor(audioBuffer.length / ratio));
  const out = new Float32Array(outLen);

  const ch0 = audioBuffer.getChannelData(0);
  const ch1 = chCount > 1 ? audioBuffer.getChannelData(1) : null;

  for (let i = 0; i < outLen; i++) {
    const idx = Math.min(ch0.length - 1, Math.floor(i * ratio));
    out[i] = ch1 ? 0.5 * (ch0[idx] + ch1[idx]) : ch0[idx];
  }

  return { samples: out, sampleRate: srcRate / ratio };
}

function resolveMonoSource(audio: AudioBuffer | MonoAudioSummary | null): MonoAudioSummary | null {
  if (!audio) return null;
  if ('samples' in audio) {
    return audio.samples.length > 0 ? audio : null;
  }
  if (audio.numberOfChannels === 0 || audio.length === 0) return null;
  return { samples: audio.getChannelData(0), sampleRate: audio.sampleRate };
}

/**
 * Extracts normalized 0..1 waveform peaks across the edited timeline.
 */
export function extractTimelineWaveform(
  audioSource: AudioBuffer | MonoAudioSummary | null,
  clips: Clip[],
  bucketCount = 420
): number[] {
  const mono = resolveMonoSource(audioSource);
  if (!mono || clips.length === 0) {
    return new Array(bucketCount).fill(0);
  }

  const totalMs = getEditedDurationMs(clips);
  if (totalMs <= 0) return new Array(bucketCount).fill(0);

  const channelData = mono.samples;
  const sampleRate = mono.sampleRate;
  const peaks: number[] = new Array(bucketCount).fill(0);

  for (let b = 0; b < bucketCount; b++) {
    const tStartMs = (b / bucketCount) * totalMs;
    const tEndMs = ((b + 1) / bucketCount) * totalMs;
    const mappingStart = mapTimelineToSource(clips, tStartMs);
    const mappingEnd = mapTimelineToSource(clips, tEndMs);
    if (!mappingStart || !mappingEnd) continue;

    const s0 = Math.max(0, Math.floor((mappingStart.sourceTimeMs / 1000) * sampleRate));
    const s1 = Math.min(
      channelData.length - 1,
      Math.max(s0 + 1, Math.floor((mappingEnd.sourceTimeMs / 1000) * sampleRate))
    );

    // Subsample large spans for fast UI updates
    const step = Math.max(1, Math.floor((s1 - s0) / 48));
    let maxVal = 0;
    for (let i = s0; i <= s1; i += step) {
      const abs = Math.abs(channelData[i]);
      if (abs > maxVal) maxVal = abs;
    }
    peaks[b] = maxVal;
  }

  return peaks;
}

/**
 * Scans the edited timeline in 25ms RMS windows and returns breath-padded
 * contiguous silence regions below thresholdDb lasting at least minSilenceMs.
 * Merges tiny speech islands (<250ms) so pacing remains natural.
 */
export function detectSilences(
  audioSource: AudioBuffer | MonoAudioSummary,
  clips: Clip[],
  thresholdDb: number,
  minSilenceMs = 650,
  breathPaddingMs = 100
): SilenceRegion[] {
  const mono = resolveMonoSource(audioSource);
  if (!mono) return [];
  const effectiveMinMs = Math.max(450, minSilenceMs);
  const totalMs = getEditedDurationMs(clips);
  if (totalMs <= effectiveMinMs) return [];

  const channelData = mono.samples;
  const sampleRate = mono.sampleRate;
  const windowMs = 25;
  const rawSilences: { startMs: number; endMs: number; peakDb: number }[] = [];

  let silenceStartMs: number | null = null;
  let silencePeakDb = -100;

  for (let tMs = 0; tMs < totalMs; tMs += windowMs) {
    const mapping = mapTimelineToSource(clips, tMs);
    if (!mapping) continue;

    const startSample = Math.max(
      0,
      Math.floor((mapping.sourceTimeMs / 1000) * sampleRate)
    );
    const endSample = Math.min(
      channelData.length,
      startSample + Math.floor((windowMs / 1000) * sampleRate)
    );

    let sumSq = 0;
    const count = Math.max(1, endSample - startSample);
    for (let i = startSample; i < endSample; i++) {
      const v = channelData[i];
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / count);
    const db = rms > 1e-6 ? 20 * Math.log10(rms) : -100;

    if (db < thresholdDb) {
      if (silenceStartMs === null) {
        silenceStartMs = tMs;
        silencePeakDb = db;
      } else {
        silencePeakDb = Math.max(silencePeakDb, db);
      }
    } else if (silenceStartMs !== null) {
      if (tMs - silenceStartMs >= effectiveMinMs) {
        rawSilences.push({
          startMs: silenceStartMs,
          endMs: tMs,
          peakDb: silencePeakDb,
        });
      }
      silenceStartMs = null;
    }
  }

  if (silenceStartMs !== null && totalMs - silenceStartMs >= effectiveMinMs) {
    rawSilences.push({
      startMs: silenceStartMs,
      endMs: totalMs,
      peakDb: silencePeakDb,
    });
  }

  // Merge adjacent silence blocks when separated by tiny (<250ms) transient/breath bursts
  const merged: { startMs: number; endMs: number; peakDb: number }[] = [];
  for (const reg of rawSilences) {
    const prev = merged[merged.length - 1];
    if (prev && reg.startMs - prev.endMs < 250) {
      prev.endMs = reg.endMs;
      prev.peakDb = Math.max(prev.peakDb, reg.peakDb);
    } else {
      merged.push({ ...reg });
    }
  }

  // Apply 100ms lead/trail breath padding so consonants & breath tails are preserved
  return merged
    .map((m) => ({
      id: `sil_${Math.random().toString(36).slice(2, 9)}`,
      startTimeMs: m.startMs + breathPaddingMs,
      endTimeMs: m.endMs >= totalMs - 20 ? totalMs : Math.max(m.startMs + breathPaddingMs, m.endMs - breathPaddingMs),
      peakDb: m.peakDb,
    }))
    .filter((s) => s.endTimeMs - s.startTimeMs >= 300);
}
