/**
 * Background-tab-proof pacing clock backed by a tiny inline Web Worker
 * (so Chrome/Edge do not throttle exports to 1Hz when backgrounded)
 * plus a safe Screen Wake Lock helper for active recordings & long exports.
 */

export interface BackgroundClock {
  waitMs: (ms: number) => Promise<void>;
  yieldTick: () => Promise<void>;
  dispose: () => void;
}

export function createBackgroundClock(): BackgroundClock {
  let worker: Worker | null = null;
  let blobUrl: string | null = null;
  let nextId = 1;
  const pending = new Map<number, () => void>();

  if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined') {
    try {
      const code = `self.onmessage=(e)=>{setTimeout(()=>self.postMessage(e.data.id),e.data.ms);};`;
      const blob = new Blob([code], { type: 'application/javascript' });
      blobUrl = URL.createObjectURL(blob);
      worker = new Worker(blobUrl);
      worker.onmessage = (e) => {
        const cb = pending.get(e.data);
        if (cb) {
          pending.delete(e.data);
          cb();
        }
      };
      worker.onerror = () => {
        pending.forEach((cb) => cb());
        pending.clear();
      };
    } catch {
      worker = null;
    }
  }

  const waitMs = (ms: number) =>
    new Promise<void>((resolve) => {
      if (worker) {
        const id = nextId++;
        pending.set(id, resolve);
        worker.postMessage({ id, ms: Math.max(0, ms) });
        return;
      }
      setTimeout(resolve, Math.max(0, ms));
    });

  const yieldTick = () => {
    if (worker) return waitMs(0);
    if (typeof MessageChannel !== 'undefined') {
      return new Promise<void>((resolve) => {
        const ch = new MessageChannel();
        ch.port1.onmessage = () => resolve();
        ch.port2.postMessage(null);
      });
    }
    return new Promise<void>((resolve) => setTimeout(resolve, 0));
  };

  const dispose = () => {
    pending.forEach((cb) => cb());
    pending.clear();
    if (worker) {
      worker.terminate();
      worker = null;
    }
    if (blobUrl) {
      URL.revokeObjectURL(blobUrl);
      blobUrl = null;
    }
  };

  return { waitMs, yieldTick, dispose };
}

export async function acquireScreenWakeLock(): Promise<{ release: () => Promise<void> }> {
  try {
    const wl = (navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    }).wakeLock;
    if (!wl) return { release: async () => {} };
    const sentinel = await wl.request('screen');
    return {
      release: async () => {
        try {
          await sentinel.release();
        } catch {
          // Ignore already-released wake lock
        }
      },
    };
  } catch {
    return { release: async () => {} };
  }
}
