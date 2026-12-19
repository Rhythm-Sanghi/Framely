const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

export const MAX_ARCHIVE_BYTES = 1536 * 1024 * 1024; // 1.5 GB store-mode archive ceiling
export const MAX_ARCHIVE_ENTRY_BYTES = 768 * 1024 * 1024;
export const MAX_ARCHIVE_ENTRIES = 256;

export function crc32Bytes(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function isSafeMediaMime(mime: string): boolean {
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
}

/**
 * Parses and integrity-verifies an uncompressed store-mode `.framely` ZIP buffer.
 * Enforces entry count limits, per-entry size ceilings, path-traversal checks, and CRC-32 checksums.
 */
export function parseStoreZipEntries(
  buf: ArrayBuffer,
  options?: { maxEntryBytes?: number; maxEntries?: number }
): Map<string, Uint8Array<ArrayBuffer>> {
  const maxEntryBytes = options?.maxEntryBytes ?? MAX_ARCHIVE_ENTRY_BYTES;
  const maxEntries = options?.maxEntries ?? MAX_ARCHIVE_ENTRIES;

  if (buf.byteLength < 22) {
    throw new Error('Corrupted .framely archive: file is empty or truncated.');
  }
  if (buf.byteLength > MAX_ARCHIVE_BYTES) {
    throw new Error('Archive exceeds 1.5 GB browser import limit.');
  }

  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  const decoder = new TextDecoder();
  const files = new Map<string, Uint8Array<ArrayBuffer>>();

  let pos = 0;
  let entryCount = 0;

  while (pos + 30 <= bytes.length) {
    const sig = view.getUint32(pos, true);
    if (sig !== 0x04034b50) {
      if (pos === 0) {
        throw new Error('Corrupted .framely archive: missing ZIP header.');
      }
      break;
    }
    if (++entryCount > maxEntries) {
      throw new Error('Invalid .framely archive: too many archive entries.');
    }

    const compMethod = view.getUint16(pos + 8, true);
    if (compMethod !== 0) {
      throw new Error('Unsupported compressed .framely archive.');
    }
    const expectedCrc = view.getUint32(pos + 14, true);
    const compSize = view.getUint32(pos + 18, true);
    const uncompSize = view.getUint32(pos + 22, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);
    if (nameLen === 0 || nameLen > 1024) {
      throw new Error('Corrupted .framely archive: invalid entry filename length.');
    }
    const nameStart = pos + 30;
    const dataStart = nameStart + nameLen + extraLen;

    if (
      compSize > maxEntryBytes ||
      uncompSize > maxEntryBytes ||
      compSize !== uncompSize ||
      dataStart > bytes.length ||
      compSize > bytes.length - dataStart
    ) {
      throw new Error('Corrupted .framely archive.');
    }
    const dataEnd = dataStart + compSize;

    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLen));
    if (name.includes('..') || name.includes('\\') || name.startsWith('/') || name.includes('\0')) {
      throw new Error(`Unsafe file path in .framely archive: ${name}`);
    }
    if (files.has(name)) {
      throw new Error(`Corrupted .framely archive: duplicate entry "${name}".`);
    }
    const entryBytes = bytes.subarray(dataStart, dataEnd);
    if ((expectedCrc >>> 0) !== crc32Bytes(entryBytes)) {
      throw new Error(`Corrupted .framely archive: CRC mismatch for ${name}.`);
    }
    files.set(name, entryBytes);
    pos = dataEnd;
  }

  return files;
}
