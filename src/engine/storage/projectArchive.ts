import {
  loadMediaBlob,
  openDemoMedia,
  saveImportedArchiveTransaction,
  type MediaBlobRecord,
} from '../../db/database';
import { sanitizeExportFilename } from '../export/filenameUtils';
import { collectProjectBlobIds, ensureProjectDefaults, type Project } from '../../types/project';
import {
  crc32Bytes,
  isSafeMediaMime,
  MAX_ARCHIVE_BYTES,
  parseStoreZipEntries,
} from './archiveValidation';

export const UNREDACTED_ARCHIVE_WARNING =
  'This editable project archive contains original, unredacted source media. Share a rendered video instead if you need to hide sensitive information.';

export function projectHasPrivacyOverlays(project: Project | null | undefined): boolean {
  if (!project) return false;
  return (project.annotations ?? []).some(
    (a) => a.type === 'privacy-solid' || a.type === 'privacy-blur' || a.type === 'privacy-mosaic'
  );
}

interface ArchiveEntry {
  name: string;
  blob: Blob;
  crc: number;
  size: number;
}

/**
 * Exports a portable `.framely` archive (uncompressed store-mode ZIP containing `project.json`
 * + all referenced IndexedDB media blobs) so large videos pack instantly without freezing RAM.
 */
export async function exportFramelyArchive(
  project: Project
): Promise<{ blob: Blob; filename: string }> {
  const encoder = new TextEncoder();
  const entries: ArchiveEntry[] = [];

  const manifestJson = JSON.stringify(
    {
      format: 'framely-archive',
      version: 1,
      project,
    },
    null,
    2
  );
  const manifestBytes = encoder.encode(manifestJson);
  entries.push({
    name: 'project.json',
    blob: new Blob([manifestBytes], { type: 'application/json' }),
    crc: crc32Bytes(manifestBytes),
    size: manifestBytes.length,
  });

  const blobIds = collectProjectBlobIds(project);
  const blobMetaMap: Record<string, string> = {};

  for (const id of blobIds) {
    const rec = await loadMediaBlob(id);
    if (!rec) continue;
    blobMetaMap[id] = rec.mimeType;
    const bytes = new Uint8Array(await rec.blob.arrayBuffer());
    entries.push({
      name: `media/${id}`,
      blob: rec.blob,
      crc: crc32Bytes(bytes),
      size: bytes.length,
    });
  }

  const metaBytes = encoder.encode(JSON.stringify(blobMetaMap));
  entries.push({
    name: 'media-index.json',
    blob: new Blob([metaBytes], { type: 'application/json' }),
    crc: crc32Bytes(metaBytes),
    size: metaBytes.length,
  });

  const parts: BlobPart[] = [];
  const centralHeaders: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8
    lv.setUint16(8, 0, true); // Store mode (no compression)
    lv.setUint32(14, entry.crc, true);
    lv.setUint32(18, entry.size, true);
    lv.setUint32(22, entry.size, true);
    lv.setUint16(26, nameBytes.length, true);
    localHeader.set(nameBytes, 30);

    parts.push(localHeader, entry.blob);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true); // Store mode
    cv.setUint32(16, entry.crc, true);
    cv.setUint32(20, entry.size, true);
    cv.setUint32(24, entry.size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);

    centralHeaders.push(central);
    offset += localHeader.length + entry.size;
  }

  let centralSize = 0;
  for (const ch of centralHeaders) {
    parts.push(ch as Uint8Array<ArrayBuffer>);
    centralSize += ch.length;
  }

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  parts.push(eocd);

  return {
    blob: new Blob(parts, { type: 'application/octet-stream' }),
    filename: sanitizeExportFilename(project.title, 'framely', 'project'),
  };
}

/**
 * Imports a `.framely` store-mode ZIP archive back into IndexedDB and returns the hydrated Project.
 */
export async function importFramelyArchive(
  file: Blob,
  options?: { demo?: boolean; signal?: AbortSignal }
): Promise<Project> {
  if (file.size < 22) {
    throw new Error('Corrupted .framely archive: file is empty or truncated.');
  }
  if (file.size > MAX_ARCHIVE_BYTES) {
    throw new Error('Archive exceeds 1.5 GB browser import limit.');
  }
  options?.signal?.throwIfAborted?.();

  const buf = await file.arrayBuffer();
  const decoder = new TextDecoder();

  const SAFE_JSON_REVIVER = (key: string, val: unknown) =>
    key === '__proto__' || key === 'constructor' || key === 'prototype' ? undefined : val;

  const files = parseStoreZipEntries(buf);

  const projectRaw = files.get('project.json');
  if (!projectRaw) {
    throw new Error('Missing project.json inside .framely archive.');
  }
  if (projectRaw.byteLength > 10 * 1024 * 1024) {
    throw new Error('Invalid .framely archive: project.json exceeds 10 MB limit.');
  }

  let parsed: { format?: unknown; version?: unknown; project?: Project };
  try {
    parsed = JSON.parse(decoder.decode(projectRaw), SAFE_JSON_REVIVER) as {
      format?: unknown;
      version?: unknown;
      project?: Project;
    };
  } catch {
    throw new Error('Corrupted .framely archive: invalid project JSON.');
  }
  if (parsed.format !== undefined && parsed.format !== 'framely-archive') {
    throw new Error('Unsupported .framely archive format identifier.');
  }
  if (
    parsed.version !== undefined &&
    (typeof parsed.version !== 'number' || !Number.isFinite(parsed.version) || parsed.version < 1 || parsed.version > 2)
  ) {
    throw new Error('Unsupported .framely archive version.');
  }
  const srcProj = parsed?.project;
  if (
    !srcProj ||
    typeof srcProj !== 'object' ||
    typeof srcProj.title !== 'string' ||
    !srcProj.media ||
    !Number.isFinite(srcProj.media.width) ||
    !Number.isFinite(srcProj.media.height) ||
    srcProj.media.width < 16 ||
    srcProj.media.width > 8192 ||
    srcProj.media.height < 16 ||
    srcProj.media.height > 8192 ||
    !Number.isFinite(srcProj.media.durationMs) ||
    srcProj.media.durationMs < 0 ||
    srcProj.media.durationMs > 86_400_000 ||
    !Array.isArray(srcProj.clips) ||
    srcProj.clips.length === 0
  ) {
    throw new Error('Invalid project metadata inside .framely archive.');
  }

  for (const clip of srcProj.clips) {
    if (
      !clip ||
      typeof clip !== 'object' ||
      !Number.isFinite(clip.sourceStartMs) ||
      !Number.isFinite(clip.sourceEndMs) ||
      clip.sourceStartMs < 0 ||
      clip.sourceEndMs < clip.sourceStartMs ||
      !Number.isFinite(clip.speed) ||
      clip.speed <= 0 ||
      clip.speed > 4
    ) {
      throw new Error('Invalid clip timing metadata inside .framely archive.');
    }
  }

  if (
    srcProj.media.screenBlobId &&
    !files.has(`media/${srcProj.media.screenBlobId}`)
  ) {
    throw new Error('Corrupted .framely archive: missing primary media track.');
  }

  let mimeMap: Record<string, string> = {};
  const indexRaw = files.get('media-index.json');
  if (indexRaw && indexRaw.byteLength <= 1024 * 1024) {
    try {
      mimeMap = JSON.parse(decoder.decode(indexRaw), SAFE_JSON_REVIVER) as Record<string, string>;
    } catch {
      mimeMap = {};
    }
  }

  for (const [name] of files.entries()) {
    if (!name.startsWith('media/')) continue;
    const oldId = name.slice('media/'.length);
    const candidateMime = mimeMap[oldId] || 'application/octet-stream';
    if (!isSafeMediaMime(candidateMime)) {
      throw new Error(`Unsupported media MIME type in .framely archive: ${candidateMime}`);
    }
  }

  const now = Date.now();
  const blobIdMap = new Map<string, string>();
  const stagedRecords: MediaBlobRecord[] = [];

  let idx = 0;
  for (const [name, data] of files.entries()) {
    if (!name.startsWith('media/')) continue;
    const oldId = name.slice('media/'.length);
    if (!oldId || oldId.includes('..') || oldId.includes('/')) continue;
    const newId = `media_imp_${now}_${idx++}_${Math.random().toString(36).slice(2, 7)}`;
    blobIdMap.set(oldId, newId);
    const mimeType = mimeMap[oldId] || 'application/octet-stream';
    const copy = new Uint8Array(data.length);
    copy.set(data);
    const blob = new Blob([copy.buffer], { type: mimeType });
    stagedRecords.push({ id: newId, blob, mimeType, createdAt: now });
  }

  // Strictly remap only blobs present in THIS archive so crafted archives cannot
  // alias or expose local IndexedDB blobs owned by other projects.
  const remap = (oldId?: string): string | undefined =>
    oldId ? blobIdMap.get(oldId) : undefined;
  const remappedPrimaryScreen = remap(srcProj.media.screenBlobId);
  if (!remappedPrimaryScreen) {
    throw new Error('Corrupted .framely archive: missing primary media track.');
  }

  const remapped: Project = {
    ...srcProj,
    title: srcProj.title.trim().slice(0, 160) || 'Restored Project',
    id: `proj_${now}_${Math.random().toString(36).slice(2, 7)}`,
    updatedAt: now,
    media: {
      ...srcProj.media,
      screenBlobId: remappedPrimaryScreen,
      webcamBlobId: remap(srcProj.media.webcamBlobId),
    },
    canvasStyle: {
      ...srcProj.canvasStyle,
      customImageId: remap(srcProj.canvasStyle?.customImageId),
    },
    musicTrack: srcProj.musicTrack
      ? { ...srcProj.musicTrack, blobId: remap(srcProj.musicTrack.blobId) }
      : srcProj.musicTrack,
    brandWatermark: srcProj.brandWatermark
      ? { ...srcProj.brandWatermark, logoBlobId: remap(srcProj.brandWatermark.logoBlobId) }
      : srcProj.brandWatermark,
    clips: srcProj.clips.map((c) => ({
      ...c,
      sourceBlobId: remap(c.sourceBlobId),
    })),
    voiceoverClips: srcProj.voiceoverClips
      ?.map((v) => {
        const nextBlobId = remap(v.blobId);
        return nextBlobId ? { ...v, blobId: nextBlobId } : null;
      })
      .filter((v): v is NonNullable<typeof v> => v !== null),
    titleCards: srcProj.titleCards?.map((t) => ({
      ...t,
      logoBlobId: remap(t.logoBlobId),
    })),
    snapshots: Array.isArray(srcProj.snapshots)
      ? srcProj.snapshots.slice(0, 8).map((snap) => ({
          ...snap,
          canvasStyle: {
            ...snap.canvasStyle,
            customImageId: remap(snap.canvasStyle?.customImageId),
          },
          clips: Array.isArray(snap.clips)
            ? snap.clips.map((c) => ({ ...c, sourceBlobId: remap(c.sourceBlobId) }))
            : snap.clips,
          titleCards: snap.titleCards?.map((t) => ({
            ...t,
            logoBlobId: remap(t.logoBlobId),
          })),
        }))
      : undefined,
  };

  const hydrated = ensureProjectDefaults(remapped);
  options?.signal?.throwIfAborted?.();
  if (options?.demo) {
    openDemoMedia(stagedRecords);
  } else {
    await saveImportedArchiveTransaction(hydrated, stagedRecords);
  }
  return hydrated;
}
