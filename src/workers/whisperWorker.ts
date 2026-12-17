/// <reference lib="webworker" />
import { pipeline, env } from '@huggingface/transformers';
import {
  WHISPER_BASE_REVISION,
  WHISPER_TINY_EN_REVISION,
} from '../engine/ai/modelRegistry';
import { readWhisperTimings, isWordTimingUnsupported, type WhisperOutput } from '../engine/compositor/whisperTimings';

declare const __WHISPER_RUNTIME_PATH__: string;

env.allowLocalModels = false;
env.useBrowserCache = true;
// Framely caches its own versioned runtime, separate from downloaded model weights.
env.useWasmCache = false;

async function fetchRuntimeAsset(url: string) {
  const cache = typeof caches === 'undefined'
    ? undefined
    : await caches.open('framely-whisper-runtime').catch(() => undefined);
  const cached = await cache?.match(url).catch(() => undefined);
  if (cached) return cached;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Whisper runtime download failed (HTTP ${response.status}). Try Generate AI Captions again.`);
  await cache?.put(url, response.clone()).catch(() => undefined);
  return response;
}

let runtimeReady = false;
async function prepareRuntime() {
  const wasm = env.backends?.onnx?.wasm;
  if (runtimeReady || !wasm) return;
  const libraryPaths = wasm.wasmPaths;
  const suffix = typeof libraryPaths === 'object' && String(libraryPaths.mjs).endsWith('ort-wasm-simd-threaded.mjs')
    ? ''
    : '.asyncify';
  const stem = `${import.meta.env.BASE_URL}${__WHISPER_RUNTIME_PATH__}ort-wasm-simd-threaded${suffix}`;
  const [factory, binary] = await Promise.all([
    fetchRuntimeAsset(new URL(`${stem}.mjs`, self.location.origin).href),
    fetchRuntimeAsset(new URL(`${stem}.wasm.bin`, self.location.origin).href),
  ]);
  const stream = binary.body?.pipeThrough(new DecompressionStream('gzip'));
  if (!stream) throw new Error('Whisper runtime download did not contain a binary.');
  wasm.wasmBinary = new Uint8Array(await new Response(stream).arrayBuffer());
  wasm.wasmPaths = { mjs: URL.createObjectURL(new Blob([await factory.text()], { type: 'text/javascript' })) };
  if (!self.crossOriginIsolated) wasm.numThreads = 1;
  runtimeReady = true;
}

interface TranscribeRequest {
  type: 'TRANSCRIBE';
  audio16k: Float32Array;
  modelId: 'onnx-community/whisper-tiny.en' | 'onnx-community/whisper-base';
  language?: string;
}

interface PreloadRequest {
  type: 'PRELOAD';
  modelId: 'onnx-community/whisper-tiny.en' | 'onnx-community/whisper-base';
}

type WorkerRequest = TranscribeRequest | PreloadRequest;

type AsrPipeline = (audio: Float32Array, options: Record<string, unknown>) => Promise<WhisperOutput>;

let cachedPipe: AsrPipeline | null = null;
let cachedModelId: string | null = null;
let cachedDevice: 'webgpu' | 'wasm' = 'wasm';

async function detectDevice(): Promise<'webgpu' | 'wasm'> {
  try {
    const navGpu = (
      navigator as unknown as {
        gpu?: {
          requestAdapter: () => Promise<{
            isFallbackAdapter?: boolean;
            info?: { isFallbackAdapter?: boolean };
          } | null>;
        };
      }
    ).gpu;
    if (navGpu) {
      const adapter = await navGpu.requestAdapter();
      const isFallback = Boolean(adapter?.isFallbackAdapter || adapter?.info?.isFallbackAdapter);
      if (adapter && !isFallback) return 'webgpu';
    }
  } catch {
    // Fallback to WASM
  }
  return 'wasm';
}

const PINNED_WHISPER_REVISIONS = new Map<string, string>([
  ['onnx-community/whisper-tiny.en', WHISPER_TINY_EN_REVISION],
  ['onnx-community/whisper-base', WHISPER_BASE_REVISION],
]);

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (!msg || (msg.type !== 'TRANSCRIBE' && msg.type !== 'PRELOAD')) return;

  const pinnedRevision = PINNED_WHISPER_REVISIONS.get(msg.modelId);
  if (!pinnedRevision) {
    self.postMessage({ type: 'ERROR', error: 'Invalid transcription model request.' });
    return;
  }
  if (msg.type === 'TRANSCRIBE' && !(msg.audio16k instanceof Float32Array)) {
    self.postMessage({ type: 'ERROR', error: 'Invalid transcription request payload.' });
    return;
  }

  try {
    const device = await detectDevice();
    self.postMessage({
      type: 'STATUS',
      status: `Initializing Whisper (${device.toUpperCase()})...`,
      device,
      revision: pinnedRevision,
    });

    await prepareRuntime();
    // Force every HuggingFace metadata check and weight download to hit the immutable commit hash
    env.remotePathTemplate = `{model}/resolve/${pinnedRevision}/`;
    if (!cachedPipe || cachedModelId !== msg.modelId || cachedDevice !== device) {
      const created = await pipeline('automatic-speech-recognition', msg.modelId, {
        revision: pinnedRevision,
        device,
        dtype: device === 'webgpu' ? 'fp32' : 'q8',
        progress_callback: (prog: { status?: string; progress?: number; file?: string }) => {
          if (typeof prog.progress === 'number') {
            self.postMessage({
              type: 'PROGRESS',
              percent: Math.round(prog.progress),
              file: prog.file ?? '',
            });
          }
        },
      });
      cachedPipe = created as unknown as AsrPipeline;
      cachedModelId = msg.modelId;
      cachedDevice = device;
    }

    if (msg.type === 'PRELOAD') {
      self.postMessage({
        type: 'PRELOAD_DONE',
        modelId: msg.modelId,
        revision: pinnedRevision,
        device,
      });
      return;
    }

    self.postMessage({ type: 'STATUS', status: 'Transcribing audio locally...', device });

    const isMultilingual = msg.modelId === 'onnx-community/whisper-base';
    const options = {
      chunk_length_s: 30,
      stride_length_s: 5,
      ...(isMultilingual ? { language: msg.language || 'en', task: 'transcribe' } : {}),
    };
    const durationMs = Math.round(msg.audio16k.length / 16);
    let fallbackReason: string | undefined;
    try {
      const output = await cachedPipe(msg.audio16k, { ...options, return_timestamps: 'word' });
      const words = readWhisperTimings(output, durationMs, 'word');
      if (words) {
        self.postMessage({ type: 'DONE', words, device, timing: 'word' });
        return;
      }
      fallbackReason = 'The model returned incomplete word timings.';
    } catch (error) {
      if (!isWordTimingUnsupported(error)) throw error;
      fallbackReason = error instanceof Error ? error.message : String(error);
    }

    self.postMessage({ type: 'STATUS', status: 'Generating phrase timings locally...', device });
    const output = await cachedPipe(msg.audio16k, { ...options, return_timestamps: true });
    const phrases = readWhisperTimings(output, durationMs, 'phrase');
    if (!phrases) throw new Error('Whisper returned speech without complete phrase timings.');
    self.postMessage({ type: 'DONE', words: phrases, device, timing: 'phrase', fallbackReason });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Whisper transcription failed.';
    self.postMessage({ type: 'ERROR', error: rawMsg });
  }
};
