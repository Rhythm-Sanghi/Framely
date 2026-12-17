export type AiModelId =
  | 'whisper-tiny-en'
  | 'whisper-base'
  | 'mediapipe-selfie-segmenter'
  | 'tesseract-eng';

export type AiModelCategory = 'speech' | 'vision' | 'ocr';

export interface AiModelDescriptor {
  id: AiModelId;
  name: string;
  category: AiModelCategory;
  purpose: string;
  pinnedModelId: string;
  version: string;
  license: string;
  runtimePackage: string;
  approxDownloadBytes: number;
  approxSizeLabel: string;
  backendLabel: string;
  /** Exact expected SHA-256 hex digest when verifying a standalone binary weight file. */
  sha256?: string;
  /** Pinned immutable origin URL (no mutable latest tags). */
  sourceUrl?: string;
  /** Self-hosted runtime directory name served from same origin. */
  selfHostedRuntimePath: string;
  supportedLanguages?: readonly string[];
  notes: string;
}

export const SELFIE_SEGMENTER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite';
export const SELFIE_SEGMENTER_MODEL_SHA256 =
  '191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b';
export const SELFIE_SEGMENTER_CACHE_NAME = 'framely-vision-models';

export const TESSERACT_ENG_LANG_PATH =
  'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int';
export const TESSERACT_ENG_WEIGHTS_URL = `${TESSERACT_ENG_LANG_PATH}/eng.traineddata.gz`;
export const OCR_MODEL_CACHE_NAME = 'framely-ocr-models';

export const AI_MODEL_REGISTRY: readonly AiModelDescriptor[] = [
  {
    id: 'whisper-tiny-en',
    name: 'Whisper Tiny (English)',
    category: 'speech',
    purpose: 'Fast on-device English automatic captions & transcript word timing',
    pinnedModelId: 'onnx-community/whisper-tiny.en',
    version: '@huggingface/transformers@4.3.2 · ONNX q8/fp32',
    license: 'MIT (OpenAI Whisper) / Apache-2.0 (Transformers.js)',
    runtimePackage: 'onnxruntime-web (self-hosted WASM)',
    approxDownloadBytes: 42 * 1024 * 1024,
    approxSizeLabel: '~40 MB',
    backendLabel: 'WebGPU / WASM CPU',
    selfHostedRuntimePath: 'speech-runtime/1.31.0-dev/',
    supportedLanguages: ['en'],
    notes: 'Best speed & lowest RAM footprint for English screen recordings.',
  },
  {
    id: 'whisper-base',
    name: 'Whisper Base (Multilingual)',
    category: 'speech',
    purpose: 'Higher-accuracy & multilingual on-device captions (EN/HI/ES/FR/DE)',
    pinnedModelId: 'onnx-community/whisper-base',
    version: '@huggingface/transformers@4.3.2 · ONNX q8/fp32',
    license: 'MIT (OpenAI Whisper) / Apache-2.0 (Transformers.js)',
    runtimePackage: 'onnxruntime-web (self-hosted WASM)',
    approxDownloadBytes: 78 * 1024 * 1024,
    approxSizeLabel: '~75 MB',
    backendLabel: 'WebGPU / WASM CPU',
    selfHostedRuntimePath: 'speech-runtime/1.31.0-dev/',
    supportedLanguages: ['en', 'hi', 'es', 'fr', 'de'],
    notes: 'Explicitly select when transcribing supported non-English speech.',
  },
  {
    id: 'mediapipe-selfie-segmenter',
    name: 'MediaPipe Selfie Segmenter',
    category: 'vision',
    purpose: 'Real-time webcam background blur, cutout & backdrop replacement',
    pinnedModelId: 'mediapipe/selfie_segmenter/float16/1',
    version: '@mediapipe/tasks-vision@1.3.0 · float16 v1',
    license: 'Apache-2.0',
    runtimePackage: '@mediapipe/tasks-vision (self-hosted WASM)',
    approxDownloadBytes: 256 * 1024,
    approxSizeLabel: '~250 KB',
    backendLabel: 'GPU Delegate / CPU WASM fallback',
    sha256: SELFIE_SEGMENTER_MODEL_SHA256,
    sourceUrl: SELFIE_SEGMENTER_MODEL_URL,
    selfHostedRuntimePath: 'vision-runtime/1.3.0/',
    notes: 'SHA-256 verified before execution; runs frame-by-frame locally.',
  },
  {
    id: 'tesseract-eng',
    name: 'Tesseract OCR (English)',
    category: 'ocr',
    purpose: 'On-frame sensitive text detection (emails, API keys, tokens, cards)',
    pinnedModelId: '@tesseract.js-data/eng@1.0.0',
    version: 'tesseract.js@7.0.0 · 4.0.0_best_int',
    license: 'Apache-2.0',
    runtimePackage: 'tesseract.js + tesseract.js-core (self-hosted WASM)',
    approxDownloadBytes: 15 * 1024 * 1024,
    approxSizeLabel: '~15 MB',
    backendLabel: 'Web Worker + WASM CPU',
    sourceUrl: TESSERACT_ENG_WEIGHTS_URL,
    selfHostedRuntimePath: 'ocr-runtime/7.0.0/',
    supportedLanguages: ['eng'],
    notes: 'Scans local canvas pixels only; never sends frames or matches off-device.',
  },
] as const;

export const DEFERRED_AI_CAPABILITIES = [
  {
    id: 'local-neural-translation',
    name: 'Local Neural Caption Translation (OPUS-MT / NLLB)',
    reason:
      'Quantized offline translation weights require ~250–600 MB per language pair and push consumer laptop RAM past safe limits alongside video decoding; browser-native translation APIs remain experimental and unavailable cross-browser.',
  },
] as const;

export function getAiModelDescriptor(id: AiModelId): AiModelDescriptor {
  const found = AI_MODEL_REGISTRY.find((m) => m.id === id);
  if (!found) {
    throw new Error(`Unknown AI model descriptor: ${String(id)}`);
  }
  return found;
}
