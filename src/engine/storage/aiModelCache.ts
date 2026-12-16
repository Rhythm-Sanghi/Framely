export interface AiModelCacheSummary {
  hasCacheApi: boolean;
  entryCount: number;
  cachedBytes: number;
  whisperCached: boolean;
}

const AI_CACHE_NAME_RE = /transformers|whisper|mediapipe|vision|tesseract|onnx/i;
const AI_URL_RE = /(huggingface\.co|cdn\.jsdelivr\.net|storage\.googleapis\.com)/i;

/**
 * Inspects browser Cache Storage for previously downloaded optional AI weights
 * (e.g., HuggingFace Transformers Whisper ONNX weights). Never accesses IndexedDB user media.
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
        } catch {
          // Ignore opaque/unreadable headers
        }
      }
    }
  } catch {
    return { hasCacheApi: true, entryCount: 0, cachedBytes: 0, whisperCached: false };
  }

  return { hasCacheApi: true, entryCount, cachedBytes, whisperCached };
}

/**
 * Safely deletes cached optional AI model weights from Cache Storage without touching
 * user recordings, IndexedDB projects, or the offline app-shell cache.
 */
export async function clearAiModelCache(): Promise<number> {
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
