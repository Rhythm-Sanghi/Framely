import type { ClickSoundStyle } from '../../types/telemetry';

const synthesizedCache = new Map<string, Float32Array>();

/**
 * Deterministically synthesizes an ~18ms crisp tactile click transient in mono PCM.
 * Used symmetrically by BOTH live preview AudioContext and OfflineAudioContext export.
 */
export function synthesizeClickSamples(
  style: ClickSoundStyle = 'macos-trackpad',
  sampleRate = 48000
): Float32Array {
  const key = `${style}:${sampleRate}`;
  const cached = synthesizedCache.get(key);
  if (cached) return cached;

  const durationSec = style === 'glass-pop' ? 0.022 : 0.018;
  const len = Math.max(64, Math.floor(durationSec * sampleRate));
  const out = new Float32Array(len);

  let phase = 0;
  let noiseState = 2463534242;

  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    const progress = i / len;

    // Fast deterministic xorshift32 noise
    noiseState ^= noiseState << 13;
    noiseState ^= noiseState >>> 17;
    noiseState ^= noiseState << 5;
    const white = ((noiseState >>> 0) / 0xffffffff) * 2 - 1;

    if (style === 'mechanical-soft') {
      const freq = 420 + 1800 * Math.exp(-t * 420);
      phase += (2 * Math.PI * freq) / sampleRate;
      const body = Math.sin(phase) * Math.exp(-t * 210);
      const clickTop = white * Math.exp(-t * 950) * 0.45;
      out[i] = (body * 0.65 + clickTop) * (1 - progress * 0.15);
    } else if (style === 'glass-pop') {
      const freq = 440 + 620 * Math.exp(-t * 170);
      phase += (2 * Math.PI * freq) / sampleRate;
      const droplet = Math.sin(phase) * Math.exp(-t * 145) * (1 - Math.exp(-t * 1400));
      out[i] = droplet * 0.85;
    } else {
      // 'macos-trackpad': crisp low-mid damped haptic pop + soft micro-transient
      const freq = 260 + 1150 * Math.exp(-t * 520);
      phase += (2 * Math.PI * freq) / sampleRate;
      const ping = Math.sin(phase) * Math.exp(-t * 290);
      const air = white * Math.exp(-t * 1100) * 0.32;
      out[i] = (ping * 0.78 + air) * (1 - progress * 0.1);
    }
  }

  synthesizedCache.set(key, out);
  return out;
}

let sharedClickCtx: AudioContext | null = null;
const liveBufferCache = new Map<ClickSoundStyle, AudioBuffer>();

export function playLiveClickSound(
  style: ClickSoundStyle = 'macos-trackpad',
  volume = 0.45
): void {
  try {
    if (!sharedClickCtx) sharedClickCtx = new AudioContext();
    if (sharedClickCtx.state === 'suspended') {
      void sharedClickCtx.resume().catch(() => {});
    }

    let buf = liveBufferCache.get(style);
    if (!buf || buf.sampleRate !== sharedClickCtx.sampleRate) {
      const samples = synthesizeClickSamples(style, sharedClickCtx.sampleRate);
      buf = sharedClickCtx.createBuffer(1, samples.length, sharedClickCtx.sampleRate);
      buf.copyToChannel(new Float32Array(samples), 0);
      liveBufferCache.set(style, buf);
    }

    const src = sharedClickCtx.createBufferSource();
    src.buffer = buf;
    const gain = sharedClickCtx.createGain();
    gain.gain.value = Math.max(0, Math.min(1, volume));
    src.connect(gain).connect(sharedClickCtx.destination);
    src.onended = () => {
      try {
        src.disconnect();
        gain.disconnect();
      } catch {
        // Ignore already disconnected
      }
    };
    src.start();
  } catch {
    // Ignore autoplay restriction errors
  }
}

export function disposeClickAudioContext(): void {
  liveBufferCache.clear();
  if (sharedClickCtx) {
    void sharedClickCtx.close().catch(() => {});
    sharedClickCtx = null;
  }
}
