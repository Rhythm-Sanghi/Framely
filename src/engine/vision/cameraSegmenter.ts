import type { WebcamConfig } from '../../types/project';
import {
  SELFIE_SEGMENTER_CACHE_NAME,
  SELFIE_SEGMENTER_MODEL_SHA256,
  SELFIE_SEGMENTER_MODEL_URL,
} from '../ai/modelRegistry';
import { sha256Hex } from '../storage/aiModelCache';

declare const __VISION_RUNTIME_PATH__: string;

type MediaPipeMask = {
  getAsUint8Array: () => Uint8Array;
  width: number;
  height: number;
  close?: () => void;
};

type MediaPipeImageSegmenter = {
  segmentForVideo: (
    videoFrame: HTMLVideoElement | HTMLCanvasElement | ImageBitmap,
    timestamp: number
  ) => {
    categoryMask?: MediaPipeMask;
    close?: () => void;
  };
  getLabels?: () => string[];
  close: () => void;
};

let segmenterPromise: Promise<MediaPipeImageSegmenter> | null = null;
let segmenterInstance: MediaPipeImageSegmenter | null = null;
let activeDelegate: 'GPU' | 'CPU' | null = null;
let personCategoryValue = 1; // Updated dynamically from segmenter.getLabels()
let lastTimestampMs = 0;

// Reusable offscreen canvases to avoid per-frame allocations
let segCanvas: HTMLCanvasElement | null = null;
let maskCanvas: HTMLCanvasElement | null = null;
let personCanvas: HTMLCanvasElement | null = null;
let bgCanvas: HTMLCanvasElement | null = null;

// Temporal EMA mask smoothing buffer to eliminate hair/shoulder shimmer
let emaMaskBuffer: Float32Array | null = null;
let emaMaskWidth = 0;
let emaMaskHeight = 0;
let emaLastVideoTimeSec = -1;
let lastInferPerfMs = 0;

export function getCameraSegmenterStatus(): { loaded: boolean; delegate: 'GPU' | 'CPU' | null } {
  return { loaded: Boolean(segmenterInstance), delegate: activeDelegate };
}

export function resetMaskTemporalBuffer(): void {
  emaMaskBuffer = null;
  emaMaskWidth = 0;
  emaMaskHeight = 0;
  emaLastVideoTimeSec = -1;
  lastInferPerfMs = 0;
}

async function fetchVerifiedSelfieModelBytes(): Promise<Uint8Array> {
  const cache =
    typeof caches === 'undefined'
      ? undefined
      : await caches.open(SELFIE_SEGMENTER_CACHE_NAME).catch(() => undefined);

  let response = await cache?.match(SELFIE_SEGMENTER_MODEL_URL).catch(() => undefined);
  let fromCache = Boolean(response);

  if (!response) {
    response = await fetch(SELFIE_SEGMENTER_MODEL_URL);
    if (!response.ok) {
      throw new Error(`MediaPipe model download failed (HTTP ${response.status}).`);
    }
    await cache?.put(SELFIE_SEGMENTER_MODEL_URL, response.clone()).catch(() => undefined);
    fromCache = false;
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  const actualHash = await sha256Hex(bytes);
  if (actualHash && actualHash !== SELFIE_SEGMENTER_MODEL_SHA256) {
    if (fromCache && cache) {
      await cache.delete(SELFIE_SEGMENTER_MODEL_URL).catch(() => undefined);
    }
    throw new Error('MediaPipe segmentation model integrity check failed.');
  }
  return bytes;
}

async function getOrInitSegmenter(): Promise<MediaPipeImageSegmenter> {
  if (segmenterInstance) return segmenterInstance;
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const vision = await import('@mediapipe/tasks-vision');
      const runtimeRel =
        typeof __VISION_RUNTIME_PATH__ === 'string'
          ? __VISION_RUNTIME_PATH__
          : 'vision-runtime/1.3.0/';
      const wasmBaseUrl = new URL(
        `${import.meta.env.BASE_URL}${runtimeRel}wasm`,
        typeof window !== 'undefined' ? window.location.origin : 'https://framely.works'
      ).href;

      const [wasmFileset, modelBytes] = await Promise.all([
        vision.FilesetResolver.forVisionTasks(wasmBaseUrl),
        fetchVerifiedSelfieModelBytes(),
      ]);

      let seg: unknown;
      try {
        seg = await vision.ImageSegmenter.createFromOptions(wasmFileset, {
          baseOptions: {
            modelAssetBuffer: modelBytes.slice(),
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          outputCategoryMask: true,
          outputConfidenceMasks: false,
        });
        activeDelegate = 'GPU';
      } catch {
        // Fallback safely to CPU WASM delegate when GPU delegate fails in constrained browsers/GPUs
        seg = await vision.ImageSegmenter.createFromOptions(wasmFileset, {
          baseOptions: {
            modelAssetBuffer: modelBytes.slice(),
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          outputCategoryMask: true,
          outputConfidenceMasks: false,
        });
        activeDelegate = 'CPU';
      }
      const typed = seg as unknown as MediaPipeImageSegmenter;
      const labels = typed.getLabels?.() ?? [];
      if (labels.length > 0) {
        const idx = labels.findIndex((l) => /person|selfie|foreground/i.test(l));
        if (idx >= 0) personCategoryValue = idx;
      } else {
        // Default selfie_segmenter outputs 0 = background, >0 = person
        personCategoryValue = 1;
      }
      lastTimestampMs = 0;
      segmenterInstance = typed;
      return typed;
    })().catch((err) => {
      segmenterPromise = null;
      throw err;
    });
  }
  return segmenterPromise;
}

export async function preloadCameraSegmenter(): Promise<boolean> {
  try {
    await getOrInitSegmenter();
    return true;
  } catch {
    return false;
  }
}

/**
 * Releases MediaPipe segmenter WASM/GPU resources and resets the monotonic clock.
 */
export function dispose(): void {
  if (segmenterInstance) {
    try {
      segmenterInstance.close();
    } catch {
      // Ignore already closed
    }
    segmenterInstance = null;
  }
  segmenterPromise = null;
  activeDelegate = null;
  lastTimestampMs = 0;
  resetMaskTemporalBuffer();
}

export const disposeCameraSegmenter = dispose;

function nextMonotonicTimestampMs(): number {
  lastTimestampMs = Math.max(lastTimestampMs + 1, Math.floor(performance.now()));
  return lastTimestampMs;
}

function ensureScratchCanvases(w: number, h: number) {
  if (!segCanvas) segCanvas = document.createElement('canvas');
  if (!maskCanvas) maskCanvas = document.createElement('canvas');
  if (!personCanvas) personCanvas = document.createElement('canvas');
  if (!bgCanvas) bgCanvas = document.createElement('canvas');

  for (const c of [segCanvas, personCanvas, bgCanvas]) {
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
  }
}

/**
 * Processes the current webcam video frame according to `config.bgMode`.
 * Uses a strictly increasing synthetic monotonic timestamp so scrubbing backwards,
 * pausing, or starting multiple exports never triggers MediaPipe timestamp errors.
 */
export async function processWebcamFrame(
  webcamVideo: HTMLVideoElement,
  config: WebcamConfig,
  options?: { forceFreshInference?: boolean }
): Promise<CanvasImageSource> {
  if (config.bgMode === 'original') return webcamVideo;

  const vw = webcamVideo.videoWidth || 640;
  const vh = webcamVideo.videoHeight || 360;
  if (vw <= 0 || vh <= 0 || webcamVideo.readyState < 2) return webcamVideo;

  let segmenter: MediaPipeImageSegmenter;
  try {
    segmenter = await getOrInitSegmenter();
  } catch {
    return webcamVideo;
  }

  ensureScratchCanvases(vw, vh);
  const outCtx = segCanvas!.getContext('2d');
  const personCtx = personCanvas!.getContext('2d');
  const bgCtx = bgCanvas!.getContext('2d');
  const maskCtx = maskCanvas!.getContext('2d');
  if (!outCtx || !personCtx || !bgCtx || !maskCtx) return webcamVideo;

  const curSec = webcamVideo.currentTime || 0;
  const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const isLargeJump =
    emaLastVideoTimeSec >= 0 && Math.abs(curSec - emaLastVideoTimeSec) > 0.45;
  const useThrottledReuse =
    !options?.forceFreshInference &&
    (config.bgQuality ?? 'balanced') === 'balanced' &&
    Boolean(emaMaskBuffer) &&
    !isLargeJump &&
    nowPerf - lastInferPerfMs < 48;

  if (!useThrottledReuse) {
    let result: ReturnType<MediaPipeImageSegmenter['segmentForVideo']> | null = null;
    try {
      const monotonicTs = nextMonotonicTimestampMs();
      result = segmenter.segmentForVideo(webcamVideo, monotonicTs);
      const mask = result.categoryMask;
      if (!mask) return webcamVideo;

      const mw = mask.width;
      const mh = mask.height;
      if (maskCanvas!.width !== mw || maskCanvas!.height !== mh) {
        maskCanvas!.width = mw;
        maskCanvas!.height = mh;
      }

      const maskBytes = mask.getAsUint8Array();
      const maskImg = maskCtx.createImageData(mw, mh);
      const data = maskImg.data;

      if (
        !emaMaskBuffer ||
        emaMaskBuffer.length !== maskBytes.length ||
        emaMaskWidth !== mw ||
        emaMaskHeight !== mh ||
        isLargeJump
      ) {
        emaMaskBuffer = new Float32Array(maskBytes.length);
        emaMaskWidth = mw;
        emaMaskHeight = mh;
        for (let i = 0; i < maskBytes.length; i++) {
          const val = maskBytes[i];
          const isForeground =
            personCategoryValue === 0 ? val === 0 : val === personCategoryValue || val > 0;
          const alpha = isForeground ? 255 : 0;
          emaMaskBuffer[i] = alpha;
          const o = i * 4;
          data[o] = 255;
          data[o + 1] = 255;
          data[o + 2] = 255;
          data[o + 3] = alpha;
        }
      } else {
        for (let i = 0; i < maskBytes.length; i++) {
          const val = maskBytes[i];
          const isForeground =
            personCategoryValue === 0 ? val === 0 : val === personCategoryValue || val > 0;
          const targetAlpha = isForeground ? 255 : 0;
          const smoothed = 0.72 * targetAlpha + 0.28 * emaMaskBuffer[i];
          emaMaskBuffer[i] = smoothed;
          const o = i * 4;
          data[o] = 255;
          data[o + 1] = 255;
          data[o + 2] = 255;
          data[o + 3] = Math.round(smoothed);
        }
      }
      emaLastVideoTimeSec = curSec;
      lastInferPerfMs = nowPerf;
      maskCtx.putImageData(maskImg, 0, 0);
    } catch {
      return webcamVideo;
    } finally {
      try {
        result?.categoryMask?.close?.();
        result?.close?.();
      } catch {
        // Ignore already disposed masks
      }
    }
  }

  // Foreground person layer with configurable feathered alpha mask
  const edgeSoftness = Math.max(0.5, Math.min(3.5, config.bgEdgeSoftness ?? 1.5));
  personCtx.clearRect(0, 0, vw, vh);
  personCtx.save();
  personCtx.filter = `blur(${edgeSoftness.toFixed(1)}px)`;
  personCtx.drawImage(maskCanvas!, 0, 0, vw, vh);
  personCtx.filter = 'none';
  personCtx.globalCompositeOperation = 'source-in';
  personCtx.drawImage(webcamVideo, 0, 0, vw, vh);
  personCtx.restore();

  outCtx.clearRect(0, 0, vw, vh);

  if (config.bgMode === 'cutout') {
    outCtx.drawImage(personCanvas!, 0, 0, vw, vh);
  } else if (config.bgMode === 'blur') {
    bgCtx.clearRect(0, 0, vw, vh);
    bgCtx.save();
    bgCtx.filter = `blur(${config.bgBlurStrength}px)`;
    bgCtx.drawImage(webcamVideo, 0, 0, vw, vh);
    bgCtx.restore();
    outCtx.drawImage(bgCanvas!, 0, 0, vw, vh);
    outCtx.drawImage(personCanvas!, 0, 0, vw, vh);
  } else if (config.bgMode === 'backdrop') {
    const grad = outCtx.createLinearGradient(0, 0, vw, vh);
    grad.addColorStop(0, config.bgBackdropColor || '#4f46e5');
    grad.addColorStop(1, '#1e1b4b');
    outCtx.fillStyle = grad;
    outCtx.fillRect(0, 0, vw, vh);
    outCtx.drawImage(personCanvas!, 0, 0, vw, vh);
  }

  return segCanvas!;
}
