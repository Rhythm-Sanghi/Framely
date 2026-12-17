export interface LocalAiCapabilities {
  checkedAt: number;
  wasm: boolean;
  wasmSimd: boolean;
  webWorkers: boolean;
  webGpu: boolean;
  webAudio: boolean;
  cacheStorage: boolean;
  indexedDb: boolean;
  crossOriginIsolated: boolean;
  online: boolean;
  hardwareConcurrency: number | null;
  /** Advisory hint exposed by Chromium-based browsers only; never relied on alone. */
  deviceMemoryGb: number | null;
  storageUsageBytes: number | null;
  storageQuotaBytes: number | null;
  storageAvailableBytes: number | null;
  speechBackend: 'webgpu' | 'wasm' | 'unavailable';
  visionBackend: 'webgpu-or-webgl' | 'wasm-cpu' | 'unavailable';
  ocrBackend: 'wasm' | 'unavailable';
  /** Experimental browser-native translation API check (non-mandatory; deferred locally). */
  experimentalBrowserTranslator: boolean;
}

// Minimal valid WASM module containing a v128.const SIMD opcode to probe real SIMD support
// without inferring capabilities from navigator.userAgent.
const WASM_SIMD_PROBE = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, // magic \0asm
  0x01, 0x00, 0x00, 0x00, // version 1
  0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7b, // type () -> v128
  0x03, 0x02, 0x01, 0x00, // func 0: type 0
  0x0a, 0x16, 0x01, 0x14, 0x00, // code 1 func
  0xfd, 0x0c, // v128.const
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0x0b, // end
]);

export function detectWasmSimdSupport(): boolean {
  try {
    if (typeof WebAssembly !== 'object' || typeof WebAssembly.validate !== 'function') {
      return false;
    }
    return WebAssembly.validate(WASM_SIMD_PROBE);
  } catch {
    return false;
  }
}

export function detectWebGlSupport(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

let cachedGpuResult: boolean | null = null;

export async function detectWebGpuAdapterSupport(forceRefresh = false): Promise<boolean> {
  if (cachedGpuResult !== null && !forceRefresh) return cachedGpuResult;
  try {
    const gpu = (
      navigator as unknown as {
        gpu?: {
          requestAdapter?: () => Promise<{
            isFallbackAdapter?: boolean;
            info?: { isFallbackAdapter?: boolean };
          } | null>;
        };
      }
    ).gpu;
    if (!gpu || typeof gpu.requestAdapter !== 'function') {
      cachedGpuResult = false;
      return false;
    }
    const adapter = await gpu.requestAdapter();
    const isFallback = Boolean(adapter?.isFallbackAdapter || adapter?.info?.isFallbackAdapter);
    cachedGpuResult = Boolean(adapter && !isFallback);
    return cachedGpuResult;
  } catch {
    cachedGpuResult = false;
    return false;
  }
}

export async function detectAiCapabilities(options?: {
  forceRefresh?: boolean;
}): Promise<LocalAiCapabilities> {
  const wasm = typeof WebAssembly === 'object';
  const wasmSimd = wasm ? detectWasmSimdSupport() : false;
  const webWorkers = typeof Worker === 'function';
  const webAudio =
    typeof AudioContext === 'function' ||
    typeof (globalThis as unknown as { OfflineAudioContext?: unknown }).OfflineAudioContext === 'function';
  const cacheStorage = typeof caches !== 'undefined';
  const indexedDb = typeof indexedDB !== 'undefined';
  const crossOriginIsolated = Boolean(
    typeof self !== 'undefined' && (self as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated
  );
  const online = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
  const hardwareConcurrency =
    typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
      ? navigator.hardwareConcurrency
      : null;
  const rawDevMem =
    typeof navigator !== 'undefined'
      ? (navigator as unknown as { deviceMemory?: number }).deviceMemory
      : undefined;
  const deviceMemoryGb =
    typeof rawDevMem === 'number' && Number.isFinite(rawDevMem) ? rawDevMem : null;

  const [webGpu, storageEst] = await Promise.all([
    detectWebGpuAdapterSupport(options?.forceRefresh),
    typeof navigator !== 'undefined' && navigator.storage?.estimate
      ? navigator.storage.estimate().catch(() => null)
      : Promise.resolve(null),
  ]);

  const storageUsageBytes =
    storageEst && typeof storageEst.usage === 'number' ? storageEst.usage : null;
  const storageQuotaBytes =
    storageEst && typeof storageEst.quota === 'number' ? storageEst.quota : null;
  const storageAvailableBytes =
    storageUsageBytes !== null && storageQuotaBytes !== null
      ? Math.max(0, storageQuotaBytes - storageUsageBytes)
      : null;

  const webGl = detectWebGlSupport();
  const speechBackend: LocalAiCapabilities['speechBackend'] =
    wasm && webWorkers ? (webGpu ? 'webgpu' : 'wasm') : 'unavailable';
  const visionBackend: LocalAiCapabilities['visionBackend'] = !wasm
    ? 'unavailable'
    : webGpu || webGl
    ? 'webgpu-or-webgl'
    : 'wasm-cpu';
  const ocrBackend: LocalAiCapabilities['ocrBackend'] = wasm && webWorkers ? 'wasm' : 'unavailable';

  const g = globalThis as unknown as { Translator?: unknown; translation?: unknown };
  const experimentalBrowserTranslator = Boolean(g.Translator || g.translation);

  return {
    checkedAt: Date.now(),
    wasm,
    wasmSimd,
    webWorkers,
    webGpu,
    webAudio,
    cacheStorage,
    indexedDb,
    crossOriginIsolated,
    online,
    hardwareConcurrency,
    deviceMemoryGb,
    storageUsageBytes,
    storageQuotaBytes,
    storageAvailableBytes,
    speechBackend,
    visionBackend,
    ocrBackend,
    experimentalBrowserTranslator,
  };
}
