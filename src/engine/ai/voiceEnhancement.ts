import type { AudioConfig, VoiceEnhanceIntensity } from '../../types/project';

export interface VoiceEnhanceDspParams {
  intensity: VoiceEnhanceIntensity;
  highPassHz: number;
  warmthGainDb: number;
  presenceGainDb: number;
  deEsserGainDb: number;
  humNotchHz: 0 | 50 | 60;
  humNotchQ: number;
  compressorThresholdDb: number;
  compressorRatio: number;
  makeupGain: number;
  softLimitThreshold: number;
}

export interface AudioSignalMetrics {
  durationSec: number;
  rmsDb: number;
  peakLinear: number;
  peakDb: number;
  noiseFloorDb: number;
  dynamicRangeDb: number;
  hum50Ratio: number;
  hum60Ratio: number;
  clippingRisk: boolean;
}

/**
 * Resolves effective voice enhancement intensity while remaining backwards-compatible
 * with legacy projects that only store `voiceEnhance: boolean`.
 */
export function resolveVoiceEnhanceIntensity(config: Pick<AudioConfig, 'voiceEnhance' | 'voiceEnhanceIntensity'>): VoiceEnhanceIntensity {
  if (config.voiceEnhanceIntensity) return config.voiceEnhanceIntensity;
  return config.voiceEnhance ? 'standard' : 'off';
}

/**
 * Maps user-selectable enhancement levels and hum filter options into shared DSP
 * parameters consumed identically by live Preview and deterministic Offline Export.
 */
export function resolveVoiceEnhanceParams(config: AudioConfig): VoiceEnhanceDspParams {
  const intensity = resolveVoiceEnhanceIntensity(config);
  const humNotchHz = config.humFilterHz ?? 0;

  if (intensity === 'off') {
    return {
      intensity: 'off',
      highPassHz: config.noiseReduction ? 85 : 20,
      warmthGainDb: 0,
      presenceGainDb: 0,
      deEsserGainDb: 0,
      humNotchHz,
      humNotchQ: 12,
      compressorThresholdDb: config.autoLevel ? -22 : -14,
      compressorRatio: config.autoLevel ? 3.5 : 1.0,
      makeupGain: config.autoLevel ? 1.3 : 1.0,
      softLimitThreshold: 0.96,
    };
  }

  if (intensity === 'light') {
    return {
      intensity: 'light',
      highPassHz: config.noiseReduction ? 85 : 70,
      warmthGainDb: 1.0,
      presenceGainDb: 1.5,
      deEsserGainDb: -1.8,
      humNotchHz,
      humNotchQ: 12,
      compressorThresholdDb: config.autoLevel ? -20 : -15,
      compressorRatio: config.autoLevel ? 2.8 : 2.2,
      makeupGain: config.autoLevel ? 1.2 : 1.05,
      softLimitThreshold: 0.96,
    };
  }

  if (intensity === 'strong') {
    return {
      intensity: 'strong',
      highPassHz: config.noiseReduction ? 105 : 90,
      warmthGainDb: 2.2,
      presenceGainDb: 3.2,
      deEsserGainDb: -4.0,
      humNotchHz,
      humNotchQ: 12,
      compressorThresholdDb: config.autoLevel ? -24 : -19,
      compressorRatio: config.autoLevel ? 5.0 : 4.2,
      makeupGain: config.autoLevel ? 1.4 : 1.18,
      softLimitThreshold: 0.94,
    };
  }

  // 'standard' — natural balanced speech
  return {
    intensity: 'standard',
    highPassHz: 85,
    warmthGainDb: 1.8,
    presenceGainDb: 2.5,
    deEsserGainDb: -3.0,
    humNotchHz,
    humNotchQ: 12,
    compressorThresholdDb: config.autoLevel ? -22 : -16,
    compressorRatio: config.autoLevel ? 4.5 : 3.2,
    makeupGain: config.autoLevel ? 1.35 : 1.1,
    softLimitThreshold: 0.95,
  };
}

function goertzelPower(samples: Float32Array, sampleRate: number, targetHz: number): number {
  const n = Math.min(samples.length, sampleRate * 2);
  if (n < 64) return 0;
  const omega = (2 * Math.PI * targetHz) / sampleRate;
  const coeff = 2 * Math.cos(omega);
  let q1 = 0;
  let q2 = 0;
  for (let i = 0; i < n; i++) {
    const q0 = coeff * q1 - q2 + samples[i];
    q2 = q1;
    q1 = q0;
  }
  const real = q1 - q2 * Math.cos(omega);
  const imag = q2 * Math.sin(omega);
  return Math.sqrt(real * real + imag * imag) / (n / 2);
}

/**
 * Measures objective acoustic metrics (RMS, sample peak, 10th-percentile noise floor,
 * dynamic range, and 50/60Hz electrical hum dominance) from mono PCM samples.
 */
export function analyzeAudioSignalMetrics(
  samples: Float32Array,
  sampleRate: number
): AudioSignalMetrics {
  if (samples.length === 0 || sampleRate <= 0) {
    return {
      durationSec: 0,
      rmsDb: -100,
      peakLinear: 0,
      peakDb: -100,
      noiseFloorDb: -100,
      dynamicRangeDb: 0,
      hum50Ratio: 0,
      hum60Ratio: 0,
      clippingRisk: false,
    };
  }

  let sumSq = 0;
  let peakLinear = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    const abs = Math.abs(v);
    if (abs > peakLinear) peakLinear = abs;
    sumSq += v * v;
  }

  const totalRms = Math.sqrt(sumSq / samples.length);
  const rmsDb = totalRms > 1e-6 ? 20 * Math.log10(totalRms) : -100;
  const peakDb = peakLinear > 1e-6 ? 20 * Math.log10(peakLinear) : -100;

  // Estimate noise floor from 50ms frame RMS percentiles (10th percentile non-digital-zero frame)
  const frameLen = Math.max(128, Math.round(sampleRate * 0.05));
  const frameDbs: number[] = [];
  for (let off = 0; off + frameLen <= samples.length; off += frameLen) {
    let fSq = 0;
    for (let j = 0; j < frameLen; j++) {
      const s = samples[off + j];
      fSq += s * s;
    }
    const fRms = Math.sqrt(fSq / frameLen);
    frameDbs.push(fRms > 1e-6 ? 20 * Math.log10(fRms) : -100);
  }
  frameDbs.sort((a, b) => a - b);
  const p10Idx = Math.min(frameDbs.length - 1, Math.floor(frameDbs.length * 0.1));
  const noiseFloorDb = frameDbs.length > 0 ? frameDbs[p10Idx] : rmsDb;
  const dynamicRangeDb = Math.max(0, peakDb - noiseFloorDb);

  const hum50Amp = goertzelPower(samples, sampleRate, 50);
  const hum60Amp = goertzelPower(samples, sampleRate, 60);
  const denom = Math.max(totalRms, 1e-5);

  return {
    durationSec: samples.length / sampleRate,
    rmsDb: Number(rmsDb.toFixed(2)),
    peakLinear: Number(peakLinear.toFixed(4)),
    peakDb: Number(peakDb.toFixed(2)),
    noiseFloorDb: Number(noiseFloorDb.toFixed(2)),
    dynamicRangeDb: Number(dynamicRangeDb.toFixed(2)),
    hum50Ratio: Number((hum50Amp / denom).toFixed(3)),
    hum60Ratio: Number((hum60Amp / denom).toFixed(3)),
    clippingRisk: peakDb > -0.5,
  };
}
