import { deleteMediaBlob, loadMediaBlob, saveMediaBlob, saveProject } from '../../db/database';
import { sanitizeExportFilename } from '../export/filenameUtils';
import { ensureProjectDefaults, type Project } from '../../types/project';

// Standard IEEE 802.3 CRC-32 table for store-mode ZIP archive
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32Bytes(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function collectProjectBlobIds(project: Project): string[] {
  const ids = new Set<string>();
  if (project.media.screenBlobId) ids.add(project.media.screenBlobId);
  if (project.media.webcamBlobId) ids.add(project.media.webcamBlobId);
  if (project.canvasStyle.customImageId) ids.add(project.canvasStyle.customImageId);
  if (project.musicTrack?.blobId) ids.add(project.musicTrack.blobId);
  if (project.brandWatermark?.logoBlobId) ids.add(project.brandWatermark.logoBlobId);
  project.clips.forEach((c) => c.sourceBlobId && ids.add(c.sourceBlobId));
  project.voiceoverClips?.forEach((v) => v.blobId && ids.add(v.blobId));
  project.titleCards?.forEach((t) => t.logoBlobId && ids.add(t.logoBlobId));
  return Array.from(ids);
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
export async function importFramelyArchive(file: File): Promise<Project> {
  const MAX_ARCHIVE_BYTES = 1536 * 1024 * 1024; // 1.5 GB memory-safe store archive ceiling
  const MAX_ENTRY_BYTES = 768 * 1024 * 1024;
  if (file.size < 22) {
    throw new Error('Corrupted .framely archive: file is empty or truncated.');
  }
  if (file.size > MAX_ARCHIVE_BYTES) {
    throw new Error('Archive exceeds 1.5 GB browser import limit.');
  }

  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  const decoder = new TextDecoder();

  const SAFE_JSON_REVIVER = (key: string, val: unknown) =>
    key === '__proto__' || key === 'constructor' || key === 'prototype' ? undefined : val;

  const isSafeMediaMime = (mime: string): boolean => {
    const clean = mime.split(';')[0].trim().toLowerCase();
    return (
      clean === 'application/octet-stream' ||
      clean.startsWith('video/') ||
      clean.startsWith('audio/') ||
      clean === 'image/png' ||
      clean === 'image/jpeg' ||
      clean === 'image/webp' ||
      clean === 'image/gif'
    );
  };

  const files = new Map<string, Uint8Array>();
  let pos = 0;
  let entryCount = 0;

  while (pos + 30 <= bytes.length) {
    const sig = view.getUint32(pos, true);
    if (sig !== 0x04034b50) break;
    if (++entryCount > 256) {
      throw new Error('Invalid .framely archive: too many archive entries.');
    }

    const compMethod = view.getUint16(pos + 8, true);
    if (compMethod !== 0) {
      throw new Error('Unsupported compressed .framely archive.');
    }
    const compSize = view.getUint32(pos + 18, true);
    const uncompSize = view.getUint32(pos + 22, true);
    const expectedCrc = view.getUint32(pos + 14, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);
    const nameStart = pos + 30;
    const dataStart = nameStart + nameLen + extraLen;
    if (
      compSize > MAX_ENTRY_BYTES ||
      uncompSize > MAX_ENTRY_BYTES ||
      compSize !== uncompSize ||
      dataStart > bytes.length ||
      compSize > bytes.length - dataStart
    ) {
      throw new Error('Corrupted .framely archive.');
    }
    const dataEnd = dataStart + compSize;

    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLen));
    if (name.includes('..') || name.includes('\\') || name.startsWith('/')) {
      throw new Error(`Unsafe file path in .framely archive: ${name}`);
    }
    const entryBytes = bytes.subarray(dataStart, dataEnd);
    if ((expectedCrc >>> 0) !== crc32Bytes(entryBytes)) {
      throw new Error(`Corrupted .framely archive: CRC mismatch for ${name}.`);
    }
    files.set(name, entryBytes);
    pos = dataEnd;
  }

  const projectRaw = files.get('project.json');
  if (!projectRaw) {
    throw new Error('Missing project.json inside .framely archive.');
  }
  if (projectRaw.byteLength > 10 * 1024 * 1024) {
    throw new Error('Invalid .framely archive: project.json exceeds 10 MB limit.');
  }

  let parsed: { format?: string; project?: Project };
  try {
    parsed = JSON.parse(decoder.decode(projectRaw), SAFE_JSON_REVIVER) as {
      format?: string;
      project?: Project;
    };
  } catch {
    throw new Error('Corrupted .framely archive: invalid project JSON.');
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
  const writtenBlobIds: string[] = [];

  try {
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
      await saveMediaBlob(newId, new Blob([copy.buffer], { type: mimeType }), mimeType);
      writtenBlobIds.push(newId);
    }

    const remap = (oldId?: string): string | undefined =>
      oldId ? blobIdMap.get(oldId) ?? oldId : undefined;

    const remapped: Project = {
      ...srcProj,
      title: srcProj.title.trim().slice(0, 160) || 'Restored Project',
      id: `proj_${now}_${Math.random().toString(36).slice(2, 7)}`,
      updatedAt: now,
      media: {
        ...srcProj.media,
        screenBlobId: remap(srcProj.media.screenBlobId) ?? srcProj.media.screenBlobId,
        webcamBlobId: remap(srcProj.media.webcamBlobId),
      },
      canvasStyle: {
        ...srcProj.canvasStyle,
        customImageId: remap(srcProj.canvasStyle?.customImageId),
      },
      musicTrack: srcProj.musicTrack
        ? { ...srcProj.musicTrack, blobId: remap(srcProj.musicTrack.blobId) ?? srcProj.musicTrack.blobId }
        : srcProj.musicTrack,
      brandWatermark: srcProj.brandWatermark
        ? { ...srcProj.brandWatermark, logoBlobId: remap(srcProj.brandWatermark.logoBlobId) }
        : srcProj.brandWatermark,
      clips: srcProj.clips.map((c) => ({
        ...c,
        sourceBlobId: remap(c.sourceBlobId),
      })),
      voiceoverClips: srcProj.voiceoverClips?.map((v) => ({
        ...v,
        blobId: remap(v.blobId) ?? v.blobId,
      })),
      titleCards: srcProj.titleCards?.map((t) => ({
        ...t,
        logoBlobId: remap(t.logoBlobId),
      })),
    };

    const hydrated = ensureProjectDefaults(remapped);
    await saveProject(hydrated);
    return hydrated;
  } catch (err) {
    for (const id of writtenBlobIds) {
      await deleteMediaBlob(id).catch(() => {});
    }
    throw err;
  }
}
