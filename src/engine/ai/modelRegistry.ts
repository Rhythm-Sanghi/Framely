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
  revision?: string;
  version: string;
  license: string;
  runtimePackage: string;
  approxDownloadBytes: number;
  approxSizeLabel: string;
  wasmSizeLabel?: string;
  webGpuSizeLabel?: string;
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
export const TESSERACT_ENG_SHA256 =
  '45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91';
export const OCR_MODEL_CACHE_NAME = 'framely-ocr-models';

export const WHISPER_TINY_EN_REVISION = '794207fec2761281fe63a23a94b7e9f53a4efbc1';
export const WHISPER_BASE_REVISION = '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c';

export const AI_MODEL_REGISTRY: readonly AiModelDescriptor[] = [
  {
    id: 'whisper-tiny-en',
    name: 'Whisper Tiny (English)',
    category: 'speech',
    purpose: 'Fast on-device English automatic captions & transcript word timing',
    pinnedModelId: 'onnx-community/whisper-tiny.en',
    revision: WHISPER_TINY_EN_REVISION,
    version: `@huggingface/transformers@4.3.2 · rev ${WHISPER_TINY_EN_REVISION.slice(0, 7)}`,
    license: 'MIT (OpenAI Whisper) / Apache-2.0 (Transformers.js)',
    runtimePackage: 'onnxruntime-web (self-hosted WASM)',
    approxDownloadBytes: 40_843_851,
    approxSizeLabel: '~39 MB (WASM q8)',
    wasmSizeLabel: '~39 MB (q8)',
    webGpuSizeLabel: '~144 MB (fp32)',
    backendLabel: 'WebGPU / WASM CPU',
    selfHostedRuntimePath: 'speech-runtime/1.31.0-dev/',
    supportedLanguages: ['en'],
    notes: 'Pinned immutable HuggingFace revision. Best speed & lowest RAM footprint for English.',
  },
  {
    id: 'whisper-base',
    name: 'Whisper Base (Multilingual)',
    category: 'speech',
    purpose: 'Higher-accuracy & multilingual on-device captions (EN/HI/ES/FR/DE)',
    pinnedModelId: 'onnx-community/whisper-base',
    revision: WHISPER_BASE_REVISION,
    version: `@huggingface/transformers@4.3.2 · rev ${WHISPER_BASE_REVISION.slice(0, 7)}`,
    license: 'MIT (OpenAI Whisper) / Apache-2.0 (Transformers.js)',
    runtimePackage: 'onnxruntime-web (self-hosted WASM)',
    approxDownloadBytes: 76_894_629,
    approxSizeLabel: '~73 MB (WASM q8)',
    wasmSizeLabel: '~73 MB (q8)',
    webGpuSizeLabel: '~278 MB (fp32)',
    backendLabel: 'WebGPU / WASM CPU',
    selfHostedRuntimePath: 'speech-runtime/1.31.0-dev/',
    supportedLanguages: ['en', 'hi', 'es', 'fr', 'de'],
    notes: 'Pinned immutable revision. Select explicitly when transcribing supported non-English speech.',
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
    approxDownloadBytes: 249_792,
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
    approxDownloadBytes: 2_952_873,
    approxSizeLabel: '~2.8 MB',
    sha256: TESSERACT_ENG_SHA256,
    backendLabel: 'Web Worker + WASM CPU',
    sourceUrl: TESSERACT_ENG_WEIGHTS_URL,
    selfHostedRuntimePath: 'ocr-runtime/7.0.0/',
    supportedLanguages: ['eng'],
    notes: 'SHA-256 verified; scans local canvas pixels only.',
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
