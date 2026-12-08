import { loadMediaBlob, saveMediaBlob, saveProject } from '../../db/database';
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
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  const decoder = new TextDecoder();

  const files = new Map<string, Uint8Array>();
  let pos = 0;

  while (pos + 30 <= bytes.length) {
    const sig = view.getUint32(pos, true);
    if (sig !== 0x04034b50) break;

    const compMethod = view.getUint16(pos + 8, true);
    if (compMethod !== 0) {
      throw new Error('Unsupported compressed .framely archive.');
    }
    const compSize = view.getUint32(pos + 18, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);
    const nameStart = pos + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > bytes.length) {
      throw new Error('Corrupted .framely archive.');
    }

    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLen));
    files.set(name, bytes.subarray(dataStart, dataEnd));
    pos = dataEnd;
  }

  const projectRaw = files.get('project.json');
  if (!projectRaw) {
    throw new Error('Missing project.json inside .framely archive.');
  }

  const parsed = JSON.parse(decoder.decode(projectRaw)) as { project?: Project };
  if (!parsed?.project) {
    throw new Error('Invalid project metadata inside .framely archive.');
  }

  let mimeMap: Record<string, string> = {};
  const indexRaw = files.get('media-index.json');
  if (indexRaw) {
    try {
      mimeMap = JSON.parse(decoder.decode(indexRaw)) as Record<string, string>;
    } catch {
      mimeMap = {};
    }
  }

  for (const [name, data] of files.entries()) {
    if (!name.startsWith('media/')) continue;
    const id = name.slice('media/'.length);
    const mimeType = mimeMap[id] || 'application/octet-stream';
    const copy = new Uint8Array(data.length);
    copy.set(data);
    await saveMediaBlob(id, new Blob([copy.buffer], { type: mimeType }), mimeType);
  }

  const hydrated = ensureProjectDefaults({
    ...parsed.project,
    id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    updatedAt: Date.now(),
  });
  await saveProject(hydrated);
  return hydrated;
}
