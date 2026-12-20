import {
  AI_MODEL_REGISTRY,
  getAiModelDescriptor,
  OCR_MODEL_CACHE_NAME,
  SELFIE_SEGMENTER_CACHE_NAME,
  SELFIE_SEGMENTER_MODEL_URL,
  TESSERACT_ENG_WEIGHTS_URL,
  WHISPER_BASE_REVISION,
  WHISPER_TINY_EN_REVISION,
  type AiModelDescriptor,
  type AiModelId,
} from '../ai/modelRegistry';
import { isQuotaExceededError, StorageQuotaError } from './storagePersistence';

export interface AiModelCacheSummary {
  hasCacheApi: boolean;
  entryCount: number;
  cachedBytes: number;
  whisperCached: boolean;
}

export type AiModelInstallState = 'not-installed' | 'downloading' | 'partial' | 'installed' | 'error';

export interface AiModelStatusSnapshot {
  descriptor: AiModelDescriptor;
  state: AiModelInstallState;
  entryCount: number;
  cachedBytes: number;
  offlineReady: boolean;
  verifiedIntegrity: boolean;
  errorMessage?: string;
}

export interface AiModelDownloadProgress {
  modelId: AiModelId;
  loadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  statusText: string;
}

const AI_CACHE_NAME_RE =
  /transformers|whisper|mediapipe|vision|tesseract|onnx|framely-ocr-models|framely-vision-models|framely-whisper-runtime/i;
const AI_URL_RE = /(huggingface\.co|cdn\.jsdelivr\.net|storage\.googleapis\.com)/i;
const PARTIAL_KEY_PREFIX = 'framely_ai_partial_v1:';

const inFlightInstalls = new Map<AiModelId, Promise<AiModelStatusSnapshot>>();
const activeControllers = new Map<AiModelId, AbortController>();

function setPartialMarker(modelId: AiModelId, active: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (active) localStorage.setItem(`${PARTIAL_KEY_PREFIX}${modelId}`, '1');
    else localStorage.removeItem(`${PARTIAL_KEY_PREFIX}${modelId}`);
  } catch {
    // Ignore restricted storage environments
  }
}

function hasPartialMarker(modelId: AiModelId): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(`${PARTIAL_KEY_PREFIX}${modelId}`) === '1';
  } catch {
    return false;
  }
}

export async function sha256Hex(bytes: Uint8Array): Promise<string | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function measureResponseBytes(res: Response | undefined): Promise<number> {
  if (!res) return 0;
  const lenHeader = res.headers.get('content-length');
  if (lenHeader) {
    const parsed = Number(lenHeader);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  try {
    const buf = await res.clone().arrayBuffer();
    return buf.byteLength;
  } catch {
    return 0;
  }
}

/**
 * Inspects browser Cache Storage for previously downloaded optional AI weights.
 * Never accesses IndexedDB user project media.
 */
export async function getAiModelCacheSummary(): Promise<AiModelCacheSummary> {
  if (typeof caches === 'undefined') {
    return { hasCacheApi: false, entryCount: 0, cachedBytes: 0, whisperCached: false };
  }

  let entryCount = 0;
  let cachedBytes = 0;
  let whisperCached = false;

  try {
    const names = await caches.keys();
    for (const name of names) {
      if (name.startsWith('framely-shell-')) continue;
      const isNamedAiCache = AI_CACHE_NAME_RE.test(name);
      const cache = await caches.open(name);
      const reqs = await cache.keys();
      for (const req of reqs) {
        if (!isNamedAiCache && !AI_URL_RE.test(req.url)) continue;
        entryCount += 1;
        if (/whisper/i.test(req.url) || /onnx/i.test(req.url)) {
          whisperCached = true;
        }
        try {
          const res = await cache.match(req);
          const lenHeader = res?.headers.get('content-length');
          if (lenHeader) {
            const parsed = Number(lenHeader);
            if (Number.isFinite(parsed) && parsed > 0) {
              cachedBytes += parsed;
              continue;
            }
          }
          if (res && /framely-(vision|ocr)-models/i.test(name)) {
            cachedBytes += await measureResponseBytes(res);
          }
        } catch {
          // Ignore unreadable responses
        }
      }
    }
  } catch {
    return { hasCacheApi: true, entryCount: 0, cachedBytes: 0, whisperCached: false };
  }

  return { hasCacheApi: true, entryCount, cachedBytes, whisperCached };
}

function requestMatchesModel(modelId: AiModelId, cacheName: string, url: string): boolean {
  switch (modelId) {
    case 'whisper-tiny-en':
      return /whisper-tiny\.en/i.test(url) || url.includes(WHISPER_TINY_EN_REVISION);
    case 'whisper-base':
      return (
        /whisper-base(?![-_a-z])/i.test(url) ||
        /onnx-community\/whisper-base/i.test(url) ||
        url.includes(WHISPER_BASE_REVISION)
      );
    case 'mediapipe-selfie-segmenter':
      return cacheName === SELFIE_SEGMENTER_CACHE_NAME || url === SELFIE_SEGMENTER_MODEL_URL;
    case 'tesseract-eng':
      return (
        cacheName === OCR_MODEL_CACHE_NAME ||
        url === TESSERACT_ENG_WEIGHTS_URL ||
        /@tesseract\.js-data\/eng/i.test(url)
      );
  }
}

export async function inspectLocalAiModels(): Promise<AiModelStatusSnapshot[]> {
  const counts = new Map<AiModelId, { entries: number; bytes: number }>();
  for (const desc of AI_MODEL_REGISTRY) {
    counts.set(desc.id, { entries: 0, bytes: 0 });
  }

  if (typeof caches !== 'undefined') {
    try {
      const names = await caches.keys();
      for (const name of names) {
        if (name.startsWith('framely-shell-')) continue;
        if (!AI_CACHE_NAME_RE.test(name) && name !== 'transformers-cache') continue;
        const cache = await caches.open(name);
        const reqs = await cache.keys();
        for (const req of reqs) {
          for (const desc of AI_MODEL_REGISTRY) {
            if (!requestMatchesModel(desc.id, name, req.url)) continue;
            const slot = counts.get(desc.id)!;
            slot.entries += 1;
            const res = await cache.match(req).catch(() => undefined);
            slot.bytes += await measureResponseBytes(res);
          }
        }
      }
    } catch {
      // Cache inspection unavailable
    }
  }

  return AI_MODEL_REGISTRY.map((descriptor) => {
    const slot = counts.get(descriptor.id)!;
    const isDownloading = inFlightInstalls.has(descriptor.id);
    const partial = hasPartialMarker(descriptor.id);
    const installed = slot.entries > 0 && !partial;
    const state: AiModelInstallState = isDownloading
      ? 'downloading'
      : partial
      ? 'partial'
      : installed
      ? 'installed'
      : 'not-installed';

    return {
      descriptor,
      state,
      entryCount: slot.entries,
      cachedBytes: slot.bytes,
      offlineReady: installed,
      verifiedIntegrity:
        installed && Boolean(descriptor.sha256 || descriptor.sourceUrl || descriptor.pinnedModelId),
    };
  });
}

async function fetchStreamedWithProgress(
  url: string,
  modelId: AiModelId,
  signal: AbortSignal,
  onProgress?: (p: AiModelDownloadProgress) => void
): Promise<{ bytes: Uint8Array; headers: Headers }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Browser is offline. Connect to the internet to download this optional AI model.');
  }

  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error(`Model download failed (HTTP ${res.status}).`);
  }

  const rawLen = res.headers.get('content-length');
  const totalBytes =
    rawLen && Number.isFinite(Number(rawLen)) && Number(rawLen) > 0 ? Number(rawLen) : null;

  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    onProgress?.({
      modelId,
      loadedBytes: buf.byteLength,
      totalBytes: buf.byteLength,
      percent: 100,
      statusText: 'Downloaded',
    });
    return { bytes: buf, headers: res.headers };
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loadedBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loadedBytes += value.byteLength;
      const percent =
        totalBytes && totalBytes > 0 ? Math.min(100, Math.round((loadedBytes / totalBytes) * 100)) : null;
      onProgress?.({
        modelId,
        loadedBytes,
        totalBytes,
        percent,
        statusText:
          percent !== null
            ? `Downloading ${percent}%`
            : `Downloading ${(loadedBytes / (1024 * 1024)).toFixed(1)} MB...`,
      });
    }
  }

  const merged = new Uint8Array(loadedBytes);
  let offset = 0;
  for (const ch of chunks) {
    merged.set(ch, offset);
    offset += ch.byteLength;
  }
  return { bytes: merged, headers: res.headers };
}

export function cancelAiModelDownload(modelId: AiModelId): boolean {
  const ctrl = activeControllers.get(modelId);
  if (!ctrl) return false;
  ctrl.abort();
  return true;
}

/**
 * Installs / preloads a single optional AI model explicitly upon user request.
 * Uses single-flight deduplication so simultaneous requests share the active download,
 * supports cancellation, cleans up partial failures, and handles quota exhaustion clearly.
 */
export async function installAiModel(
  modelId: AiModelId,
  options?: {
    signal?: AbortSignal;
    onProgress?: (p: AiModelDownloadProgress) => void;
  }
): Promise<AiModelStatusSnapshot> {
  const existingFlight = inFlightInstalls.get(modelId);
  if (existingFlight) {
    return existingFlight;
  }

  const descriptor = getAiModelDescriptor(modelId);
  const controller = new AbortController();
  activeControllers.set(modelId, controller);

  if (options?.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', () => controller.abort(), { once: true });
  }

  const work = (async (): Promise<AiModelStatusSnapshot> => {
    setPartialMarker(modelId, true);
    try {
      if (modelId === 'mediapipe-selfie-segmenter' || modelId === 'tesseract-eng') {
        const targetUrl = descriptor.sourceUrl!;
        const cacheName =
          modelId === 'mediapipe-selfie-segmenter' ? SELFIE_SEGMENTER_CACHE_NAME : OCR_MODEL_CACHE_NAME;
        const { bytes } = await fetchStreamedWithProgress(
          targetUrl,
          modelId,
          controller.signal,
          options?.onProgress
        );

        if (bytes.byteLength === 0) {
          throw new Error(`Downloaded ${descriptor.name} payload was empty.`);
        }

        if (descriptor.sha256) {
          const actualHash = await sha256Hex(bytes);
          if (actualHash && actualHash !== descriptor.sha256) {
            throw new Error(
              `${descriptor.name} integrity check failed (SHA-256 mismatch). Aborted caching.`
            );
          }
        }

        if (typeof caches !== 'undefined') {
          try {
            const cache = await caches.open(cacheName);
            const copy = new Uint8Array(bytes.byteLength);
            copy.set(bytes);
            await cache.put(
              targetUrl,
              new Response(copy.buffer, {
                status: 200,
                headers: {
                  'Content-Type':
                    modelId === 'tesseract-eng' ? 'application/gzip' : 'application/octet-stream',
                  'Content-Length': String(bytes.byteLength),
                },
              })
            );
          } catch (cacheErr) {
            if (isQuotaExceededError(cacheErr)) {
              throw new StorageQuotaError(
                'Not enough local browser storage quota to save this AI model. Remove unused models or exports first.'
              );
            }
            throw cacheErr;
          }
        }

        setPartialMarker(modelId, false);
        const list = await inspectLocalAiModels();
        return list.find((s) => s.descriptor.id === modelId)!;
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error('Browser is offline. Connect to download Whisper speech weights.');
      }

      await new Promise<void>((resolve, reject) => {
        const worker = new Worker(new URL('../../workers/whisperWorker.ts', import.meta.url), {
          type: 'module',
        });

        const cleanup = () => {
          worker.terminate();
        };

        const onAbort = () => {
          cleanup();
          reject(new DOMException('Model download cancelled', 'AbortError'));
        };

        if (controller.signal.aborted) {
          onAbort();
          return;
        }
        controller.signal.addEventListener('abort', onAbort, { once: true });

        worker.onmessage = (ev) => {
          const d = ev.data as {
            type?: string;
            status?: string;
            percent?: number;
            file?: string;
            error?: string;
          };
          if (d.type === 'STATUS') {
            options?.onProgress?.({
              modelId,
              loadedBytes: 0,
              totalBytes: descriptor.approxDownloadBytes,
              percent: null,
              statusText: d.status || 'Initializing Whisper...',
            });
          } else if (d.type === 'PROGRESS') {
            const pct = typeof d.percent === 'number' && Number.isFinite(d.percent) ? d.percent : null;
            options?.onProgress?.({
              modelId,
              loadedBytes: pct !== null ? Math.round((pct / 100) * descriptor.approxDownloadBytes) : 0,
              totalBytes: pct !== null ? descriptor.approxDownloadBytes : null,
              percent: pct,
              statusText: d.file ? `Downloading ${d.file}` : 'Downloading weights...',
            });
          } else if (d.type === 'PRELOAD_DONE') {
            controller.signal.removeEventListener('abort', onAbort);
            cleanup();
            resolve();
          } else if (d.type === 'ERROR') {
            controller.signal.removeEventListener('abort', onAbort);
            cleanup();
            reject(new Error(d.error || 'Whisper preload failed.'));
          }
        };

        worker.onerror = (err) => {
          controller.signal.removeEventListener('abort', onAbort);
          cleanup();
          reject(new Error(err.message || 'Whisper worker error during model download.'));
        };

        worker.postMessage({
          type: 'PRELOAD',
          modelId: descriptor.pinnedModelId,
        });
      });

      setPartialMarker(modelId, false);
      const list = await inspectLocalAiModels();
      return list.find((s) => s.descriptor.id === modelId)!;
    } catch (err) {
      await removeAiModel(modelId).catch(() => {});
      setPartialMarker(modelId, false);
      if (isQuotaExceededError(err)) {
        throw new StorageQuotaError(
          'Storage quota exhausted while caching AI model weights. Clear older projects or models and retry.'
        );
      }
      throw err;
    } finally {
      activeControllers.delete(modelId);
      inFlightInstalls.delete(modelId);
    }
  })();

  inFlightInstalls.set(modelId, work);
  return work;
}

/**
 * Deletes only the cached files for the selected AI model, leaving user projects,
 * IndexedDB recordings, and the offline app-shell cache untouched.
 */
export async function removeAiModel(modelId: AiModelId): Promise<{ removedEntries: number }> {
  setPartialMarker(modelId, false);
  if (typeof caches === 'undefined') return { removedEntries: 0 };

  let removedEntries = 0;
  try {
    const names = await caches.keys();
    for (const name of names) {
      if (name.startsWith('framely-shell-')) continue;
      if (!AI_CACHE_NAME_RE.test(name) && name !== 'transformers-cache') continue;
      const cache = await caches.open(name);
      const reqs = await cache.keys();
      for (const req of reqs) {
        if (requestMatchesModel(modelId, name, req.url)) {
          const deleted = await cache.delete(req);
          if (deleted) removedEntries += 1;
        }
      }
    }
  } catch {
    return { removedEntries };
  }
  if (modelId === 'tesseract-eng' && typeof indexedDB !== 'undefined') {
    try {
      await new Promise<void>((resolve) => {
        const req = indexedDB.deleteDatabase('keyval-store');
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
      });
    } catch {
      // Ignore restricted IDB access
    }
  }
  return { removedEntries };
}

/**
 * Safely deletes cached optional AI model weights from Cache Storage without touching
 * user recordings, IndexedDB projects, or the offline app-shell cache.
 */
export async function clearAiModelCache(): Promise<number> {
  for (const desc of AI_MODEL_REGISTRY) {
    setPartialMarker(desc.id, false);
  }
  if (typeof caches === 'undefined') return 0;
  let removed = 0;
  try {
    const names = await caches.keys();
    for (const name of names) {
      if (name.startsWith('framely-shell-')) continue;
      if (AI_CACHE_NAME_RE.test(name)) {
        const cache = await caches.open(name);
        const reqs = await cache.keys();
        removed += reqs.length;
        await caches.delete(name);
        continue;
      }
      const cache = await caches.open(name);
      const reqs = await cache.keys();
      for (const req of reqs) {
        if (AI_URL_RE.test(req.url)) {
          await cache.delete(req);
          removed += 1;
        }
      }
    }
  } catch {
    return removed;
  }
  return removed;
}
