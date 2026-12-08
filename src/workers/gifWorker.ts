/// <reference lib="webworker" />
import { GIFEncoder, quantize, applyPalette } from 'gifenc';

interface GifInitMsg {
  type: 'INIT';
  width: number;
  height: number;
  fps: number;
  loop: boolean;
}

interface GifFrameMsg {
  type: 'FRAME';
  buffer: ArrayBuffer;
  byteLength: number;
}

interface GifFinishMsg {
  type: 'FINISH';
}

type GifMsg = GifInitMsg | GifFrameMsg | GifFinishMsg;

let encoder: ReturnType<typeof GIFEncoder> | null = null;
let targetFps = 15;
let frameWidth = 480;
let frameHeight = 270;
let repeatCount = 0;
let frameIndex = 0;
let lastPalette: number[][] | null = null;
let sampleBuf: Uint8ClampedArray | null = null;
let prevSampleBuf: Uint8ClampedArray | null = null;

self.onmessage = (event: MessageEvent<GifMsg>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'INIT') {
    encoder = GIFEncoder();
    frameWidth = msg.width;
    frameHeight = msg.height;
    targetFps = Math.max(1, msg.fps);
    repeatCount = msg.loop ? 0 : -1;
    frameIndex = 0;
    lastPalette = null;
    sampleBuf = null;
    prevSampleBuf = null;
    self.postMessage({ type: 'READY' });
  } else if (msg.type === 'FRAME' && encoder) {
    const rgba = new Uint8ClampedArray(msg.buffer, 0, msg.byteLength);
    const pixelCount = Math.floor(rgba.length / 4);
    const stride = 4; // Subsample 1 of every 4 pixels for quantization
    const samplePixels = Math.max(1, Math.ceil(pixelCount / stride));
    const sampleBytes = samplePixels * 4;

    if (!sampleBuf || sampleBuf.length !== sampleBytes) {
      sampleBuf = new Uint8ClampedArray(sampleBytes);
      prevSampleBuf = new Uint8ClampedArray(sampleBytes);
    }

    const isQuantInterval = frameIndex % 5 === 0;
    let needQuant = !lastPalette;

    if (!needQuant && (isQuantInterval || prevSampleBuf)) {
      let deltaSum = 0;
      let outIdx = 0;
      for (let p = 0; p < pixelCount && outIdx < sampleBytes; p += stride) {
        const i = p * 4;
        const r = rgba[i];
        const g = rgba[i + 1];
        const b = rgba[i + 2];
        const a = rgba[i + 3];
        sampleBuf[outIdx] = r;
        sampleBuf[outIdx + 1] = g;
        sampleBuf[outIdx + 2] = b;
        sampleBuf[outIdx + 3] = a;
        deltaSum +=
          Math.abs(r - prevSampleBuf![outIdx]) +
          Math.abs(g - prevSampleBuf![outIdx + 1]) +
          Math.abs(b - prevSampleBuf![outIdx + 2]);
        outIdx += 4;
      }
      const meanChannelDelta = deltaSum / Math.max(1, samplePixels * 3);
      // Re-quantize at most every 5th frame (if content changed) or immediately on high scene cut delta
      needQuant = meanChannelDelta > 24 || (isQuantInterval && meanChannelDelta > 1.8);
    }

    if (needQuant) {
      if (!lastPalette) {
        let outIdx = 0;
        for (let p = 0; p < pixelCount && outIdx < sampleBytes; p += stride) {
          const i = p * 4;
          sampleBuf[outIdx] = rgba[i];
          sampleBuf[outIdx + 1] = rgba[i + 1];
          sampleBuf[outIdx + 2] = rgba[i + 2];
          sampleBuf[outIdx + 3] = rgba[i + 3];
          outIdx += 4;
        }
      }
      lastPalette = quantize(sampleBuf, 256);
      prevSampleBuf!.set(sampleBuf);
    }

    // Distribute centisecond rounding remainder evenly across frames so 15fps/24fps
    // GIFs match exact wall-clock video duration instead of drifting ~5% slow/fast.
    const csPerFrame = 100 / targetFps;
    const delayCs = Math.max(
      2,
      Math.round((frameIndex + 1) * csPerFrame) - Math.round(frameIndex * csPerFrame)
    );
    const delayMs = delayCs * 10;

    const index = applyPalette(rgba, lastPalette!);
    encoder.writeFrame(index, frameWidth, frameHeight, {
      palette: lastPalette!,
      delay: delayMs,
      repeat: repeatCount,
    });
    frameIndex++;
    self.postMessage({ type: 'FRAME_DONE' });
  } else if (msg.type === 'FINISH' && encoder) {
    encoder.finish();
    const bytes = encoder.bytesView();
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    encoder = null;
    lastPalette = null;
    sampleBuf = null;
    prevSampleBuf = null;
    self.postMessage({ type: 'DONE', buffer: copy.buffer }, [copy.buffer]);
  }
};
