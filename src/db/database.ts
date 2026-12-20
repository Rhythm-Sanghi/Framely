import Dexie, { type Table } from 'dexie';
import {
  collectProjectBlobIds,
  ensureProjectDefaults,
  type BrandPreset,
  type Project,
} from '../types/project';
import {
  hasAnyActiveCrossTabOperation,
  isRecordingSessionActive,
  notifyDataSync,
} from './recordingSessionLocks';
import { isQuotaExceededError, StorageQuotaError } from '../engine/storage/storagePersistence';

export interface MediaBlobRecord {
  id: string;
  blob: Blob;
  dataBuffer?: ArrayBuffer;
  mimeType: string;
  createdAt: number;
}

function isBlobSerializationError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const msg = String((err as { message?: string }).message ?? err);
  if (/preparing Blob|Blob\/File data|DataCloneError/i.test(msg)) return true;
  const failures = (err as { failures?: unknown[] }).failures;
  return Array.isArray(failures) && failures.some((f) => isBlobSerializationError(f));
}

async function serializeMediaForFallback(records: MediaBlobRecord[]): Promise<MediaBlobRecord[]> {
  return Promise.all(
    records.map(async (r) => ({
      id: r.id,
      blob: undefined as unknown as Blob,
      dataBuffer: r.dataBuffer ?? (await r.blob.arrayBuffer()),
      mimeType: r.mimeType,
      createdAt: r.createdAt,
    }))
  );
}

function normalizeLoadedMediaRecord(rec: MediaBlobRecord | undefined): MediaBlobRecord | undefined {
  if (!rec) return undefined;
  if (rec.blob instanceof Blob) return rec;
  if (rec.dataBuffer) {
    return {
      ...rec,
      blob: new Blob([rec.dataBuffer], { type: rec.mimeType || 'application/octet-stream' }),
    };
  }
  return rec;
}

export interface RecordingChunkRecord {
  id?: number;
  sessionId: string;
  track: 'screen' | 'webcam' | 'audio';
  index: number;
  blob: Blob;
  dataBuffer?: ArrayBuffer;
  mimeType?: string;
  timestamp: number;
}

class ScreenStudioDatabase extends Dexie {
  projects!: Table<Project, string>;
  mediaBlobs!: Table<MediaBlobRecord, string>;
  recordingChunks!: Table<RecordingChunkRecord, number>;
  brandPresets!: Table<BrandPreset, string>;

  constructor() {
    super('ScreenStudioWebDB');
    this.version(1).stores({
      projects: 'id, updatedAt, createdAt',
      mediaBlobs: 'id, createdAt',
      recordingChunks: '++id, [sessionId+track], sessionId',
    });
    this.version(2).stores({
      projects: 'id, updatedAt, createdAt',
      mediaBlobs: 'id, createdAt',
      recordingChunks: '++id, [sessionId+track], sessionId',
      brandPresets: 'id, createdAt',
    });
    this.version(3).stores({
      projects: 'id, updatedAt, createdAt, pinned',
      mediaBlobs: 'id, createdAt',
      recordingChunks: '++id, [sessionId+track], sessionId',
      brandPresets: 'id, createdAt',
    });
    this.on('blocked', () => {
      dbBlockedFlag = true;
      dbBlockedListeners.forEach((fn) => fn(true));
    });
  }
}

let dbBlockedFlag = false;
const dbBlockedListeners = new Set<(blocked: boolean) => void>();

export function subscribeDbUpgradeBlocked(fn: (blocked: boolean) => void): () => void {
  dbBlockedListeners.add(fn);
  fn(dbBlockedFlag);
  return () => {
    dbBlockedListeners.delete(fn);
  };
}

export const db = new ScreenStudioDatabase();
let demoMedia: Map<string, MediaBlobRecord> | null = null;

export function openDemoMedia(records: MediaBlobRecord[]): void {
  demoMedia = new Map(records.map((record) => [record.id, record]));
}

export function discardDemoMedia(): void {
  demoMedia = null;
}

export async function keepDemoMediaAndProject(project: Project): Promise<number> {
  const records = demoMedia;
  if (!records) throw new Error('The demo is no longer open.');

  let savedTs = project.updatedAt;
  try {
    await db.transaction('rw', db.projects, db.mediaBlobs, async () => {
      savedTs = await putProject(project);
      // Include any media the user added while the first writes were in flight.
      let savedCount = 0;
      while (savedCount !== records.size) {
        savedCount = records.size;
        await db.mediaBlobs.bulkPut([...records.values()]);
      }
    });
  } catch (err) {
    if (!isBlobSerializationError(err)) throw err;
    const serialized = await serializeMediaForFallback([...records.values()]);
    await db.transaction('rw', db.projects, db.mediaBlobs, async () => {
      savedTs = await putProject(project);
      await db.mediaBlobs.bulkPut(serialized);
    });
  }
  if (demoMedia === records) demoMedia = null;
  notifyDataSync('projects-changed');
  return savedTs;
}

export async function saveBrandPreset(preset: BrandPreset): Promise<void> {
  await db.brandPresets.put(preset);
}

export async function listBrandPresets(): Promise<BrandPreset[]> {
  return db.brandPresets.orderBy('createdAt').reverse().toArray();
}

export async function deleteBrandPreset(id: string): Promise<void> {
  await db.brandPresets.delete(id);
}

let lastMonotonicProjectTs = 0;

async function putProject(project: Project, existingUpdatedAt?: number): Promise<number> {
  const now = Date.now();
  lastMonotonicProjectTs = Math.max(now, lastMonotonicProjectTs + 1, (existingUpdatedAt ?? 0) + 1);
  project.updatedAt = lastMonotonicProjectTs;
  await db.projects.put({
    ...project,
    updatedAt: lastMonotonicProjectTs,
  });
  return lastMonotonicProjectTs;
}

export type SaveProjectCheckedResult =
  | { ok: true; updatedAt: number }
  | { ok: false; reason: 'conflict' | 'deleted-remotely'; remoteProject?: Project };

export async function saveProjectChecked(
  project: Project,
  options?: { expectedUpdatedAt?: number; forceOverwrite?: boolean }
): Promise<SaveProjectCheckedResult> {
  let result: SaveProjectCheckedResult = { ok: true, updatedAt: project.updatedAt };
  try {
    await db.transaction('rw', db.projects, async () => {
      const existing = await db.projects.get(project.id);
      if (!options?.forceOverwrite && options?.expectedUpdatedAt !== undefined) {
        if (!existing) {
          result = { ok: false, reason: 'deleted-remotely' };
          return;
        }
        if (existing.updatedAt > options.expectedUpdatedAt) {
          result = { ok: false, reason: 'conflict', remoteProject: existing };
          return;
        }
      }
      const nextTs = await putProject(project, existing?.updatedAt);
      result = { ok: true, updatedAt: nextTs };
    });
  } catch (err) {
    if (isQuotaExceededError(err)) throw new StorageQuotaError();
    throw err;
  }
  if (result.ok) {
    notifyDataSync('projects-changed');
  }
  return result;
}

export async function saveProject(project: Project): Promise<number> {
  const res = await saveProjectChecked(project, { forceOverwrite: true });
  if (!res.ok) {
    throw new Error('Failed to save project.');
  }
  return res.updatedAt;
}

export async function saveImportedArchiveTransaction(
  project: Project,
  mediaRecords: MediaBlobRecord[]
): Promise<number> {
  return saveProjectWithMedia(project, mediaRecords);
}

// Consume a recording only in the transaction that makes its project usable.
// If quota, a conflicting edit or chunk cleanup aborts, the original remains.
export async function saveRecordingTransaction(
  project: Project,
  media: Omit<MediaBlobRecord, 'createdAt'>[],
  sessionId: string,
  expectedUpdatedAt?: number
): Promise<void> {
  await saveProjectWithMedia(project, media.map(record => ({ ...record, createdAt: Date.now() })),
    { sessionId, expectedUpdatedAt });
}

async function saveProjectWithMedia(
  project: Project,
  mediaRecords: MediaBlobRecord[],
  recording?: { sessionId: string; expectedUpdatedAt?: number }
): Promise<number> {
  let savedTs = project.updatedAt;
  const writeTx = async (recordsToWrite: MediaBlobRecord[]) => {
    const tables = recording ? [db.projects, db.mediaBlobs, db.recordingChunks] : [db.projects, db.mediaBlobs];
    await db.transaction('rw', tables, async () => {
      if (recording) {
        const chunks = db.recordingChunks.where('sessionId').equals(recording.sessionId);
        if (!(await chunks.count())) throw new Error('Recording already saved or discarded. Check Projects.');
        if (recording.expectedUpdatedAt !== undefined) {
          const target = await db.projects.get(project.id);
          if (target?.updatedAt !== recording.expectedUpdatedAt) {
            throw new Error('The target project changed or was deleted. Open this voice note in Studio to save it separately.');
          }
        }
      }
      if (recordsToWrite.length > 0) {
        await db.mediaBlobs.bulkPut(recordsToWrite);
      }
      savedTs = await putProject(project, recording?.expectedUpdatedAt);
      if (recording) await db.recordingChunks.where('sessionId').equals(recording.sessionId).delete();
    });
  };
  try {
    await writeTx(mediaRecords);
  } catch (err) {
    if (isQuotaExceededError(err)) throw new StorageQuotaError();
    if (!isBlobSerializationError(err)) throw err;
    const serialized = await serializeMediaForFallback(mediaRecords);
    try {
      await writeTx(serialized);
    } catch (retryErr) {
      if (isQuotaExceededError(retryErr)) throw new StorageQuotaError();
      throw retryErr;
    }
  }
  notifyDataSync('projects-changed');
  if (recording) notifyDataSync('session-changed');
  return savedTs;
}

export async function loadProject(id: string): Promise<Project | undefined> {
  return db.projects.get(id);
}

export async function listProjects(): Promise<Project[]> {
  return db.projects.orderBy('updatedAt').reverse().toArray();
}

function collectBrandPresetBlobIds(presets: BrandPreset[]): string[] {
  const ids: string[] = [];
  for (const preset of presets) {
    if (preset.canvasStyle?.customImageId) ids.push(preset.canvasStyle.customImageId);
    if (preset.brandWatermark?.logoBlobId) ids.push(preset.brandWatermark.logoBlobId);
  }
  return ids;
}

export async function duplicateProject(source: Project, customTitle?: string): Promise<Project> {
  const now = Date.now();
  const base = ensureProjectDefaults(source);
  const cloned = JSON.parse(JSON.stringify(base)) as Project;
  const nextTitle =
    customTitle?.trim() ||
    (base.title.endsWith(' (Copy)') ? `${base.title} 2` : `${base.title} (Copy)`);

  const duplicate: Project = {
    ...cloned,
    id: `proj_${now}_${Math.random().toString(36).slice(2, 7)}`,
    title: nextTitle,
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
    pinned: false,
  };

  // If duplicating from live Demo session, ensure all referenced demo media blobs exist in IndexedDB.
  const demoRecords: MediaBlobRecord[] = [];
  if (demoMedia) {
    for (const blobId of collectProjectBlobIds(duplicate)) {
      const rec = demoMedia.get(blobId);
      if (rec) demoRecords.push(rec);
    }
  }
  await saveImportedArchiveTransaction(duplicate, demoRecords);
  return duplicate;
}

export async function toggleProjectPinned(projectId: string): Promise<boolean> {
  const existing = await db.projects.get(projectId);
  if (!existing) return false;
  const nextPinned = !existing.pinned;
  await db.projects.put({
    ...existing,
    pinned: nextPinned,
  });
  notifyDataSync('projects-changed');
  return nextPinned;
}

export async function markProjectOpened(projectId: string): Promise<void> {
  const existing = await db.projects.get(projectId);
  if (!existing) return;
  await db.projects.put({
    ...existing,
    lastOpenedAt: Date.now(),
  });
}

export async function countSharedMediaReferences(project: Project): Promise<{
  exclusiveBlobCount: number;
  sharedBlobCount: number;
  exclusiveBytes: number;
}> {
  const targetIds = collectProjectBlobIds(project);
  if (targetIds.length === 0) {
    return { exclusiveBlobCount: 0, sharedBlobCount: 0, exclusiveBytes: 0 };
  }
  const [otherProjects, presets] = await Promise.all([
    db.projects.where('id').notEqual(project.id).toArray(),
    db.brandPresets.toArray(),
  ]);
  const sharedByOthers = new Set<string>(collectBrandPresetBlobIds(presets));
  for (const other of otherProjects) {
    for (const id of collectProjectBlobIds(other)) {
      sharedByOthers.add(id);
    }
  }

  let exclusiveBlobCount = 0;
  let sharedBlobCount = 0;
  let exclusiveBytes = 0;
  for (const id of targetIds) {
    if (sharedByOthers.has(id)) {
      sharedBlobCount += 1;
    } else {
      exclusiveBlobCount += 1;
      const rec = await db.mediaBlobs.get(id);
      if (rec) exclusiveBytes += rec.blob?.size ?? rec.dataBuffer?.byteLength ?? 0;
    }
  }
  return { exclusiveBlobCount, sharedBlobCount, exclusiveBytes };
}

export async function deleteProjectAndMedia(project: Project): Promise<void> {
  await db.transaction('rw', db.projects, db.mediaBlobs, db.brandPresets, async () => {
    await db.projects.delete(project.id);
    const [remaining, presets] = await Promise.all([
      db.projects.toArray(),
      db.brandPresets.toArray(),
    ]);
    const stillReferenced = new Set<string>(collectBrandPresetBlobIds(presets));
    for (const p of remaining) {
      for (const id of collectProjectBlobIds(p)) {
        stillReferenced.add(id);
      }
    }

    // Only delete unreferenced media blobs; never wipe active or recoverable recording chunks.
    const allBlobIds = await db.mediaBlobs.toCollection().primaryKeys();
    for (const id of allBlobIds) {
      if (!stillReferenced.has(id)) {
        await db.mediaBlobs.delete(id);
      }
    }
  });
  notifyDataSync('projects-changed');
}

export async function cleanupOrphanedStorage(): Promise<number> {
  const activeOps = await hasAnyActiveCrossTabOperation();
  if (activeOps.recording) {
    // Do not sweep unreferenced media blobs while another tab is finalizing a recording
    return 0;
  }

  let removed = 0;
  let candidateIds: string[] = [];
  await db.transaction('r', db.projects, db.mediaBlobs, db.brandPresets, async () => {
    const [projects, presets] = await Promise.all([
      db.projects.toArray(),
      db.brandPresets.toArray(),
    ]);
    const referenced = new Set<string>(collectBrandPresetBlobIds(presets));
    for (const p of projects) {
      for (const id of collectProjectBlobIds(p)) {
        referenced.add(id);
      }
    }

    const allBlobIds = await db.mediaBlobs.toCollection().primaryKeys();
    candidateIds = allBlobIds.filter((id) => !referenced.has(id));
  });

  // Delete per-item atomically while re-checking references to prevent cross-tab TOCTOU races
  for (const id of candidateIds) {
    try {
      const deleted = await db.transaction('rw', db.projects, db.mediaBlobs, db.brandPresets, async () => {
        const [projects, presets] = await Promise.all([
          db.projects.toArray(),
          db.brandPresets.toArray(),
        ]);
        for (const presetId of collectBrandPresetBlobIds(presets)) {
          if (presetId === id) return false;
        }
        for (const p of projects) {
          if (collectProjectBlobIds(p).includes(id)) return false;
        }
        await db.mediaBlobs.delete(id);
        return true;
      });
      if (deleted) removed += 1;
    } catch {
      // Continue cleaning remaining unreferenced entries
    }
  }
  return removed;
}

// Chromium can also enumerate a browser-owned .crswap during a write.
export const OPFS_EXPORT_NAME = /^framely_stream_(\d+)(?:_[a-z0-9]+)?\.(?:mp4|wav)$/i;

export async function isOpfsTempLocked(tempName: string): Promise<boolean> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  // Fail conservatively when Web Locks is unsupported: if cross-tab ownership cannot be proven, retain the file
  if (!locks || typeof locks.request !== 'function') return true;
  try {
    const acquired = await locks.request(
      `framely_opfs_${tempName}`,
      { mode: 'exclusive', ifAvailable: true },
      (lock) => Boolean(lock)
    );
    return !acquired;
  } catch {
    return true;
  }
}

export async function cleanupUnlockedOpfsTempFiles(): Promise<{
  removedCount: number;
  freedBytes: number;
  skippedLockedCount: number;
}> {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
    return { removedCount: 0, freedBytes: 0, skippedLockedCount: 0 };
  }
  let removedCount = 0;
  let freedBytes = 0;
  let skippedLockedCount = 0;
  try {
    const root = await navigator.storage.getDirectory();
    const entriesFn = (
      root as unknown as { entries?: () => AsyncIterable<[string, FileSystemHandle]> }
    ).entries;
    if (typeof entriesFn !== 'function') {
      return { removedCount: 0, freedBytes: 0, skippedLockedCount: 0 };
    }
    const candidates: string[] = [];
    for await (const [name, handle] of entriesFn.call(root)) {
      if (handle.kind === 'file' && OPFS_EXPORT_NAME.test(name)) {
        candidates.push(name);
      }
    }
    for (const name of candidates) {
      if (await isOpfsTempLocked(name)) {
        skippedLockedCount += 1;
        continue;
      }
      try {
        const handle = await root.getFileHandle(name);
        const file = await handle.getFile().catch(() => null);
        await root.removeEntry(name);
        removedCount += 1;
        if (file) freedBytes += file.size;
      } catch {
        // Ignore single-file removal error and continue
      }
    }
  } catch {
    // Ignore restricted OPFS environments
  }
  return { removedCount, freedBytes, skippedLockedCount };
}

export async function cleanupSafeTemporaryStorage(): Promise<{
  orphanedMediaRemoved: number;
  opfsRemoved: number;
  opfsFreedBytes: number;
  skippedLockedOpfs: number;
}> {
  const [orphanedMediaRemoved, opfsRes] = await Promise.all([
    cleanupOrphanedStorage(),
    cleanupUnlockedOpfsTempFiles(),
  ]);
  return {
    orphanedMediaRemoved,
    opfsRemoved: opfsRes.removedCount,
    opfsFreedBytes: opfsRes.freedBytes,
    skippedLockedOpfs: opfsRes.skippedLockedCount,
  };
}

export async function getStorageEstimate(): Promise<{
  usageBytes: number;
  quotaBytes: number | null;
}> {
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') {
        return {
          usageBytes: est.usage,
          quotaBytes: typeof est.quota === 'number' ? est.quota : null,
        };
      }
    } catch {
      // Fallback to summing IndexedDB records
    }
  }

  let total = 0;
  await db.mediaBlobs.each((rec) => {
    total += rec.blob?.size ?? rec.dataBuffer?.byteLength ?? 0;
  });
  await db.recordingChunks.each((chunk) => {
    total += chunk.blob?.size ?? chunk.dataBuffer?.byteLength ?? 0;
  });
  return { usageBytes: total, quotaBytes: null };
}

export const LOW_STORAGE_THRESHOLD_BYTES = 250 * 1024 * 1024;

export async function getFreeStorageStatus(): Promise<{
  freeBytes: number | null;
  usageBytes: number;
  quotaBytes: number | null;
  isLow: boolean;
}> {
  const { usageBytes, quotaBytes } = await getStorageEstimate();
  const freeBytes = quotaBytes !== null ? Math.max(0, quotaBytes - usageBytes) : null;
  return {
    freeBytes,
    usageBytes,
    quotaBytes,
    isLow: freeBytes !== null && freeBytes < LOW_STORAGE_THRESHOLD_BYTES,
  };
}

export interface ProjectStorageBreakdownItem {
  projectId: string;
  title: string;
  bytes: number;
  blobCount: number;
}

export interface StorageBreakdownReport {
  projects: ProjectStorageBreakdownItem[];
  orphanedBytes: number;
  orphanedCount: number;
  chunkBytes: number;
}

export async function getProjectStorageBreakdown(): Promise<StorageBreakdownReport> {
  const blobSizeById = new Map<string, number>();
  let chunkBytes = 0;

  const [projects, presets] = await Promise.all([
    db.projects.orderBy('updatedAt').reverse().toArray(),
    db.brandPresets.toArray(),
    db.mediaBlobs.each((b) => {
      blobSizeById.set(b.id, b.blob?.size ?? b.dataBuffer?.byteLength ?? 0);
    }),
    db.recordingChunks.each((c) => {
      chunkBytes += c.blob?.size ?? c.dataBuffer?.byteLength ?? 0;
    }),
  ]);

  const allReferenced = new Set<string>(collectBrandPresetBlobIds(presets));
  const projectItems: ProjectStorageBreakdownItem[] = [];

  for (const p of projects) {
    const ids = collectProjectBlobIds(p);

    let bytes = 0;
    let blobCount = 0;
    for (const id of ids) {
      allReferenced.add(id);
      const size = blobSizeById.get(id);
      if (typeof size === 'number') {
        bytes += size;
        blobCount += 1;
      }
    }
    projectItems.push({
      projectId: p.id,
      title: p.title || 'Untitled Project',
      bytes,
      blobCount,
    });
  }

  let orphanedBytes = 0;
  let orphanedCount = 0;
  for (const [id, size] of blobSizeById) {
    if (!allReferenced.has(id)) {
      orphanedBytes += size;
      orphanedCount += 1;
    }
  }

  return {
    projects: projectItems,
    orphanedBytes,
    orphanedCount,
    chunkBytes,
  };
}

export async function saveMediaBlob(id: string, blob: Blob, mimeType: string): Promise<void> {
  const record = {
    id,
    blob,
    mimeType,
    createdAt: Date.now(),
  };
  if (demoMedia) {
    demoMedia.set(id, record);
    return;
  }
  try {
    await db.mediaBlobs.put(record);
  } catch (err) {
    if (isQuotaExceededError(err)) throw new StorageQuotaError();
    if (isBlobSerializationError(err)) {
      const dataBuffer = await blob.arrayBuffer();
      try {
        await db.mediaBlobs.put({
          id,
          blob: undefined as unknown as Blob,
          dataBuffer,
          mimeType,
          createdAt: record.createdAt,
        });
      } catch (fallbackErr) {
        if (isQuotaExceededError(fallbackErr)) throw new StorageQuotaError();
        throw fallbackErr;
      }
      return;
    }
    throw err;
  }
}

export async function loadMediaBlob(id: string): Promise<MediaBlobRecord | undefined> {
  const mem = demoMedia?.get(id);
  if (mem) return mem;
  const stored = await db.mediaBlobs.get(id);
  return normalizeLoadedMediaRecord(stored);
}

export async function deleteMediaBlob(id: string): Promise<void> {
  if (demoMedia?.delete(id)) return;
  await db.mediaBlobs.delete(id);
}

async function writeStrictChunkRecord(record: RecordingChunkRecord): Promise<void> {
  // These chunks are the only copy before Stop & Edit. Default durability can
  // acknowledge a write before the backing store has flushed it.
  await new Promise<void>((resolve, reject) => {
    const transaction = db.backendDB().transaction('recordingChunks', 'readwrite', { durability: 'strict' });
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => {
      const err = transaction.error;
      if (isQuotaExceededError(err)) {
        reject(new StorageQuotaError());
      } else {
        reject(err ?? new Error('Recording chunk write was interrupted.'));
      }
    };
    transaction.objectStore('recordingChunks').add(record);
  });
}

export async function appendRecordingChunk(
  sessionId: string,
  track: 'screen' | 'webcam' | 'audio',
  index: number,
  blob: Blob
): Promise<void> {
  await db.open();
  const timestamp = Date.now();
  const mimeType = blob.type || undefined;
  try {
    await writeStrictChunkRecord({ sessionId, track, index, blob, mimeType, timestamp });
  } catch (err) {
    if (!isBlobSerializationError(err)) throw err;
    const dataBuffer = await blob.arrayBuffer();
    await writeStrictChunkRecord({
      sessionId,
      track,
      index,
      blob: undefined as unknown as Blob,
      dataBuffer,
      mimeType,
      timestamp,
    });
  }
}

/**
 * Reads and concatenates persisted chunks for a session track without deleting them.
 * Callers must call `clearSessionChunks(sessionId)` only after the resulting media and project are safely persisted.
 */
export async function assembleSessionChunks(
  sessionId: string,
  track: 'screen' | 'webcam' | 'audio',
  fallbackMimeType: string
): Promise<{ blob: Blob; mimeType: string; chunkBlobs: Blob[] } | null> {
  const chunks = await db.recordingChunks
    .where('[sessionId+track]')
    .equals([sessionId, track])
    .sortBy('index');

  if (chunks.length === 0) return null;
  const detectedMime =
    chunks.find((c) => typeof (c.blob?.type || c.mimeType) === 'string' && (c.blob?.type || c.mimeType)!.length > 0)?.blob?.type ||
    chunks.find((c) => typeof c.mimeType === 'string' && c.mimeType.length > 0)?.mimeType ||
    fallbackMimeType;
  const chunkBlobs = chunks
    .map((c) => {
      if (c.blob instanceof Blob) return c.blob;
      if (c.dataBuffer) return new Blob([c.dataBuffer], { type: detectedMime });
      return null;
    })
    .filter((b): b is Blob => Boolean(b && b.size > 0));
  if (chunkBlobs.length === 0) return null;
  const blob = new Blob(chunkBlobs, { type: detectedMime });
  return { blob, mimeType: detectedMime, chunkBlobs };
}

export async function clearSessionChunks(
  sessionId: string,
  options?: { force?: boolean }
): Promise<void> {
  if (!options?.force && (await isRecordingSessionActive(sessionId))) {
    throw new Error('Cannot discard a recording session that is currently active in another tab.');
  }
  await db.recordingChunks.where('sessionId').equals(sessionId).delete();
  notifyDataSync('session-changed');
}

export interface OrphanedRecordingSession {
  sessionId: string;
  chunkCount: number;
  totalBytes: number;
  timestamp: number;
  hasWebcam: boolean;
  hasAudioOnly: boolean;
}

export async function listOrphanedRecordingSessions(): Promise<OrphanedRecordingSession[]> {
  const grouped = new Map<
    string,
    OrphanedRecordingSession & { hasScreen: boolean; hasAudio: boolean }
  >();
  await db.recordingChunks.each((ch) => {
    const chunkSize = ch.blob?.size ?? ch.dataBuffer?.byteLength ?? 0;
    const existing = grouped.get(ch.sessionId);
    if (!existing) {
      grouped.set(ch.sessionId, {
        sessionId: ch.sessionId,
        chunkCount: 1,
        totalBytes: chunkSize,
        timestamp: ch.timestamp,
        hasWebcam: ch.track === 'webcam',
        hasScreen: ch.track === 'screen',
        hasAudio: ch.track === 'audio',
        hasAudioOnly: ch.track === 'audio',
      });
    } else {
      existing.chunkCount += 1;
      existing.totalBytes += chunkSize;
      existing.timestamp = Math.max(existing.timestamp, ch.timestamp);
      if (ch.track === 'webcam') existing.hasWebcam = true;
      if (ch.track === 'screen') existing.hasScreen = true;
      if (ch.track === 'audio') existing.hasAudio = true;
      existing.hasAudioOnly = existing.hasAudio && !existing.hasScreen;
    }
  });

  if (grouped.size === 0) return [];

  const orphaned: OrphanedRecordingSession[] = [];
  for (const session of grouped.values()) {
    if (await isRecordingSessionActive(session.sessionId)) {
      continue;
    }
    orphaned.push({
      sessionId: session.sessionId,
      chunkCount: session.chunkCount,
      totalBytes: session.totalBytes,
      timestamp: session.timestamp,
      hasWebcam: session.hasWebcam,
      hasAudioOnly: session.hasAudioOnly,
    });
  }

  return orphaned.sort((a, b) => b.timestamp - a.timestamp);
}
