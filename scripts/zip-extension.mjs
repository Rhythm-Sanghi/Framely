import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { deflateRawSync } from 'node:zlib';

const TEXT_EXTENSIONS = new Set(['.js', '.json', '.html', '.css', '.py', '.md', '.txt', '.sh', '.bat']);
const IGNORED_NAMES = new Set(['__pycache__', '.venv', '.DS_Store', 'node_modules']);

const ROOT = resolve(import.meta.dirname, '..');
const OUT_DIR = join(ROOT, 'public', 'downloads');

// Standard IEEE 802.3 CRC-32 table
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function collectFiles(dir) {
  const entries = [];
  for (const name of readdirSync(dir).sort()) {
    if (IGNORED_NAMES.has(name) || name.endsWith('.pyc')) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      entries.push(...collectFiles(full));
    } else if (st.isFile()) {
      entries.push(full);
    }
  }
  return entries;
}

function buildZip(baseDir, files) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const fullPath of files) {
    const relName = relative(baseDir, fullPath).replace(/\\/g, '/');
    const nameBuf = Buffer.from(relName, 'utf8');
    let rawData = readFileSync(fullPath);
    if (TEXT_EXTENSIONS.has(extname(fullPath).toLowerCase())) {
      rawData = Buffer.from(rawData.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
    }
    const compressed = deflateRawSync(rawData, { level: 9 });
    const crc = crc32(rawData);

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(8, 8); // deflate
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localChunks.push(localHeader, nameBuf, compressed);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDir, eocd]);
}

mkdirSync(OUT_DIR, { recursive: true });

function packDirectory(sourceDirName, outZipName) {
  const srcDir = join(ROOT, sourceDirName);
  const outZip = join(OUT_DIR, outZipName);
  const files = collectFiles(srcDir);
  const zipBuffer = buildZip(srcDir, files);
  const sha256 = createHash('sha256').update(zipBuffer).digest('hex');
  if (existsSync(outZip) && readFileSync(outZip).equals(zipBuffer)) {
    console.log(`Unchanged ${relative(ROOT, outZip)} (${zipBuffer.length} bytes, sha256:${sha256})`);
    return;
  }
  writeFileSync(outZip, zipBuffer);
  console.log(`Packed ${files.length} ${sourceDirName} files into ${relative(ROOT, outZip)} (${zipBuffer.length} bytes, sha256:${sha256})`);
}

packDirectory('extension', 'cursor-companion-extension.zip');
packDirectory('desktop-bridge', 'framely-desktop-bridge.zip');
