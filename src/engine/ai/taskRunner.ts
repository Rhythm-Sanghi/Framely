import { useProjectStore } from '../../store/useProjectStore';
import { isQuotaExceededError } from '../storage/storagePersistence';

export type LocalAiErrorKind =
  | 'cancelled'
  | 'offline'
  | 'quota'
  | 'integrity'
  | 'unsupported'
  | 'stale'
  | 'runtime';

export class LocalAiTaskError extends Error {
  readonly kind: LocalAiErrorKind;
  constructor(kind: LocalAiErrorKind, message: string) {
    super(message);
    this.name = 'LocalAiTaskError';
    this.kind = kind;
  }
}

export function classifyLocalAiError(err: unknown): {
  kind: LocalAiErrorKind;
  message: string;
} {
  if (err instanceof LocalAiTaskError) {
    return { kind: err.kind, message: err.message };
  }
  if (err instanceof DOMException && err.name === 'AbortError') {
    return { kind: 'cancelled', message: 'Task cancelled.' };
  }
  if (isQuotaExceededError(err)) {
    return {
      kind: 'quota',
      message:
        err instanceof Error && err.message
          ? err.message
          : 'Browser storage quota full. Clear unused models or export projects to free space.',
    };
  }
  const msg = err instanceof Error ? err.message : String(err || 'Local AI task failed.');
  if (/integrity|sha-256|mismatch/i.test(msg)) {
    return { kind: 'integrity', message: msg };
  }
  if (/offline|network|failed to fetch/i.test(msg) || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return { kind: 'offline', message: msg };
  }
  if (/unsupported|unavailable/i.test(msg)) {
    return { kind: 'unsupported', message: msg };
  }
  return { kind: 'runtime', message: msg };
}

export interface LocalAiTaskContext {
  signal: AbortSignal;
  isStale: () => boolean;
  setProgress: (percent: number | null, statusText?: string) => void;
}

export interface LocalAiTaskHandle<T> {
  id: string;
  promise: Promise<T>;
  cancel: () => void;
}

let activeTaskTail: Promise<unknown> = Promise.resolve();
let activeTaskAbort: AbortController | null = null;
let taskSeq = 0;

/**
 * Runs an explicit user-triggered local intelligence task sequentially (preventing
 * multiple heavy ONNX / WASM inference passes from competing for laptop RAM/CPU),
 * tracks `busyOperations.ai` reliably via try/finally, and guards against stale
 * project switches before applying results.
 */
export function startLocalAiTask<T>(options: {
  label: string;
  projectId: string | null;
  projectUpdatedAt?: number | null;
  onProgress?: (percent: number | null, statusText?: string) => void;
  run: (ctx: LocalAiTaskContext) => Promise<T>;
}): LocalAiTaskHandle<T> {
  const id = `ai_task_${++taskSeq}`;
  const controller = new AbortController();

  const isStale = () => {
    if (!options.projectId) return false;
    const cur = useProjectStore.getState().project;
    if (!cur || cur.id !== options.projectId) return true;
    return false;
  };

  const execute = async (): Promise<T> => {
    if (controller.signal.aborted) {
      throw new LocalAiTaskError('cancelled', `${options.label} cancelled.`);
    }
    if (isStale()) {
      throw new LocalAiTaskError('stale', `${options.label} discarded because active project changed.`);
    }

    activeTaskAbort = controller;
    useProjectStore.getState().beginBusyOperation('ai');
    try {
      const result = await options.run({
        signal: controller.signal,
        isStale,
        setProgress: (percent, statusText) => {
          if (!controller.signal.aborted && !isStale()) {
            options.onProgress?.(percent, statusText);
          }
        },
      });
      if (controller.signal.aborted) {
        throw new LocalAiTaskError('cancelled', `${options.label} cancelled.`);
      }
      if (isStale()) {
        throw new LocalAiTaskError('stale', `${options.label} discarded because active project changed.`);
      }
      return result;
    } finally {
      if (activeTaskAbort === controller) {
        activeTaskAbort = null;
      }
      useProjectStore.getState().endBusyOperation('ai');
    }
  };

  const chained = activeTaskTail.then(execute, execute);
  activeTaskTail = chained.catch(() => {});

  return {
    id,
    promise: chained,
    cancel: () => controller.abort(),
  };
}

export function cancelActiveLocalAiTask(): void {
  activeTaskAbort?.abort();
}
