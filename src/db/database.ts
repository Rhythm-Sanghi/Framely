import Dexie, { type Table } from 'dexie';
import type { BrandPreset, Project } from '../types/project';
import { isRecordingSessionActive, notifyDataSync } from './recordingSessionLocks';

export interface MediaBlobRecord {
  id: string;
  blob: Blob;
  mimeType: string;
  createdAt: number;
}

export interface RecordingChunkRecord {
  id?: number;
  sessionId: string;
  track: 'screen' | 'webcam';
  index: number;
  blob: Blob;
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
  }
}

export const db = new ScreenStudioDatabase();
let demoMedia: Map<string, MediaBlobRecord> | null = null;

export function openDemoMedia(records: MediaBlobRecord[]): void {
  demoMedia = new Map(records.map((record) => [record.id, record]));
}

export function discardDemoMedia(): void {
  demoMedia = null;
}

export async function keepDemoMediaAndProject(project: Project): Promise<void> {
  const records = demoMedia;
  if (!records) throw new Error('The demo is no longer open.');

  await db.transaction('rw', db.projects, db.mediaBlobs, async () => {
    await putProject(project);
    // Include any media the user added while the first writes were in flight.
    let savedCount = 0;
    while (savedCount !== records.size) {
      savedCount = records.size;
      await db.mediaBlobs.bulkPut([...records.values()]);
    }
  });
  if (demoMedia === records) demoMedia = null;
  notifyDataSync('projects-changed');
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

async function putProject(project: Project): Promise<void> {
  const now = Date.now();
  lastMonotonicProjectTs = Math.max(now, lastMonotonicProjectTs + 1);
  await db.projects.put({
    ...project,
    updatedAt: lastMonotonicProjectTs,
  });
}

export async function saveProject(project: Project): Promise<void> {
  await putProject(project);
  notifyDataSync('projects-changed');
}

export async function loadProject(id: string): Promise<Project | undefined> {
  return db.projects.get(id);
}

export async function listProjects(): Promise<Project[]> {
  return db.projects.orderBy('updatedAt').reverse().toArray();
}

export async function deleteProjectAndMedia(project: Project): Promise<void> {
  await db.transaction('rw', db.projects, db.mediaBlobs, async () => {
    await db.projects.delete(project.id);
    const remaining = await db.projects.toArray();
    const stillReferenced = new Set<string>();
    for (const p of remaining) {
      if (p.media.screenBlobId) stillReferenced.add(p.media.screenBlobId);
      if (p.media.webcamBlobId) stillReferenced.add(p.media.webcamBlobId);
      if (p.canvasStyle.customImageId) stillReferenced.add(p.canvasStyle.customImageId);
      if (p.musicTrack?.blobId) stillReferenced.add(p.musicTrack.blobId);
      if (p.brandWatermark?.logoBlobId) stillReferenced.add(p.brandWatermark.logoBlobId);
      p.clips?.forEach((c) => c.sourceBlobId && stillReferenced.add(c.sourceBlobId));
      p.voiceoverClips?.forEach((v) => v.blobId && stillReferenced.add(v.blobId));
      p.titleCards?.forEach((t) => t.logoBlobId && stillReferenced.add(t.logoBlobId));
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
  let removed = 0;
  await db.transaction('rw', db.projects, db.mediaBlobs, async () => {
    const projects = await db.projects.toArray();
    const referenced = new Set<string>();
    for (const p of projects) {
      if (p.media.screenBlobId) referenced.add(p.media.screenBlobId);
      if (p.media.webcamBlobId) referenced.add(p.media.webcamBlobId);
      if (p.canvasStyle.customImageId) referenced.add(p.canvasStyle.customImageId);
      if (p.musicTrack?.blobId) referenced.add(p.musicTrack.blobId);
      if (p.brandWatermark?.logoBlobId) referenced.add(p.brandWatermark.logoBlobId);
      p.clips?.forEach((c) => c.sourceBlobId && referenced.add(c.sourceBlobId));
      p.voiceoverClips?.forEach((v) => v.blobId && referenced.add(v.blobId));
      p.titleCards?.forEach((t) => t.logoBlobId && referenced.add(t.logoBlobId));
    }

    const allBlobIds = await db.mediaBlobs.toCollection().primaryKeys();
    for (const id of allBlobIds) {
      if (!referenced.has(id)) {
        await db.mediaBlobs.delete(id);
        removed++;
      }
    }
  });
  return removed;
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
    total += rec.blob.size;
  });
  await db.recordingChunks.each((chunk) => {
    total += chunk.blob.size;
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
  const [projects, blobs, chunks] = await Promise.all([
    db.projects.orderBy('updatedAt').reverse().toArray(),
    db.mediaBlobs.toArray(),
    db.recordingChunks.toArray(),
  ]);

  const blobSizeById = new Map<string, number>();
  for (const b of blobs) {
    blobSizeById.set(b.id, b.blob.size);
  }

  const allReferenced = new Set<string>();
  const projectItems: ProjectStorageBreakdownItem[] = [];

  for (const p of projects) {
    const ids = new Set<string>();
    if (p.media.screenBlobId) ids.add(p.media.screenBlobId);
    if (p.media.webcamBlobId) ids.add(p.media.webcamBlobId);
    if (p.canvasStyle.customImageId) ids.add(p.canvasStyle.customImageId);
    if (p.musicTrack?.blobId) ids.add(p.musicTrack.blobId);
    if (p.brandWatermark?.logoBlobId) ids.add(p.brandWatermark.logoBlobId);
    p.clips?.forEach((c) => c.sourceBlobId && ids.add(c.sourceBlobId));
    p.voiceoverClips?.forEach((v) => v.blobId && ids.add(v.blobId));
    p.titleCards?.forEach((t) => t.logoBlobId && ids.add(t.logoBlobId));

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
  for (const b of blobs) {
    if (!allReferenced.has(b.id)) {
      orphanedBytes += b.blob.size;
      orphanedCount += 1;
    }
  }

  let chunkBytes = 0;
  for (const c of chunks) {
    chunkBytes += c.blob.size;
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
  if (demoMedia) demoMedia.set(id, record);
  else await db.mediaBlobs.put(record);
}

export async function loadMediaBlob(id: string): Promise<MediaBlobRecord | undefined> {
  return demoMedia?.get(id) ?? db.mediaBlobs.get(id);
}

export async function deleteMediaBlob(id: string): Promise<void> {
  if (demoMedia?.delete(id)) return;
  await db.mediaBlobs.delete(id);
}

export async function appendRecordingChunk(
  sessionId: string,
  track: 'screen' | 'webcam',
  index: number,
  blob: Blob
): Promise<void> {
  await db.open();
  const record: RecordingChunkRecord = { sessionId, track, index, blob, timestamp: Date.now() };
  // These chunks are the only copy before Stop & Edit. Default durability can
  // acknowledge a write before the backing store has flushed it.
  await new Promise<void>((resolve, reject) => {
    const transaction = db.backendDB().transaction('recordingChunks', 'readwrite', { durability: 'strict' });
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Recording chunk write was interrupted.'));
    transaction.objectStore('recordingChunks').add(record);
  });
}

/**
 * Reads and concatenates persisted chunks for a session track without deleting them.
 * Callers must call `clearSessionChunks(sessionId)` only after the resulting media and project are safely persisted.
 */
export async function assembleSessionChunks(
  sessionId: string,
  track: 'screen' | 'webcam',
  fallbackMimeType: string
): Promise<{ blob: Blob; mimeType: string } | null> {
  const chunks = await db.recordingChunks
    .where('[sessionId+track]')
    .equals([sessionId, track])
    .sortBy('index');

  if (chunks.length === 0) return null;
  const detectedMime =
    chunks.find((c) => typeof c.blob?.type === 'string' && c.blob.type.length > 0)?.blob.type ||
    fallbackMimeType;
  const blob = new Blob(
    chunks.map((c) => c.blob),
    { type: detectedMime }
  );
  return { blob, mimeType: detectedMime };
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
}

export async function listOrphanedRecordingSessions(): Promise<OrphanedRecordingSession[]> {
  const chunks = await db.recordingChunks.toArray();
  if (chunks.length === 0) return [];

  const grouped = new Map<string, OrphanedRecordingSession>();
  for (const ch of chunks) {
    const existing = grouped.get(ch.sessionId);
    if (!existing) {
      grouped.set(ch.sessionId, {
        sessionId: ch.sessionId,
        chunkCount: 1,
        totalBytes: ch.blob.size,
        timestamp: ch.timestamp,
        hasWebcam: ch.track === 'webcam',
      });
    } else {
      existing.chunkCount += 1;
      existing.totalBytes += ch.blob.size;
      existing.timestamp = Math.max(existing.timestamp, ch.timestamp);
      if (ch.track === 'webcam') existing.hasWebcam = true;
    }
  }

  const orphaned: OrphanedRecordingSession[] = [];
  for (const session of grouped.values()) {
    if (await isRecordingSessionActive(session.sessionId)) {
      continue;
    }
    orphaned.push(session);
  }

  return orphaned.sort((a, b) => b.timestamp - a.timestamp);
}
