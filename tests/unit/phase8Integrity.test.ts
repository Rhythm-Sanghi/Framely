import test from 'node:test';
import assert from 'node:assert/strict';

import {
  crc32Bytes,
  MAX_ARCHIVE_BYTES,
  parseStoreZipEntries,
} from '../../src/engine/storage/archiveValidation.ts';
import {
  estimateExportBytes,
  getBitrateForSettings,
} from '../../src/engine/export/webcodecsExporter.ts';
import { shiftChaptersForCuts, shiftSegmentsForCuts } from '../../src/engine/compositor/timelineMath.ts';

function buildStoreZip(entries: { name: string; bytes: Uint8Array; compMethod?: number; fakeUncomp?: number }[]): ArrayBuffer {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  let total = 0;

  for (const e of entries) {
    const n = enc.encode(e.name);
    const hdr = new Uint8Array(30 + n.length);
    const view = new DataView(hdr.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(8, e.compMethod ?? 0, true);
    view.setUint32(14, crc32Bytes(e.bytes), true);
    view.setUint32(18, e.bytes.length, true);
    view.setUint32(22, e.fakeUncomp ?? e.bytes.length, true);
    view.setUint16(26, n.length, true);
    hdr.set(n, 30);
    parts.push(hdr, e.bytes);
    total += hdr.length + e.bytes.length;
  }

  const out = new Uint8Array(Math.max(22, total + 22));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out.buffer;
}

test('archiveValidation: rejects non-ZIP garbage, compressed zip bombs, forged sizes, and excessive entries', () => {
  const garbage = new Uint8Array(64);
  garbage.fill(0xaa);
  assert.throws(() => parseStoreZipEntries(garbage.buffer), /missing ZIP header/i);

  const enc = new TextEncoder();
  const compressed = buildStoreZip([
    { name: 'project.json', bytes: enc.encode('{}'), compMethod: 8 },
  ]);
  assert.throws(() => parseStoreZipEntries(compressed), /Unsupported compressed/i);

  const mismatchedSize = buildStoreZip([
    { name: 'project.json', bytes: enc.encode('{}'), fakeUncomp: 999_999_999 },
  ]);
  assert.throws(() => parseStoreZipEntries(mismatchedSize), /Corrupted .framely archive/i);

  const many = Array.from({ length: 12 }, (_, i) => ({
    name: `media/m_${i}.bin`,
    bytes: enc.encode('x'),
  }));
  const multiBuf = buildStoreZip(many);
  assert.throws(
    () => parseStoreZipEntries(multiBuf, { maxEntries: 10 }),
    /too many archive entries/i
  );
  assert.equal(MAX_ARCHIVE_BYTES, 1536 * 1024 * 1024);
});

test('webcodecsExporter: 4K 60fps lossless estimation exceeds 150 MB OPFS threshold cleanly', () => {
  const bitrate = getBitrateForSettings({ resolution: '4k', fps: 60, quality: 'lossless' });
  assert.ok(bitrate > 50_000_000);
  const est = estimateExportBytes(28_000, { resolution: '4k', fps: 60, quality: 'lossless' }, true);
  assert.ok(est > 150 * 1024 * 1024);
});

test('timelineMath: consecutive multi-cut removal shifts chapters and segments accurately', () => {
  const cuts = [
    { startTimeMs: 1000, endTimeMs: 2000 },
    { startTimeMs: 4000, endTimeMs: 5500 },
  ];
  const chapters = shiftChaptersForCuts(
    [
      { id: 'c1', timeMs: 500, title: 'Intro' },
      { id: 'c2', timeMs: 1500, title: 'Deleted silence' },
      { id: 'c3', timeMs: 3000, title: 'Middle' },
      { id: 'c4', timeMs: 6500, title: 'Finale' },
    ],
    cuts,
    5500
  );
  assert.ok(chapters);
  assert.equal(chapters.length, 4);
  assert.deepEqual(
    chapters.map((c) => c.timeMs),
    [500, 1000, 2000, 4000]
  );

  const zooms = shiftSegmentsForCuts(
    [
      { id: 'z1', startTimeMs: 2500, endTimeMs: 3500 },
      { id: 'z2', startTimeMs: 6000, endTimeMs: 7000 },
    ],
    cuts,
    5500
  );
  assert.ok(zooms);
  assert.deepEqual(
    zooms.map((z) => [z.startTimeMs, z.endTimeMs]),
    [
      [1500, 2500],
      [3500, 4500],
    ]
  );
});
