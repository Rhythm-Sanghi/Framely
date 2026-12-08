/// <reference lib="webworker" />
import { pipeline, env } from '@huggingface/transformers';
import type { TranscriptWord } from '../types/project';

env.allowLocalModels = false;
env.useBrowserCache = true;
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.wasmPaths =
    'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/';
  // Standard static hosts (e.g. Cloudflare Pages without COOP/COEP) lack SharedArrayBuffer;
  // force single-threaded WASM so ONNX Runtime never crashes.
  if (!self.crossOriginIsolated) {
    env.backends.onnx.wasm.numThreads = 1;
  }
}

const FILLER_WORDS = new Set([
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
]);

interface TranscribeRequest {
  type: 'TRANSCRIBE';
  audio16k: Float32Array;
  modelId: 'onnx-community/whisper-tiny.en' | 'onnx-community/whisper-base';
  language?: string;
}

type AsrPipeline = (
  audio: Float32Array,
  options?: Record<string, unknown>
) => Promise<{
  text?: string;
  chunks?: { text: string; timestamp: [number, number | null] }[];
}>;

let cachedPipe: AsrPipeline | null = null;
let cachedModelId: string | null = null;
let cachedDevice: 'webgpu' | 'wasm' = 'wasm';

async function detectDevice(): Promise<'webgpu' | 'wasm'> {
  try {
    const navGpu = (navigator as unknown as { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
    if (navGpu) {
      const adapter = await navGpu.requestAdapter();
      if (adapter) return 'webgpu';
    }
  } catch {
    // Fallback to WASM
  }
  return 'wasm';
}

function cleanWord(text: string): string {
  return text.trim();
}

function isFillerToken(word: string): boolean {
  const normalized = word.toLowerCase().replace(/[^a-z]/g, '');
  return FILLER_WORDS.has(normalized);
}

self.onmessage = async (event: MessageEvent<TranscribeRequest>) => {
  const msg = event.data;
  if (!msg || msg.type !== 'TRANSCRIBE') return;

  try {
    const device = await detectDevice();
    self.postMessage({ type: 'STATUS', status: `Initializing Whisper (${device.toUpperCase()})...`, device });

    if (!cachedPipe || cachedModelId !== msg.modelId || cachedDevice !== device) {
      const created = await pipeline('automatic-speech-recognition', msg.modelId, {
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

    self.postMessage({ type: 'STATUS', status: 'Transcribing audio locally...', device });

    const isMultilingual = msg.modelId === 'onnx-community/whisper-base';
    const output = await cachedPipe(msg.audio16k, {
      return_timestamps: 'word',
      chunk_length_s: 30,
      stride_length_s: 5,
      ...(isMultilingual ? { language: msg.language || 'en', task: 'transcribe' } : {}),
    });

    const words: TranscriptWord[] = [];
    if (Array.isArray(output.chunks) && output.chunks.length > 0) {
      let lastAcceptedStartMs = 0;
      let lastAcceptedEndMs = 0;
      const recentWindow: { norm: string; startMs: number }[] = [];

      for (let i = 0; i < output.chunks.length; i++) {
        const chunk = output.chunks[i];
        const wordText = cleanWord(chunk.text);
        if (!wordText) continue;

        const rawStart = chunk.timestamp?.[0];
        const startSec =
          typeof rawStart === 'number' && Number.isFinite(rawStart)
            ? rawStart
            : lastAcceptedEndMs / 1000;

        // Fall back cleanly when backend/model returns null or reversed word end-time
        let rawEnd = chunk.timestamp?.[1];
        if (typeof rawEnd !== 'number' || !Number.isFinite(rawEnd) || rawEnd <= startSec) {
          const nextStart = output.chunks[i + 1]?.timestamp?.[0];
          rawEnd =
            typeof nextStart === 'number' && Number.isFinite(nextStart) && nextStart > startSec
              ? nextStart
              : startSec + 0.35;
        }

        let startMs = Math.max(0, Math.round(startSec * 1000));
        const endMsRaw = Math.max(startMs + 100, Math.round(rawEnd * 1000));
        const norm = wordText.toLowerCase().replace(/[^a-z0-9]/g, '');

        // Deduplicate words repeated across overlapping 5s stride boundaries
        const isStrideDuplicate =
          norm.length > 0 &&
          startMs < lastAcceptedEndMs - 180 &&
          recentWindow.some((r) => r.norm === norm && Math.abs(r.startMs - startMs) <= 650);
        if (isStrideDuplicate) {
          continue;
        }

        if (startMs < lastAcceptedStartMs) {
          startMs = lastAcceptedStartMs;
        }
        const endMs = Math.max(startMs + 100, endMsRaw);

        lastAcceptedStartMs = startMs;
        lastAcceptedEndMs = Math.max(lastAcceptedEndMs, endMs);
        recentWindow.push({ norm, startMs });
        if (recentWindow.length > 14) recentWindow.shift();

        words.push({
          id: `w_${i}_${Math.random().toString(36).slice(2, 7)}`,
          word: wordText,
          startMs,
          endMs,
          isFiller: isFillerToken(wordText),
        });
      }
    } else if (output.text) {
      // Fallback uniform word split if model returned sentence-level only
      const tokens = output.text.trim().split(/\s+/).filter(Boolean);
      const totalMs = Math.round((msg.audio16k.length / 16000) * 1000);
      const step = totalMs / Math.max(1, tokens.length);
      tokens.forEach((t, i) => {
        words.push({
          id: `w_${i}_${Math.random().toString(36).slice(2, 7)}`,
          word: t,
          startMs: Math.round(i * step),
          endMs: Math.round((i + 1) * step),
          isFiller: isFillerToken(t),
        });
      });
    }

    self.postMessage({ type: 'DONE', words, device });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Whisper transcription failed.';
    const isOfflineFailure =
      (typeof navigator !== 'undefined' && navigator.onLine === false) ||
      /failed to fetch|networkerror|load failed|cache/i.test(rawMsg);

    self.postMessage({
      type: 'ERROR',
      error: isOfflineFailure
        ? 'You appear to be offline and this Whisper model is not yet cached locally. Connect to the internet once to download & cache it (~40MB), then it works 100% offline.'
        : rawMsg,
    });
  }
};
