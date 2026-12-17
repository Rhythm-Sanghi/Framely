import { loadMediaBlob } from '../../db/database';
import { getClipDurationMs } from '../compositor/timelineMath';
import { getEditedDurationMs } from '../../store/useProjectStore';
import type {
  AudioConfig,
  Clip,
  MusicTrackConfig,
  Project,
  SynthMusicPreset,
} from '../../types/project';
import { decodeAudioFromBlob } from '../analysis/audioAnalyzer';
import {
  resolveVoiceEnhanceIntensity,
  resolveVoiceEnhanceParams,
} from '../ai/voiceEnhancement';
import { synthesizeClickSamples } from './clickSoundSynthesizer';

/**
 * Computes deterministic playback/export gain multiplier combining fade-in/fade-out
 * ramps and optional per-clip volume.
 */
export function computeEnvelopeGain(
  timelineMs: number,
  totalDurationMs: number,
  audioConfig: Pick<AudioConfig, 'fadeInMs' | 'fadeOutMs'>,
  clipVolume = 1
): number {
  const halfDur = Math.max(0, totalDurationMs / 2);
  const fadeIn = Math.min(halfDur, Math.max(0, audioConfig.fadeInMs ?? 0));
  const fadeOut = Math.min(halfDur, Math.max(0, audioConfig.fadeOutMs ?? 0));
  let fadeEnv = 1;
  if (fadeIn > 0 && timelineMs < fadeIn) {
    fadeEnv *= Math.max(0, Math.min(1, timelineMs / fadeIn));
  }
  if (fadeOut > 0 && totalDurationMs > 0 && timelineMs > totalDurationMs - fadeOut) {
    fadeEnv *= Math.max(0, Math.min(1, (totalDurationMs - timelineMs) / fadeOut));
  }
  const clipGain = Math.max(0, Math.min(2, clipVolume));
  return fadeEnv * clipGain;
}

/**
 * Resolves track-level mute/solo semantics identically for live preview and offline export.
 */
export function resolveAudioTrackState(project: Project): {
  speechAudible: boolean;
  musicAndSfxAudible: boolean;
} {
  const track = project.trackSettings?.audio;
  const trackMuted = Boolean(track?.muted);
  const trackSolo = Boolean(track?.solo);
  return {
    speechAudible: !project.audioConfig.muted && !trackMuted,
    musicAndSfxAudible: !trackMuted && !trackSolo,
  };
}

/**
 * Computes sample-consistent audio envelope multiplier across clip boundaries for
 * crossfade, fade-black, and fade-from-black transitions.
 */
export function computeClipTransitionAudioGain(
  clips: Clip[],
  clipIndex: number,
  timeWithinClipMs: number,
  clipDurationMs: number
): number {
  const clip = clips[clipIndex];
  if (!clip || clipDurationMs <= 0) return 1;
  let gain = 1;

  const trans = clip.transition ?? 'cut';
  const rawTransDur = Math.max(120, Math.min(2000, clip.transitionDurationMs ?? 350));
  const transDur = Math.min(clipDurationMs * 0.55, rawTransDur);
  const headWindow = trans === 'fade-black' ? transDur * 0.5 : transDur;
  const allowIncoming = trans === 'fade-from-black' || (clipIndex > 0 && trans !== 'cut' && trans !== 'zoom-blur');
  if (allowIncoming && timeWithinClipMs < headWindow) {
    const p = Math.max(0, Math.min(1, timeWithinClipMs / Math.max(1, headWindow)));
    gain *= Math.sin((p * Math.PI) / 2);
  }

  const nextClip = clips[clipIndex + 1];
  if (nextClip && (nextClip.transition === 'fade-black' || nextClip.transition === 'crossfade')) {
    const rawNextDur = Math.max(120, Math.min(2000, nextClip.transitionDurationMs ?? 350));
    const nextDur = Math.min(clipDurationMs * 0.45, rawNextDur);
    const tailWindow = nextClip.transition === 'fade-black' ? nextDur * 0.5 : nextDur;
    const toEnd = clipDurationMs - timeWithinClipMs;
    if (toEnd < tailWindow) {
      const p = Math.max(0, Math.min(1, toEnd / Math.max(1, tailWindow)));
      gain *= Math.sin((p * Math.PI) / 2);
    }
  }

  return Math.max(0, Math.min(1, gain));
}

/**
 * Measures peak amplitude in linear and dBFS after applying user gain scaling.
 */
export function measureWaveformPeakDb(
  peaks: readonly number[],
  gainMultiplier = 1
): { peakLinear: number; peakDb: number; isClipping: boolean } {
  let maxAbs = 0;
  for (let i = 0; i < peaks.length; i++) {
    const scaled = Math.abs(peaks[i]) * Math.max(0, gainMultiplier);
    if (scaled > maxAbs) maxAbs = scaled;
  }
  if (maxAbs <= 1e-6) {
    return { peakLinear: 0, peakDb: -96, isClipping: false };
  }
  const peakDb = 20 * Math.log10(maxAbs);
  return {
    peakLinear: maxAbs,
    peakDb: Math.round(peakDb * 10) / 10,
    isClipping: maxAbs >= 0.99,
  };
}

/**
 * Attaches the deterministic Studio Voice Enhance Web Audio graph for live preview.
 */
export function buildVoiceProcessingGraph(
  ctx: BaseAudioContext,
  sourceNode: AudioNode,
  destination: AudioNode,
  config: AudioConfig
): {
  updateConfig: (next: AudioConfig) => void;
  setEnvelopeScale: (scale: number) => void;
  pulseCutFade: () => void;
  disconnect: () => void;
} {
  let activeConfig = config;
  let envelopeScale = 1;
  const initParams = resolveVoiceEnhanceParams(config);

  const highPass = ctx.createBiquadFilter();
  highPass.type = 'highpass';
  highPass.frequency.value = initParams.highPassHz;

  const humNotch = ctx.createBiquadFilter();
  humNotch.type = initParams.humNotchHz ? 'notch' : 'allpass';
  humNotch.frequency.value = initParams.humNotchHz || 60;
  humNotch.Q.value = initParams.humNotchHz ? initParams.humNotchQ : 0.7;

  const warmthEq = ctx.createBiquadFilter();
  warmthEq.type = 'lowshelf';
  warmthEq.frequency.value = 160;
  warmthEq.gain.value = initParams.warmthGainDb;

  const presenceEq = ctx.createBiquadFilter();
  presenceEq.type = 'peaking';
  presenceEq.frequency.value = 3500;
  presenceEq.Q.value = 1.1;
  presenceEq.gain.value = initParams.presenceGainDb;

  const deEsser = ctx.createBiquadFilter();
  deEsser.type = 'peaking';
  deEsser.frequency.value = 6800;
  deEsser.Q.value = 2.2;
  deEsser.gain.value = initParams.deEsserGainDb;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = initParams.compressorThresholdDb;
  compressor.knee.value = 18;
  compressor.ratio.value = initParams.compressorRatio;
  compressor.attack.value = 0.004;
  compressor.release.value = 0.18;

  const gainNode = ctx.createGain();
  const computeTargetGain = (c: AudioConfig) => {
    const params = resolveVoiceEnhanceParams(c);
    return c.muted ? 0 : Math.max(0, Math.min(2.2, c.volume * params.makeupGain)) * envelopeScale;
  };
  gainNode.gain.value = computeTargetGain(config);

  sourceNode
    .connect(highPass)
    .connect(humNotch)
    .connect(warmthEq)
    .connect(presenceEq)
    .connect(deEsser)
    .connect(compressor)
    .connect(gainNode)
    .connect(destination);

  return {
    updateConfig: (next: AudioConfig) => {
      activeConfig = next;
      const p = resolveVoiceEnhanceParams(next);
      highPass.frequency.value = p.highPassHz;
      humNotch.type = p.humNotchHz ? 'notch' : 'allpass';
      humNotch.frequency.value = p.humNotchHz || 60;
      humNotch.Q.value = p.humNotchHz ? p.humNotchQ : 0.7;
      warmthEq.gain.value = p.warmthGainDb;
      presenceEq.gain.value = p.presenceGainDb;
      deEsser.gain.value = p.deEsserGainDb;
      compressor.threshold.value = p.compressorThresholdDb;
      compressor.ratio.value = p.compressorRatio;
      gainNode.gain.value = computeTargetGain(next);
    },
    setEnvelopeScale: (scale: number) => {
      envelopeScale = Math.max(0, Math.min(2, scale));
      try {
        gainNode.gain.setTargetAtTime(computeTargetGain(activeConfig), ctx.currentTime, 0.012);
      } catch {
        gainNode.gain.value = computeTargetGain(activeConfig);
      }
    },
    pulseCutFade: () => {
      try {
        const now = ctx.currentTime;
        const target = computeTargetGain(activeConfig);
        gainNode.gain.cancelScheduledValues(now);
        gainNode.gain.setValueAtTime(0, now);
        gainNode.gain.linearRampToValueAtTime(target, now + 0.008);
      } catch {
        // Ignore if context is closed
      }
    },
    disconnect: () => {
      try {
        highPass.disconnect();
        humNotch.disconnect();
        warmthEq.disconnect();
        presenceEq.disconnect();
        deEsser.disconnect();
        compressor.disconnect();
        gainNode.disconnect();
      } catch {
        // Ignore
      }
    },
  };
}

/**
 * Generates a copyright-free deterministic synthesized ambient audio loop (48kHz stereo).
 */
export async function generateSynthMusicBed(
  preset: SynthMusicPreset,
  durationSec: number,
  sampleRate = 48000
): Promise<AudioBuffer | null> {
  if (preset === 'none') return null;

  const length = Math.max(sampleRate, Math.ceil(durationSec * sampleRate));
  const ctx = new OfflineAudioContext(2, length, sampleRate);

  const chordFreqs =
    preset === 'lofi-chill'
      ? [
          [220, 261.63, 329.63, 392], // Am7
          [174.61, 220, 261.63, 329.63], // Fmaj7
          [196, 246.94, 293.66, 349.23], // G6
          [164.81, 196, 246.94, 293.66], // Em7
        ]
      : preset === 'tech-pulse'
      ? [
          [130.81, 196, 261.63, 311.13],
          [116.54, 174.61, 233.08, 293.66],
          [146.83, 220, 261.63, 349.23],
          [130.81, 196, 246.94, 329.63],
        ]
      : [
          [146.83, 220, 293.66, 440],
          [164.81, 246.94, 329.63, 493.88],
        ];

  const master = ctx.createGain();
  master.gain.value = 0.25;
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = preset === 'tech-pulse' ? 1400 : 850;
  master.connect(lowpass).connect(ctx.destination);

  const barDuration = preset === 'ambient-pad' ? 4.0 : 2.5;
  for (let t = 0, idx = 0; t < durationSec; t += barDuration, idx++) {
    const chord = chordFreqs[idx % chordFreqs.length];
    chord.forEach((freq, voiceIdx) => {
      const osc = ctx.createOscillator();
      osc.type = preset === 'tech-pulse' && voiceIdx === 0 ? 'triangle' : 'sine';
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.18 / chord.length, t + 0.35);
      g.gain.linearRampToValueAtTime(0.001, Math.min(durationSec, t + barDuration));
      osc.connect(g).connect(master);
      osc.start(t);
      osc.stop(Math.min(durationSec, t + barDuration + 0.05));
    });
  }

  return ctx.startRendering();
}

/**
 * Normalizes any AudioBuffer to 48000Hz Stereo.
 */
async function to48kStereo(buf: AudioBuffer): Promise<AudioBuffer> {
  const rate = 48000;
  if (buf.sampleRate === rate && buf.numberOfChannels === 2) return buf;
  const len = Math.max(1, Math.ceil(buf.duration * rate));
  const off = new OfflineAudioContext(2, len, rate);
  const src = off.createBufferSource();
  src.buffer = buf;
  src.connect(off.destination);
  src.start(0);
  return off.startRendering();
}

/**
 * Applies symmetric cosine micro fade-in and fade-out ramps (default 8ms) in-place
 * to eliminate DC-offset clicks or pops at every non-destructive cut boundary.
 */
function applyMicroFadeInPlace(
  left: Float32Array,
  right: Float32Array,
  startIdx: number,
  length: number,
  fadeSamples = 384
): void {
  if (length <= 4) return;
  const rampLen = Math.min(fadeSamples, Math.floor(length / 2));
  if (rampLen <= 1) return;

  for (let i = 0; i < rampLen; i++) {
    const fadeIn = 0.5 * (1 - Math.cos((Math.PI * i) / rampLen));
    const headIdx = startIdx + i;
    if (headIdx >= 0 && headIdx < left.length) {
      left[headIdx] *= fadeIn;
      right[headIdx] *= fadeIn;
    }

    const fadeOut = 0.5 * (1 - Math.cos((Math.PI * i) / rampLen));
    const tailIdx = startIdx + length - 1 - i;
    if (tailIdx >= 0 && tailIdx < left.length) {
      left[tailIdx] *= fadeOut;
      right[tailIdx] *= fadeOut;
    }
  }
}

/**
 * Deterministic pure-TS WSOLA (Waveform Similarity Overlap-Add) pitch-preserving
 * time-stretcher writing directly into preallocated target subarrays (zero extra clip buffers).
 */
function stretchStereoClipWSOLAInto(
  outL: Float32Array,
  outR: Float32Array,
  srcL: Float32Array,
  srcR: Float32Array,
  srcStartSample: number,
  srcEndSample: number,
  outSamples: number,
  speed: number,
  sampleRate: number
): void {
  if (outSamples <= 0) return;

  // Unity speed fast path
  if (Math.abs(speed - 1) < 0.01) {
    const startInt = Math.max(0, Math.floor(srcStartSample));
    const copyLen = Math.min(outSamples, Math.max(0, srcL.length - startInt));
    outL.set(srcL.subarray(startInt, startInt + copyLen), 0);
    outR.set(srcR.subarray(startInt, startInt + copyLen), 0);
    return;
  }

  // 25ms COLA Hann window (1200 samples @ 48kHz, Hs = 600 = W/2)
  const winSize = Math.round(0.025 * sampleRate) & ~1;
  const halfWin = winSize >> 1;
  const searchRadius = Math.round(0.008 * sampleRate); // ±8ms similarity search
  const analysisHop = halfWin * speed;

  const maxSrcIdx = Math.min(srcL.length - 1, Math.max(0, Math.floor(srcEndSample)));
  const minSrcIdx = Math.max(0, Math.min(maxSrcIdx, Math.floor(srcStartSample)));
  const srcSpan = Math.max(0, maxSrcIdx - minSrcIdx + 1);

  // Guard micro-clips (< ~60ms or smaller than 2 Hann windows) against NaN/attenuation
  if (srcSpan < winSize * 2 || outSamples < winSize * 2) {
    if (srcL.length === 0 || srcSpan === 0) return;
    const maxOffset = Math.max(0, srcSpan - 1);
    const denomOut = Math.max(1, outSamples - 1);
    for (let i = 0; i < outSamples; i++) {
      const fIdx = minSrcIdx + (i / denomOut) * maxOffset;
      const i0 = Math.max(minSrcIdx, Math.min(maxSrcIdx, Math.floor(fIdx)));
      const i1 = Math.max(minSrcIdx, Math.min(maxSrcIdx, i0 + 1));
      const frac = fIdx - i0;
      const l = srcL[i0] * (1 - frac) + srcL[i1] * frac;
      const r = srcR[i0] * (1 - frac) + srcR[i1] * frac;
      outL[i] = Number.isFinite(l) ? l : 0;
      outR[i] = Number.isFinite(r) ? r : 0;
    }
    return;
  }

  const hann = new Float32Array(winSize);
  for (let n = 0; n < winSize; n++) {
    hann[n] = 0.5 * (1 - Math.cos((2 * Math.PI * n) / winSize));
  }

  const readMono = (idx: number) => (idx >= minSrcIdx && idx <= maxSrcIdx ? 0.5 * (srcL[idx] + srcR[idx]) : 0);

  let prevNaturalNext = minSrcIdx;

  for (let outPos = 0, frameIdx = 0; outPos < outSamples; outPos += halfWin, frameIdx++) {
    const nominalStart = Math.round(minSrcIdx + frameIdx * analysisHop);
    let bestStart = nominalStart;

    if (frameIdx > 0) {
      let bestCorr = -Infinity;
      let coarseBestOffset = 0;

      // Coarse correlation scan (stride 4)
      for (let off = -searchRadius; off <= searchRadius; off += 4) {
        let dot = 0;
        let energyRef = 1e-8;
        let energyCand = 1e-8;
        const candBase = nominalStart + off;
        for (let k = 0; k < halfWin; k += 4) {
          const refVal = readMono(prevNaturalNext + k);
          const candVal = readMono(candBase + k);
          dot += refVal * candVal;
          energyRef += refVal * refVal;
          energyCand += candVal * candVal;
        }
        const denom = Math.sqrt(energyRef * energyCand);
        const norm = denom > 1e-12 && Number.isFinite(denom) ? dot / denom : 0;
        if (norm > bestCorr) {
          bestCorr = norm;
          coarseBestOffset = off;
        }
      }

      // Fine sample-accurate refinement around coarse peak
      let fineBestOffset = coarseBestOffset;
      bestCorr = -Infinity;
      const fineMin = Math.max(-searchRadius, coarseBestOffset - 4);
      const fineMax = Math.min(searchRadius, coarseBestOffset + 4);
      for (let off = fineMin; off <= fineMax; off++) {
        let dot = 0;
        let energyRef = 1e-8;
        let energyCand = 1e-8;
        const candBase = nominalStart + off;
        for (let k = 0; k < halfWin; k += 2) {
          const refVal = readMono(prevNaturalNext + k);
          const candVal = readMono(candBase + k);
          dot += refVal * candVal;
          energyRef += refVal * refVal;
          energyCand += candVal * candVal;
        }
        const denom = Math.sqrt(energyRef * energyCand);
        const norm = denom > 1e-12 && Number.isFinite(denom) ? dot / denom : 0;
        if (norm > bestCorr) {
          bestCorr = norm;
          fineBestOffset = off;
        }
      }

      bestStart = nominalStart + fineBestOffset;
    }

    const grainWriteLen = Math.min(winSize, outSamples - outPos);
    for (let n = 0; n < grainWriteLen; n++) {
      const sIdx = bestStart + n;
      if (sIdx >= minSrcIdx && sIdx <= maxSrcIdx) {
        const w = hann[n];
        outL[outPos + n] += srcL[sIdx] * w;
        outR[outPos + n] += srcR[sIdx] * w;
      }
    }

    prevNaturalNext = bestStart + halfWin;
  }
}

/**
 * Returns true if the project includes any non-muted source audio, voiceover,
 * music bed, or click SFX that expects an audio track on export.
 */
export function projectExpectsAudio(project: Project): boolean {
  const { speechAudible, musicAndSfxAudible } = resolveAudioTrackState(project);
  const hasPrimaryAudio = Boolean(project.media.hasAudio) && speechAudible;
  const hasVoiceover = (project.voiceoverClips?.length ?? 0) > 0 && speechAudible;
  const hasMusic =
    musicAndSfxAudible &&
    Boolean(project.musicTrack?.enabled) &&
    (project.musicTrack?.sourceType === 'upload' ||
      (project.musicTrack?.synthPreset ?? 'none') !== 'none');
  const hasClickSfx =
    musicAndSfxAudible &&
    Boolean(project.cursorConfig?.clickSoundEnabled) &&
    (project.telemetry?.cursorEvents?.some((ev) => ev.type === 'click' || ev.type === 'mousedown') ??
      false);
  return hasPrimaryAudio || hasVoiceover || hasMusic || hasClickSfx;
}

export interface RenderDeterministicAudioOptions {
  range?: { startMs: number; endMs: number };
  sampleRate?: 44100 | 48000;
  channels?: 1 | 2;
}

export interface RenderedDeterministicAudio {
  left: Float32Array;
  right: Float32Array;
  totalSamples: number;
  sampleRate: 44100 | 48000;
  channels: 1 | 2;
}

function resampleLinearChannel(
  input: Float32Array,
  fromRate: number,
  toRate: number,
  outLen: number
): Float32Array<ArrayBuffer> {
  if (fromRate === toRate) return new Float32Array(input);
  const out = new Float32Array(new ArrayBuffer(outLen * 4));
  const ratio = fromRate / toRate;
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.min(input.length - 1, Math.floor(pos));
    const i1 = Math.min(input.length - 1, i0 + 1);
    const frac = pos - i0;
    out[i] = input[i0] + (input[i1] - input[i0]) * frac;
  }
  return out;
}

/**
 * Produces the final deterministic 48kHz (or resampled 44.1kHz) project audio mix:
 * - Main edited video clips (with 8ms zero-click fades & WSOLA pitch-safe speed ramps)
 * - Voiceover clips inserted at timeline timestamps (with 8ms micro-fades)
 * - Studio Voice Enhance (85Hz HPF, Noise Gate, EQ, Compressor, peak leveling)
 * - Background music (uploaded or synthesized) with smooth -14dB auto-ducking on speech
 * - Optional selected timeline range slicing + Mono/Stereo formatting without mutating project state
 */
export async function renderDeterministicExportAudio(
  project: Project,
  options?: RenderDeterministicAudioOptions
): Promise<RenderedDeterministicAudio | null> {
  const targetRate = 48000;
  const editedDurationMs = Math.max(250, getEditedDurationMs(project.clips));
  const totalSamples = Math.max(1, Math.floor((editedDurationMs / 1000) * targetRate));
  const fadeSamples = Math.round(0.008 * targetRate); // 8ms cosine fade-in/out

  const speechLeft = new Float32Array(totalSamples);
  const speechRight = new Float32Array(totalSamples);
  let hasAnyAudio = false;

  // 1. Mix primary & appended video clip audio
  const decodedCache = new Map<string, AudioBuffer | null>();
  const loadClipAudio = async (blobId: string): Promise<AudioBuffer | null> => {
    if (decodedCache.has(blobId)) return decodedCache.get(blobId) ?? null;
    const rec = await loadMediaBlob(blobId);
    if (!rec) {
      decodedCache.set(blobId, null);
      return null;
    }
    const raw = await decodeAudioFromBlob(rec.blob);
    const norm = raw && raw.length > 0 ? await to48kStereo(raw) : null;
    decodedCache.set(blobId, norm);
    return norm;
  };

  const { speechAudible, musicAndSfxAudible } = resolveAudioTrackState(project);

  if (speechAudible) {
    let outOffset = 0;
    for (let ci = 0; ci < project.clips.length; ci++) {
      const clip = project.clips[ci];
      const clipOutMs = getClipDurationMs(clip);
      const clipOutSamples = Math.max(
        0,
        Math.min(totalSamples - outOffset, Math.floor((clipOutMs / 1000) * targetRate))
      );

      if (clip.isFreeze || clipOutSamples <= 0) {
        outOffset += clipOutSamples;
        continue;
      }

      const blobId = clip.sourceBlobId ?? project.media.screenBlobId;
      if (blobId === project.media.screenBlobId && !project.media.hasAudio) {
        outOffset += clipOutSamples;
        continue;
      }
      const buf = await loadClipAudio(blobId);

      if (buf) {
        hasAnyAudio = true;
        const srcL = buf.getChannelData(0);
        const srcR = buf.numberOfChannels > 1 ? buf.getChannelData(1) : srcL;
        const startSample = (clip.sourceStartMs / 1000) * targetRate;
        const endSample = (clip.sourceEndMs / 1000) * targetRate;

        const targetL = speechLeft.subarray(outOffset, outOffset + clipOutSamples);
        const targetR = speechRight.subarray(outOffset, outOffset + clipOutSamples);
        stretchStereoClipWSOLAInto(
          targetL,
          targetR,
          srcL,
          srcR,
          startSample,
          endSample,
          clipOutSamples,
          clip.speed,
          targetRate
        );
        const prevClip = ci > 0 ? project.clips[ci - 1] : null;
        const nextClip = ci < project.clips.length - 1 ? project.clips[ci + 1] : null;
        const speedTransition =
          (prevClip && prevClip.speed !== clip.speed) ||
          (nextClip && nextClip.speed !== clip.speed);
        const transitionFade = speedTransition ? Math.round(0.015 * targetRate) : fadeSamples;
        applyMicroFadeInPlace(speechLeft, speechRight, outOffset, clipOutSamples, transitionFade);
        const clipVol = Math.max(0, Math.min(2, clip.volume ?? 1));
        const hasTransEnv =
          (clip.transition && clip.transition !== 'cut' && clip.transition !== 'zoom-blur') ||
          nextClip?.transition === 'fade-black' ||
          nextClip?.transition === 'crossfade';
        if (Math.abs(clipVol - 1) > 1e-4 || hasTransEnv) {
          for (let sIdx = 0; sIdx < clipOutSamples; sIdx++) {
            const tInClipMs = (sIdx / targetRate) * 1000;
            const envGain = hasTransEnv
              ? computeClipTransitionAudioGain(project.clips, ci, tInClipMs, clipOutMs)
              : 1;
            const totalGain = clipVol * envGain;
            targetL[sIdx] *= totalGain;
            targetR[sIdx] *= totalGain;
          }
        }
      }
      outOffset += clipOutSamples;
    }
  }
  decodedCache.clear();

  // 2. Mix Voiceover clips with symmetric 8ms micro-fades
  if (speechAudible) {
    for (const vo of project.voiceoverClips ?? []) {
      const rec = await loadMediaBlob(vo.blobId);
      if (!rec) continue;
      const raw = await decodeAudioFromBlob(rec.blob);
      if (!raw || raw.length === 0) continue;
      const buf = await to48kStereo(raw);
      hasAnyAudio = true;
      const srcL = buf.getChannelData(0);
      const srcR = buf.numberOfChannels > 1 ? buf.getChannelData(1) : srcL;
      const startIdx = Math.max(0, Math.floor((vo.startTimeMs / 1000) * targetRate));
      const voLen = Math.min(srcL.length, Math.max(0, totalSamples - startIdx));
      if (voLen > 0) {
        const rampLen = Math.min(fadeSamples, Math.floor(voLen / 2));
        for (let i = 0; i < voLen; i++) {
          let env = 1;
          if (rampLen > 1) {
            if (i < rampLen) env = 0.5 * (1 - Math.cos((Math.PI * i) / rampLen));
            else if (i >= voLen - rampLen) {
              const distFromEnd = voLen - 1 - i;
              env = 0.5 * (1 - Math.cos((Math.PI * distFromEnd) / rampLen));
            }
          }
          speechLeft[startIdx + i] += srcL[i] * vo.volume * env;
          speechRight[startIdx + i] += srcR[i] * vo.volume * env;
        }
      }
    }
  }

  // 3. Apply Studio Voice Enhance OfflineAudioContext DSP + Noise Gate
  if (hasAnyAudio) {
    if (project.audioConfig.noiseReduction) {
      // Soft adaptive noise gate with subtle -58dB warm pink comfort floor
      const win = 480; // 10ms
      let pinkState = 0;
      let rngState = 0x9e3779b9;
      for (let i = 0; i < totalSamples; i += win) {
        let sum = 0;
        const end = Math.min(totalSamples, i + win);
        for (let j = i; j < end; j++) {
          sum += speechLeft[j] * speechLeft[j];
        }
        const rms = Math.sqrt(sum / Math.max(1, end - i));
        if (rms < 0.008) {
          for (let j = i; j < end; j++) {
            rngState = (1664525 * rngState + 1013904223) >>> 0;
            const white = (rngState / 0xffffffff) * 2 - 1;
            pinkState = 0.85 * pinkState + 0.15 * white;
            const comfort = pinkState * 0.0012; // ~-58dBFS warm room tone
            speechLeft[j] = speechLeft[j] * 0.15 + comfort;
            speechRight[j] = speechRight[j] * 0.15 + comfort;
          }
        }
      }
    }

    const needsOfflineDsp =
      resolveVoiceEnhanceIntensity(project.audioConfig) !== 'off' ||
      (project.audioConfig.humFilterHz ?? 0) > 0 ||
      project.audioConfig.noiseReduction ||
      project.audioConfig.autoLevel;

    if (needsOfflineDsp) {
      const speechCtx = new OfflineAudioContext(2, totalSamples, targetRate);
      const speechBuf = speechCtx.createBuffer(2, totalSamples, targetRate);
      speechBuf.copyToChannel(speechLeft, 0);
      speechBuf.copyToChannel(speechRight, 1);
      const src = speechCtx.createBufferSource();
      src.buffer = speechBuf;
      const graph = buildVoiceProcessingGraph(speechCtx, src, speechCtx.destination, project.audioConfig);
      src.start(0);
      const processedSpeech = await speechCtx.startRendering();
      speechLeft.set(processedSpeech.getChannelData(0));
      speechRight.set(processedSpeech.getChannelData(1));
      // Release AudioBufferSource references immediately so long renders don't pin an extra full copy in heap
      try {
        src.buffer = null;
        src.disconnect();
        graph.disconnect();
      } catch {
        // Ignore cleanup errors on completed OfflineAudioContext
      }
    } else if (project.audioConfig.muted) {
      speechLeft.fill(0);
      speechRight.fill(0);
    } else if (Math.abs(project.audioConfig.volume - 1) > 1e-4) {
      const gain = Math.max(0, Math.min(2, project.audioConfig.volume));
      for (let i = 0; i < totalSamples; i++) {
        speechLeft[i] *= gain;
        speechRight[i] *= gain;
      }
    }

    // Peak-normalize toward ~0.89 (-1 dBFS headroom) if autoLevel is enabled
    if (project.audioConfig.autoLevel) {
      let peak = 0;
      for (let i = 0; i < totalSamples; i++) {
        const a = Math.max(Math.abs(speechLeft[i]), Math.abs(speechRight[i]));
        if (a > peak) peak = a;
      }
      if (peak > 0.02 && peak < 0.89) {
        const gain = Math.min(2.4, 0.89 / peak);
        for (let i = 0; i < totalSamples; i++) {
          speechLeft[i] *= gain;
          speechRight[i] *= gain;
        }
      }
    }
  }

  // 4. Background Music + Auto-Ducking (-14dB)
  const musicCfg: MusicTrackConfig | undefined = project.musicTrack;
  if (musicCfg?.enabled && musicAndSfxAudible) {
    let musicBuf: AudioBuffer | null = null;
    if (musicCfg.sourceType === 'upload' && musicCfg.blobId) {
      const rec = await loadMediaBlob(musicCfg.blobId);
      if (rec) {
        const raw = await decodeAudioFromBlob(rec.blob);
        if (raw) musicBuf = await to48kStereo(raw);
      }
    } else if (musicCfg.sourceType === 'synth' && musicCfg.synthPreset !== 'none') {
      musicBuf = await generateSynthMusicBed(
        musicCfg.synthPreset,
        editedDurationMs / 1000,
        targetRate
      );
    }

    if (musicBuf && musicBuf.length > 0) {
      hasAnyAudio = true;
      const mL = musicBuf.getChannelData(0);
      const mR = musicBuf.numberOfChannels > 1 ? musicBuf.getChannelData(1) : mL;
      let duckGain = 1.0;

      for (let i = 0; i < totalSamples; i++) {
        const speechAmp = Math.max(Math.abs(speechLeft[i]), Math.abs(speechRight[i]));
        const targetDuck = musicCfg.autoDuck && speechAmp > 0.03 ? 0.2 : 1.0; // ~ -14dB
        duckGain += (targetDuck - duckGain) * (targetDuck < duckGain ? 0.008 : 0.0005);

        const mIdx = i % mL.length;
        speechLeft[i] += mL[mIdx] * musicCfg.volume * duckGain;
        speechRight[i] += mR[mIdx] * musicCfg.volume * duckGain;
      }
    }
  }

  if (!hasAnyAudio && !project.cursorConfig?.clickSoundEnabled) return null;

  // 5. Mix Tactile Click SFX at exact telemetry click timestamps
  if (musicAndSfxAudible && project.cursorConfig?.clickSoundEnabled && project.telemetry?.cursorEvents.length) {
    const clickStyle = project.cursorConfig.clickSoundStyle ?? 'macos-trackpad';
    const clickVol = Math.max(0, Math.min(1, project.cursorConfig.clickSoundVolume ?? 0.45));
    const clickPcm = synthesizeClickSamples(clickStyle, targetRate);

    const mapSourceToTimelineMs = (sourceMs: number): number | null => {
      let cursor = 0;
      for (const clip of project.clips) {
        const dur = getClipDurationMs(clip);
        if (!clip.isFreeze && sourceMs >= clip.sourceStartMs && sourceMs <= clip.sourceEndMs) {
          return cursor + (sourceMs - clip.sourceStartMs) / clip.speed;
        }
        cursor += dur;
      }
      return null;
    };

    for (const ev of project.telemetry.cursorEvents) {
      if (ev.type !== 'click' && ev.type !== 'mousedown') continue;
      const tMs = mapSourceToTimelineMs(ev.t);
      if (tMs === null) continue;
      const startSample = Math.max(0, Math.floor((tMs / 1000) * targetRate));
      if (startSample >= totalSamples) continue;
      hasAnyAudio = true;
      for (let k = 0; k < clickPcm.length && startSample + k < totalSamples; k++) {
        const sample = clickPcm[k] * clickVol;
        speechLeft[startSample + k] += sample;
        speechRight[startSample + k] += sample;
      }
    }
  }

  if (!hasAnyAudio) return null;

  // Soft limiter + project-level fade-in / fade-out envelope (zero extra pass)
  const fadeInSamples = Math.min(
    Math.floor(totalSamples / 2),
    Math.max(0, Math.round(((project.audioConfig.fadeInMs ?? 0) / 1000) * targetRate))
  );
  const fadeOutSamples = Math.min(
    Math.floor(totalSamples / 2),
    Math.max(0, Math.round(((project.audioConfig.fadeOutMs ?? 0) / 1000) * targetRate))
  );
  for (let i = 0; i < totalSamples; i++) {
    let fadeEnv = 1;
    if (fadeInSamples > 0 && i < fadeInSamples) {
      fadeEnv *= i / fadeInSamples;
    }
    if (fadeOutSamples > 0 && i >= totalSamples - fadeOutSamples) {
      fadeEnv *= (totalSamples - 1 - i) / fadeOutSamples;
    }
    speechLeft[i] = Math.tanh(speechLeft[i] * fadeEnv);
    speechRight[i] = Math.tanh(speechRight[i] * fadeEnv);
  }

  let outLeft = speechLeft;
  let outRight = speechRight;
  let outSamples = totalSamples;

  if (options?.range) {
    const startSample = Math.max(
      0,
      Math.min(totalSamples - 1, Math.floor((options.range.startMs / 1000) * targetRate))
    );
    const endSample = Math.max(
      startSample + 1,
      Math.min(totalSamples, Math.ceil((options.range.endMs / 1000) * targetRate))
    );
    outLeft = speechLeft.slice(startSample, endSample);
    outRight = speechRight.slice(startSample, endSample);
    outSamples = outLeft.length;

    // Apply short 5ms de-click micro-fades on sub-range cut edges
    const edgeFade = Math.min(Math.floor(outSamples / 2), Math.round(0.005 * targetRate));
    if (edgeFade > 1) {
      if (startSample > 0) {
        for (let i = 0; i < edgeFade; i++) {
          const g = 0.5 * (1 - Math.cos((Math.PI * i) / edgeFade));
          outLeft[i] *= g;
          outRight[i] *= g;
        }
      }
      if (endSample < totalSamples) {
        for (let i = 0; i < edgeFade; i++) {
          const idx = outSamples - 1 - i;
          const g = 0.5 * (1 - Math.cos((Math.PI * i) / edgeFade));
          outLeft[idx] *= g;
          outRight[idx] *= g;
        }
      }
    }
  }

  const outRate: 44100 | 48000 = options?.sampleRate === 44100 ? 44100 : 48000;
  if (outRate === 44100 && outSamples > 1) {
    const resampledLen = Math.max(1, Math.round((outSamples / 48000) * 44100));
    outLeft = resampleLinearChannel(outLeft, 48000, 44100, resampledLen);
    outRight = resampleLinearChannel(outRight, 48000, 44100, resampledLen);
    outSamples = resampledLen;
  }

  const channels: 1 | 2 = options?.channels === 1 ? 1 : 2;
  if (channels === 1) {
    const mono = new Float32Array(outSamples);
    for (let i = 0; i < outSamples; i++) {
      mono[i] = 0.5 * (outLeft[i] + outRight[i]);
    }
    return { left: mono, right: mono, totalSamples: outSamples, sampleRate: outRate, channels: 1 };
  }

  return { left: outLeft, right: outRight, totalSamples: outSamples, sampleRate: outRate, channels: 2 };
}
