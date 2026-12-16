/**
 * Cross-tab coordination for active recording sessions and local data changes.
 * Uses Web Locks (`navigator.locks`) for instant crash detection plus `localStorage`
 * heartbeats and `BroadcastChannel` notifications so a second open tab cannot
 * treat an actively recording session as crashed/orphaned.
 */

const ACTIVE_RECORDINGS_KEY = 'framely_active_recording_sessions_v1';
const LOCK_NAME_PREFIX = 'framely_recording_';
const SYNC_CHANNEL_NAME = 'framely_data_sync_v1';
const HEARTBEAT_INTERVAL_MS = 2000;
const HEARTBEAT_TTL_MS = 8000;

export type DataSyncEventType = 'session-changed' | 'projects-changed';

interface ActiveRecordingEntry {
  sessionId: string;
  tabId: string;
  updatedAt: number;
  lockBacked: boolean;
}

const TAB_ID = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

function readHeartbeatMap(): Record<string, ActiveRecordingEntry> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(ACTIVE_RECORDINGS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, ActiveRecordingEntry>;
  } catch {
    return {};
  }
}

function writeHeartbeatMap(map: Record<string, ActiveRecordingEntry>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (Object.keys(map).length === 0) {
      window.localStorage.removeItem(ACTIVE_RECORDINGS_KEY);
    } else {
      window.localStorage.setItem(ACTIVE_RECORDINGS_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore storage restriction errors in private browsing
  }
}

function upsertHeartbeat(sessionId: string, lockBacked: boolean): void {
  const map = readHeartbeatMap();
  const prev = map[sessionId];
  map[sessionId] = {
    sessionId,
    tabId: TAB_ID,
    updatedAt: Date.now(),
    lockBacked: lockBacked || Boolean(prev?.lockBacked),
  };
  writeHeartbeatMap(map);
}

function removeHeartbeat(sessionId: string): void {
  const map = readHeartbeatMap();
  if (sessionId in map) {
    delete map[sessionId];
    writeHeartbeatMap(map);
  }
}

export function notifyDataSync(type: DataSyncEventType): void {
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
      ch.postMessage({ type, tabId: TAB_ID, at: Date.now() });
      ch.close();
    } catch {
      // Ignore closed/blocked BroadcastChannel
    }
  }
}

export function subscribeDataSync(onEvent: (type: DataSyncEventType) => void): () => void {
  let channel: BroadcastChannel | null = null;
  let heartbeatExpiry: ReturnType<typeof setTimeout> | undefined;

  function scheduleHeartbeatExpiry() {
    clearTimeout(heartbeatExpiry);
    const now = Date.now();
    const expirations = Object.values(readHeartbeatMap())
      .map(({ updatedAt }) => updatedAt + HEARTBEAT_TTL_MS)
      .filter((expiresAt) => expiresAt > now);
    if (!expirations.length) return;
    heartbeatExpiry = setTimeout(() => {
      // A crashed document cannot send its final notification. Recheck the
      // surviving chunks after its heartbeat should have expired.
      onEvent('session-changed');
      scheduleHeartbeatExpiry();
    }, Math.min(...expirations) - now + 1);
  }

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      channel.onmessage = (ev) => {
        const type = ev.data?.type as DataSyncEventType | undefined;
        if (type === 'session-changed' || type === 'projects-changed') {
          onEvent(type);
          if (type === 'session-changed') scheduleHeartbeatExpiry();
        }
      };
    } catch {
      channel = null;
    }
  }

  const onStorage = (ev: StorageEvent) => {
    if (ev.key === ACTIVE_RECORDINGS_KEY) {
      onEvent('session-changed');
      scheduleHeartbeatExpiry();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
    scheduleHeartbeatExpiry();
  }

  return () => {
    clearTimeout(heartbeatExpiry);
    if (channel) {
      try {
        channel.close();
      } catch {
        // Ignore close errors
      }
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

export interface RecordingSessionLock {
  release: () => void;
}

const localActiveSessionIds = new Set<string>();

/**
 * Marks `sessionId` as actively recording in this tab, holds an exclusive Web Lock
 * (automatically released by the browser if this tab crashes), and broadcasts updates.
 */
export function acquireRecordingSessionLock(sessionId: string): RecordingSessionLock {
  localActiveSessionIds.add(sessionId);
  upsertHeartbeat(sessionId, false);
  notifyDataSync('session-changed');

  let released = false;
  let resolveLockHold: (() => void) | null = null;

  const timer = setInterval(() => {
    if (!released) {
      upsertHeartbeat(sessionId, false);
    }
  }, HEARTBEAT_INTERVAL_MS);

  const onPageHide = () => {
    release();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', onPageHide);
  }

  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    void navigator.locks
      .request(`${LOCK_NAME_PREFIX}${sessionId}`, () => {
        if (released) return;
        upsertHeartbeat(sessionId, true);
        notifyDataSync('session-changed');
        return new Promise<void>((resolve) => {
          resolveLockHold = resolve;
        });
      })
      .catch(() => {
        // Fallback silently to localStorage heartbeat
      });
  }

  function release(): void {
    if (released) return;
    released = true;
    clearInterval(timer);
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', onPageHide);
    }
    localActiveSessionIds.delete(sessionId);
    removeHeartbeat(sessionId);
    if (resolveLockHold) {
      resolveLockHold();
      resolveLockHold = null;
    }
    notifyDataSync('session-changed');
  }

  return { release };
}

/**
 * Returns true if `sessionId` is currently locked by this tab or another live tab.
 * Automatically clears stale entries from crashed tabs.
 */
export async function isRecordingSessionActive(sessionId: string): Promise<boolean> {
  if (localActiveSessionIds.has(sessionId)) {
    return true;
  }

  const lockName = `${LOCK_NAME_PREFIX}${sessionId}`;
  let hasLocksApi = false;
  if (typeof navigator !== 'undefined' && typeof navigator.locks?.query === 'function') {
    hasLocksApi = true;
    try {
      const snapshot = await navigator.locks.query();
      if (snapshot.held?.some((lock) => lock.name === lockName)) {
        return true;
      }
    } catch {
      hasLocksApi = false;
    }
  }

  const map = readHeartbeatMap();
  const entry = map[sessionId];
  if (!entry) return false;

  // If the owning tab held a Web Lock and that lock is no longer held, the tab crashed cleanly.
  if (hasLocksApi && entry.lockBacked) {
    removeHeartbeat(sessionId);
    return false;
  }

  if (Date.now() - entry.updatedAt < HEARTBEAT_TTL_MS) {
    return true;
  }

  removeHeartbeat(sessionId);
  return false;
}

/**
 * Checks whether ANY Framely tab currently holds an active recording or OPFS export lock.
 * Used by Service Worker update lifecycle guards so one tab cannot activate SKIP_WAITING
 * while another tab is recording or streaming an export.
 */
export async function hasAnyActiveCrossTabOperation(): Promise<{
  recording: boolean;
  exporting: boolean;
}> {
  if (localActiveSessionIds.size > 0) {
    return { recording: true, exporting: false };
  }

  let recording = false;
  let exporting = false;

  if (typeof navigator !== 'undefined' && typeof navigator.locks?.query === 'function') {
    try {
      const snapshot = await navigator.locks.query();
      for (const lock of snapshot.held ?? []) {
        if (lock.name?.startsWith(LOCK_NAME_PREFIX)) recording = true;
        if (lock.name?.startsWith('framely_opfs_')) exporting = true;
      }
      if (recording || exporting) {
        return { recording, exporting };
      }
    } catch {
      // Fall through to heartbeat check
    }
  }

  const map = readHeartbeatMap();
  const now = Date.now();
  for (const entry of Object.values(map)) {
    if (!entry.lockBacked && now - entry.updatedAt < HEARTBEAT_TTL_MS) {
      recording = true;
      break;
    }
  }

  return { recording, exporting };
}
