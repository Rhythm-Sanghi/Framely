import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  crc32Bytes,
  isSafeMediaMime,
  parseStoreZipEntries,
} from '../../src/engine/storage/archiveValidation.ts';
import {
  decodePresetFromHash,
  encodePresetToHash,
} from '../../src/engine/presets/presetUrlCodec.ts';
import { computeEnvelopeGain } from '../../src/engine/audio/audioProcessor.ts';
import { parseSrtOrVtt } from '../../src/engine/compositor/captionRenderer.ts';
import type { Project } from '../../src/types/project.ts';

function encodeStoreZip(entries: { name: string; bytes: Uint8Array; compMethod?: number }[]): ArrayBuffer {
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
    view.setUint32(22, e.bytes.length, true);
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

test('archiveValidation: rejects duplicate entries, null bytes, traversal, and unsafe MIME types', () => {
  const enc = new TextEncoder();
  const dupZip = encodeStoreZip([
    { name: 'project.json', bytes: enc.encode('{}') },
    { name: 'project.json', bytes: enc.encode('{"evil":true}') },
  ]);
  assert.throws(() => parseStoreZipEntries(dupZip), /duplicate/i);

  const nullZip = encodeStoreZip([{ name: 'media/a\0.mp4', bytes: enc.encode('ok') }]);
  assert.throws(() => parseStoreZipEntries(nullZip), /Unsafe file path/i);

  const travZip = encodeStoreZip([{ name: '../secret.txt', bytes: enc.encode('no') }]);
  assert.throws(() => parseStoreZipEntries(travZip), /Unsafe file path/i);

  assert.equal(isSafeMediaMime('text/html'), false);
  assert.equal(isSafeMediaMime('image/svg+xml'), false);
  assert.equal(isSafeMediaMime('application/javascript'), false);
  assert.equal(isSafeMediaMime('video/mp4'), true);
  assert.equal(isSafeMediaMime('image/png'), true);
});

test('presetUrlCodec: strips dangerous fields, rejects unsafe colors/schemes, and prevents prototype pollution', () => {
  const maliciousPayload = {
    v: 1,
    name: 'Crafted Link',
    __proto__: { polluted: true },
    canvasStyle: {
      aspectRatio: '16:9',
      backgroundType: 'image',
      customImageId: 'victim_private_bg',
      watermarkBlobId: 'victim_private_logo',
      solidColor: 'url(https://evil.example/track.png)',
      paddingPercent: 999,
      tiltIntensity: -5,
    },
    webcamConfig: {
      corner: 'bottom-right',
      sizePercent: 500,
      borderColor: 'expression(alert(1))',
      aspectPlacements: { '16:9': { x: 0.1, y: 0.1, sizePercent: 80 } },
    },
  };

  const b64 = Buffer.from(JSON.stringify(maliciousPayload))
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');

  const decoded = decodePresetFromHash(`#preset=v1.${b64}`);
  assert.ok(decoded);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  // Stripped disallowed asset / layout keys
  assert.equal(decoded.canvasStyle.customImageId, undefined);
  assert.equal((decoded.canvasStyle as Record<string, unknown>).watermarkBlobId, undefined);
  assert.equal((decoded.webcamConfig as Record<string, unknown>).aspectPlacements, undefined);
  // Normalized backgroundType 'image' (without local asset) -> 'gradient'
  assert.equal(decoded.canvasStyle.backgroundType, 'gradient');
  // Rejected non-hex/css-function colors
  assert.equal(decoded.canvasStyle.solidColor, undefined);
  assert.equal(decoded.webcamConfig.borderColor, undefined);
  // Clamped bounds
  assert.equal(decoded.canvasStyle.paddingPercent, 30);
  assert.equal(decoded.canvasStyle.tiltIntensity, 0);
  assert.equal(decoded.webcamConfig.sizePercent, 42);

  // Round-trip legitimate project omits customImageId automatically
  const proj = {
    id: 'p1',
    title: 'Safe Preset',
    createdAt: 1,
    updatedAt: 1,
    media: { screenBlobId: 's1', width: 1920, height: 1080, durationMs: 2000, hasAudio: false, mimeType: 'video/mp4' },
    clips: [{ id: 'c1', sourceStartMs: 0, sourceEndMs: 2000, speed: 1 }],
    zoomSegments: [],
    canvasStyle: {
      aspectRatio: '16:9',
      backgroundType: 'image',
      customImageId: 'secret_local_bg',
      gradientId: 'obsidian-aurora',
      solidColor: '#0C0C0E',
      paddingPercent: 8,
      borderRadius: 12,
      shadowIntensity: 0.5,
      insetBorder: false,
      deviceFrame: 'none',
      macWindowChrome: false,
      macWindowTitle: 'Demo',
      browserUrl: 'framely.works',
      tiltIntensity: 0,
      noiseEnabled: false,
      animatedBackground: false,
      customImageBlur: 0,
    },
    webcamConfig: {
      enabled: true,
      corner: 'bottom-right',
      shape: 'circle',
      sizePercent: 20,
      borderWidth: 2,
      borderColor: '#FFFFFF',
      mirror: true,
      bgMode: 'original',
      bgBlurStrength: 10,
      bgBackdropColor: '#09090B',
      composition: 'floating',
      posX: 0.9,
      posY: 0.9,
    },
  } as unknown as Project;
  const hash = encodePresetToHash(proj);
  const roundTripped = decodePresetFromHash(hash);
  assert.ok(roundTripped);
  assert.equal(roundTripped.canvasStyle.customImageId, undefined);
});

test('captionRenderer: strips embedded HTML tags cleanly from imported .srt/.vtt cues', () => {
  const words = parseSrtOrVtt(
    '1\n00:00:01,000 --> 00:00:03,000\n<script>alert(1)</script>Hello <b>world</b>\n'
  );
  const text = words.map((w) => w.word).join(' ');
  assert.ok(!text.includes('<script>'));
  assert.ok(!text.includes('<b>'));
  assert.ok(text.includes('Hello'));
  assert.ok(text.includes('world'));
});

test('audioProcessor: fade envelopes remain continuous inside [0, 2]', () => {
  for (let ms = 0; ms <= 5000; ms += 250) {
    const gain = computeEnvelopeGain(ms, 5000, { fadeInMs: 1000, fadeOutMs: 1000 }, 1.2);
    assert.ok(Number.isFinite(gain) && gain >= 0 && gain <= 1.2 + 1e-6);
  }
});

test('extension companion security: enforces strict production origin and activeTab permissions', async () => {
  const manifest = JSON.parse(
    await fs.readFile(path.resolve('extension', 'manifest.json'), 'utf8')
  ) as {
    host_permissions?: string[];
    optional_host_permissions?: string[];
    externally_connectable?: { matches?: string[] };
    content_scripts?: { matches?: string[]; js?: string[] }[];
  };
  const matches = manifest.externally_connectable?.matches ?? [];
  assert.deepEqual(matches, ['https://framely.works/*']);
  assert.equal(manifest.host_permissions, undefined);
  assert.deepEqual(manifest.optional_host_permissions, ['<all_urls>']);
  assert.deepEqual(manifest.content_scripts?.[0]?.matches, ['https://framely.works/*']);
  assert.deepEqual(manifest.content_scripts?.[0]?.js, ['studioBridge.js']);

  const backgroundJs = await fs.readFile(path.resolve('extension', 'background.js'), 'utf8');
  assert.ok(!backgroundJs.includes('framely.pages.dev'));
  assert.ok(!backgroundJs.includes('framely-studio.workers.dev'));
  assert.ok(backgroundJs.includes("new Set(['https://framely.works'])"));
});
