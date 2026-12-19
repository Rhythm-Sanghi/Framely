export type StoragePersistenceStatus = 'persistent' | 'best-effort' | 'unsupported';

const PERSIST_REQUESTED_KEY = 'framely_storage_persist_requested_v1';
let sessionPersistRequested = false;

export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string; inner?: unknown };
  if (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    (typeof e.message === 'string' && /quota|storage.*full/i.test(e.message))
  ) {
    return true;
  }
  return e.inner ? isQuotaExceededError(e.inner) : false;
}

export class StorageQuotaError extends Error {
  constructor(
    message = 'Browser storage quota is full. Export a .framely archive or remove unused items in Manage local cache to free space.'
  ) {
    super(message);
    this.name = 'StorageQuotaError';
  }
}

export async function getStoragePersistenceStatus(): Promise<StoragePersistenceStatus> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persisted) {
    return 'unsupported';
  }
  try {
    const persisted = await navigator.storage.persisted();
    return persisted ? 'persistent' : 'best-effort';
  } catch {
    return 'unsupported';
  }
}

/**
 * Requests browser persistent storage at a user-driven save/capture boundary.
 * Never spams repeated calls across page loads unless explicitly requested by user action.
 */
export async function requestPersistentStorageOnce(options?: {
  force?: boolean;
}): Promise<{ status: StoragePersistenceStatus; requested: boolean }> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persisted) {
    return { status: 'unsupported', requested: false };
  }

  const current = await getStoragePersistenceStatus();
  if (current === 'persistent') {
    return { status: 'persistent', requested: false };
  }

  let alreadyAttempted = sessionPersistRequested;
  if (!alreadyAttempted) {
    try {
      if (typeof localStorage !== 'undefined') {
        alreadyAttempted = localStorage.getItem(PERSIST_REQUESTED_KEY) === '1';
      }
    } catch {
      // Ignore restricted storage access
    }
  }

  if (!options?.force && alreadyAttempted) {
    return { status: current, requested: false };
  }

  if (typeof navigator.storage.persist !== 'function') {
    return { status: 'unsupported', requested: false };
  }

  sessionPersistRequested = true;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PERSIST_REQUESTED_KEY, '1');
    }
  } catch {
    // Ignore restricted storage access
  }

  try {
    const granted = await navigator.storage.persist();
    return { status: granted ? 'persistent' : 'best-effort', requested: true };
  } catch {
    return { status: current, requested: true };
  }
}

export function describeStoragePersistence(status: StoragePersistenceStatus): string {
  switch (status) {
    case 'persistent':
      return 'Persistent storage is granted; the browser prioritizes keeping local projects during routine cleanup, though manual site-data clearing still removes them.';
    case 'best-effort':
      return 'Best-effort storage; the browser may evict site data under heavy disk pressure.';
    case 'unsupported':
      return 'Persistence API unavailable in this browser; treat local IndexedDB projects as temporary and export .framely backups.';
  }
}
