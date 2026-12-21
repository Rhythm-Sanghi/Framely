import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getCanvasDimensions,
  getClipDurationMs,
  getClipTimelineBounds,
  mapTimelineToSource,
} from '../../src/engine/compositor/timelineMath.ts';
import { sanitizeExportFilename, visualExportStem, exportStem } from '../../src/engine/export/filenameUtils.ts';
import {
  decodePresetFromHash,
  encodePresetToHash,
} from '../../src/engine/presets/presetUrlCodec.ts';
import {
  crc32Bytes,
  isSafeMediaMime,
  parseStoreZipEntries,
} from '../../src/engine/storage/archiveValidation.ts';
import { SUPPORT_CONFIG, buildUpiPayUri } from '../../src/config/support.ts';
import type { Clip, Project } from '../../src/types/project.ts';

function buildMinimalZip(entries: { name: string; bytes: Uint8Array; compMethod?: number; crcOverride?: number }[]): ArrayBuffer {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  let total = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const header = new Uint8Array(30 + nameBytes.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(8, entry.compMethod ?? 0, true);
    view.setUint32(14, entry.crcOverride ?? crc32Bytes(entry.bytes), true);
    view.setUint32(18, entry.bytes.length, true);
    view.setUint32(22, entry.bytes.length, true);
    view.setUint16(26, nameBytes.length, true);
    header.set(nameBytes, 30);
    parts.push(header, entry.bytes);
    total += header.length + entry.bytes.length;
  }

  const out = new Uint8Array(Math.max(22, total + 22));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out.buffer;
}

test('timelineMath: clip duration, speed mapping, bounds, and even encoder dimensions', () => {
  const clips: Clip[] = [
    { id: 'c1', sourceStartMs: 1000, sourceEndMs: 5000, speed: 2 }, // 2000ms
    { id: 'c2', sourceStartMs: 5000, sourceEndMs: 5000, speed: 1, isFreeze: true, freezeDurationMs: 1500 }, // 1500ms
    { id: 'c3', sourceStartMs: 5000, sourceEndMs: 9000, speed: 1 }, // 4000ms
  ];

  assert.equal(getClipDurationMs(clips[0]), 2000);
  assert.equal(getClipDurationMs(clips[1]), 1500);
  assert.deepEqual(getClipTimelineBounds(clips, 1), { startMs: 2000, endMs: 3500 });

  const midFirst = mapTimelineToSource(clips, 1000);
  assert.ok(midFirst);
  assert.equal(midFirst.clipIndex, 0);
  assert.equal(midFirst.sourceTimeMs, 3000);

  const midFreeze = mapTimelineToSource(clips, 2750);
  assert.ok(midFreeze);
  assert.equal(midFreeze.clipIndex, 1);
  assert.equal(midFreeze.sourceTimeMs, 5000);

  const dims169 = getCanvasDimensions('16:9', 1920, 1080, '1080p');
  assert.deepEqual(dims169, { width: 1920, height: 1080 });
  const dimsAutoOdd = getCanvasDimensions('auto', 1365, 768, '720p');
  assert.equal(dimsAutoOdd.width % 2, 0);
  assert.equal(dimsAutoOdd.height % 2, 0);
});

test('filenameUtils: sanitizes unsafe OS path characters, dots, and whitespace', () => {
  assert.equal(sanitizeExportFilename('  Release: v2.0 / Demo*?  ', '.MP4'), 'Release-v2.0-Demo.mp4');
  assert.equal(sanitizeExportFilename('...---...', 'gif'), 'framely-export.gif');
  assert.equal(sanitizeExportFilename('Hello\x00World', 'PNG'), 'Hello-World.png');
  assert.ok(sanitizeExportFilename('A'.repeat(120), 'webm').length <= 69);
});

test('presetUrlCodec: round-trip encoding, omits local blob ids, and rejects malformed/oversized hashes', () => {
  const sampleProject = {
    id: 'p1',
    title: 'Q4 Launch',
    createdAt: 1,
    updatedAt: 1,
    media: { screenBlobId: 'b1', width: 1920, height: 1080, durationMs: 5000, hasAudio: true, mimeType: 'video/mp4' },
    clips: [{ id: 'c1', sourceStartMs: 0, sourceEndMs: 5000, speed: 1 }],
    zoomSegments: [],
    canvasStyle: {
      aspectRatio: '16:9',
      backgroundType: 'image',
      gradientId: 'obsidian-aurora',
      solidColor: '#0C0C0E',
      customImageId: 'local-only-blob-id',
      customImageBlur: 8,
      noiseEnabled: true,
      paddingPercent: 7,
      borderRadius: 16,
      shadowIntensity: 0.7,
      insetBorder: true,
      macWindowChrome: true,
      macWindowTitle: 'Demo',
      motionBlurEnabled: true,
      deviceFrame: 'none',
      browserUrl: 'framely.works',
      tiltIntensity: 0,
      smartFollowCrop: true,
      springPhysics: { tension: 240, friction: 30, mass: 1 },
      sourceCrop: { top: 0, right: 0, bottom: 0, left: 0 },
    },
    webcamConfig: {
      enabled: false,
      corner: 'bottom-right',
      customX: 0.85,
      customY: 0.82,
      shape: 'circle',
      sizePercent: 18,
      borderWidth: 2,
      borderColor: '#FFFFFF',
      mirrored: false,
      shadowEnabled: true,
      autoShrinkOnZoom: true,
      bgMode: 'original',
      bgBlurStrength: 10,
      bgBackdropColor: '#0C0C0E',
    },
    audioConfig: {
      muted: false,
      volume: 1,
      voiceEnhance: true,
      noiseReduction: true,
      deEsser: false,
      autoLevel: true,
    },
  } as unknown as Project;

  const hash = encodePresetToHash(sampleProject);
  const decoded = decodePresetFromHash(hash);
  assert.ok(decoded);
  assert.equal(decoded.name, 'Q4 Launch');
  assert.equal((decoded.canvasStyle as { customImageId?: string }).customImageId, undefined);
  assert.equal(decodePresetFromHash('#preset=v1.not valid!!'), null);
  assert.equal(decodePresetFromHash('#other=123'), null);
});

test('archiveValidation: verifies store ZIP entries, CRC-32 checksums, traversal guards, and MIME checks', () => {
  const payload = new TextEncoder().encode('{"hello":"world"}');
  const validBuf = buildMinimalZip([{ name: 'project.json', bytes: payload }]);
  const parsed = parseStoreZipEntries(validBuf);
  assert.equal(new TextDecoder().decode(parsed.get('project.json')), '{"hello":"world"}');

  assert.throws(() => parseStoreZipEntries(new ArrayBuffer(10)), /empty or truncated/);
  assert.throws(
    () => parseStoreZipEntries(buildMinimalZip([{ name: '../evil.json', bytes: payload }])),
    /Unsafe file path/
  );
  assert.throws(
    () => parseStoreZipEntries(buildMinimalZip([{ name: 'project.json', bytes: payload, crcOverride: 0x12345678 }])),
    /CRC mismatch/
  );
  assert.throws(
    () => parseStoreZipEntries(buildMinimalZip([{ name: 'project.json', bytes: payload, compMethod: 8 }])),
    /Unsupported compressed/
  );

  assert.equal(isSafeMediaMime('video/mp4; codecs="avc1.640028"'), true);
  assert.equal(isSafeMediaMime('text/html'), false);
  assert.equal(isSafeMediaMime('application/javascript'), false);
});

test('supportConfig: preserves canonical Buy Me a Coffee, UPI, and repository URLs', () => {
  assert.equal(SUPPORT_CONFIG.buyMeACoffeeUrl, 'https://buymeacoffee.com/framely');
  assert.equal(SUPPORT_CONFIG.upiId, 'rhythmsanghi06@pingpay');
  assert.equal(SUPPORT_CONFIG.upiRecipientName, 'RHYTHM SANGHI');
  assert.equal(SUPPORT_CONFIG.githubRepoUrl, 'https://github.com/Rhythm-Sanghi/Framely');
  const uri = buildUpiPayUri();
  assert.ok(uri.includes('pa=rhythmsanghi06%40pingpay'));
  assert.ok(uri.includes('pn=RHYTHM+SANGHI'));
});

test('export names preserve framing and resolution for long Unicode titles', () => {
  for (const [aspectRatio, width, height, suffix] of [
    ['16:9', 1920, 1080, '16x9-1080p'], ['9:16', 1080, 1920, '9x16-1080p'],
    ['1:1', 1080, 1080, '1x1-1080p'], ['4:5', 720, 900, '4x5-720p'],
    ['auto', 3840, 2160, '16x9-2160p'], ['custom', 960, 720, '960x720'],
  ] as const) {
    const dims = { aspectRatio, width, height };
    assert.equal(visualExportStem('Meridian Lines', dims), 'Meridian-Lines-' + suffix);
    const name = sanitizeExportFilename(visualExportStem('🎬'.repeat(100), dims), 'webm');
    assert.ok(name.endsWith('-' + suffix + '.webm'));
    assert.ok(new TextEncoder().encode(name).length <= 255);
    assert.equal(name.includes('\uFFFD'), false);
  }
  assert.equal(visualExportStem('Clip', { width: 1280, height: 720, aspectRatio: '16:9' }, 480), 'Clip-480x270');
  assert.equal(sanitizeExportFilename('CON', 'wav'), '_CON.wav');
  assert.equal(sanitizeExportFilename('My Cut.MP4', 'mp4'), 'My-Cut.mp4');
  assert.equal(exportStem('東京 / Lesson', 'audio'), '東京-Lesson-audio');
});
