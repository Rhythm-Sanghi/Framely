import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_CANVAS_STYLE,
  DEFAULT_CAPTION_CONFIG,
  DEFAULT_WEBCAM_CONFIG,
  type Project,
} from '../../src/types/project.ts';
import { getCanvasDimensions } from '../../src/engine/compositor/timelineMath.ts';
import {
  applyNonDestructiveExportOverrides,
  estimateAudioOutputBytes,
  estimateConservativeOpfsRequirementBytes,
  estimateGifOutputBytes,
  normalizeExportQuality,
  probeExportCapabilities,
  resolveExportRange,
  resolveVideoBitrateBps,
  VALID_EXPORT_FPS,
  VALID_EXPORT_RESOLUTIONS,
  validateCustomBitrateMbps,
} from '../../src/engine/export/exportConfig.ts';
import {
  buildTimelineSubtitleCues,
  exportSubtitleBlob,
  serializeSubtitlesToSrt,
  serializeSubtitlesToVtt,
  serializeTranscriptToPlainText,
} from '../../src/engine/export/subtitlesExporter.ts';
import {
  buildWavHeaderBytes,
  encodePcmChunkToInt16Bytes,
} from '../../src/engine/export/audioOnlyExporter.ts';
import {
  validateCompletedOutput,
  verifyContainerSignature,
} from '../../src/engine/export/outputValidator.ts';
import {
  appendExportHistoryEntry,
  clearExportHistory,
  loadExportHistory,
  removeExportHistoryEntry,
} from '../../src/engine/export/exportHistory.ts';
import {
  loadCustomExportPresets,
  persistCustomExportPresets,
  PUBLISHING_EXPORT_PRESETS,
  sanitizeCustomExportPreset,
} from '../../src/engine/presets/exportPresets.ts';
import { estimateExportSizeRange } from '../../src/engine/export/webcodecsExporter.ts';

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

function makeFixtureProject(): Project {
  return {
    id: 'proj_phase5_unit',
    title: 'Phase 5 Demo: Export Test?',
    createdAt: 1000,
    updatedAt: 2000,
    media: {
      screenBlobId: 'blob_screen',
      width: 1920,
      height: 1080,
      durationMs: 12000,
      hasAudio: true,
      mimeType: 'video/mp4',
    },
    clips: [
      { id: 'c1', sourceStartMs: 0, sourceEndMs: 4000, speed: 1, transition: 'cut' },
      // Gap 4000..7000 was cut out in timeline!
      { id: 'c2', sourceStartMs: 7000, sourceEndMs: 12000, speed: 1, transition: 'crossfade', transitionDurationMs: 500 },
    ],
    zoomSegments: [],
    canvasStyle: { ...DEFAULT_CANVAS_STYLE, aspectRatio: '16:9' },
    webcamConfig: { ...DEFAULT_WEBCAM_CONFIG, enabled: false },
    audioConfig: { ...DEFAULT_AUDIO_CONFIG },
    captionConfig: { ...DEFAULT_CAPTION_CONFIG, enabled: true },
    transcript: [
      { id: 'w1', word: 'Hello', startMs: 500, endMs: 1000, isFiller: false },
      { id: 'w2', word: 'world', startMs: 1100, endMs: 1800, isFiller: false },
      // Deleted word should be ignored
      { id: 'w_del', word: 'secretcut', startMs: 2000, endMs: 2500, isFiller: false, deleted: true },
      // Word inside removed 4000..7000 clip gap MUST NOT leak into SRT/VTT
      { id: 'w_gap', word: 'leakedgap', startMs: 4500, endMs: 5800, isFiller: false },
      // Word in c2 (source 8000..9000 -> timeline 5000..6000) with Unicode & newline
      { id: 'w3', word: 'Résumé\nCafé', startMs: 8000, endMs: 9000, isFiller: false },
    ],
    chapters: [
      { id: 'ch1', timeMs: 0, title: 'Intro' },
      { id: 'ch2', timeMs: 4000, title: 'Deep Dive' },
    ],
  };
}

test('Export quality & bitrate hierarchy stays strictly monotonic across 720p..4k and 24..60fps', () => {
  for (const res of VALID_EXPORT_RESOLUTIONS) {
    for (const fps of VALID_EXPORT_FPS) {
      const draft = resolveVideoBitrateBps({ resolution: res, fps, quality: 'draft' }, 'mp4');
      const standard = resolveVideoBitrateBps({ resolution: res, fps, quality: 'standard' }, 'mp4');
      const high = resolveVideoBitrateBps({ resolution: res, fps, quality: 'high' }, 'mp4');
      const max = resolveVideoBitrateBps({ resolution: res, fps, quality: 'lossless' }, 'mp4');

      assert.ok(draft <= standard, `${res}@${fps} draft (${draft}) <= standard (${standard})`);
      assert.ok(standard < high, `${res}@${fps} standard (${standard}) < high (${high})`);
      assert.ok(high < max, `${res}@${fps} high (${high}) < maximum (${max})`);
    }
  }

  // 1440p resolves cleanly to 2560x1440 in 16:9
  assert.deepEqual(getCanvasDimensions('16:9', 1920, 1080, '1440p'), { width: 2560, height: 1440 });
  assert.equal(normalizeExportQuality('maximum'), 'lossless');
  assert.equal(validateCustomBitrateMbps(0.1, '4k', 60), 4);
  assert.equal(validateCustomBitrateMbps(250, '1080p', 30), 80);
});

test('Destination presets support 1440p/24..60fps and overrides never mutate saved project composition', () => {
  const project = makeFixtureProject();
  const modified = applyNonDestructiveExportOverrides(project, {
    aspectRatioOverride: '9:16',
    includeCaptions: false,
  });

  // Saved project remains 16:9 with captions enabled
  assert.equal(project.canvasStyle.aspectRatio, '16:9');
  assert.equal(project.captionConfig?.enabled, true);

  // Overridden view switches cleanly to 9:16 without burned captions
  assert.equal(modified.canvasStyle.aspectRatio, '9:16');
  assert.equal(modified.captionConfig?.enabled, false);

  // Built-in destination presets cover 4:5 portrait, 9:16 Reels/TikTok/Shorts, 1:1, 16:9, local archive
  assert.ok(PUBLISHING_EXPORT_PRESETS.some((p) => p.id === 'instagram-portrait' && p.aspectRatio === '4:5'));
  assert.ok(PUBLISHING_EXPORT_PRESETS.some((p) => p.id === 'archive-max' && p.resolution === '4k'));

  const customSanitized = sanitizeCustomExportPreset({
    id: 'cp_1',
    name: 'Cinema 24fps',
    aspectRatio: '16:9',
    format: 'mp4',
    resolution: '1440p',
    fps: 24,
    quality: 'custom',
    customBitrateMbps: 18,
  });
  assert.equal(customSanitized?.resolution, '1440p');
  assert.equal(customSanitized?.fps, 24);
  assert.equal(customSanitized?.customBitrateMbps, 18);
});

test('Selected timeline range & chapter resolution clamps cleanly without mutating project clips', () => {
  const project = makeFixtureProject();
  // Edited duration = 4000ms + 5000ms = 9000ms
  const full = resolveExportRange(project, undefined, 24);
  assert.equal(full.startMs, 0);
  assert.equal(full.endMs, 9000);
  assert.equal(full.durationMs, 9000);

  const chRange = resolveExportRange(
    project,
    { mode: 'chapter', startMs: 4000, endMs: 9000, label: 'Deep Dive' },
    30
  );
  assert.equal(chRange.mode, 'chapter');
  assert.ok(chRange.startMs >= 3990 && chRange.startMs <= 4010);
  assert.equal(chRange.endMs, 9000);

  // Inverted/out-of-bounds range is clamped cleanly
  const clamped = resolveExportRange(project, { mode: 'range', startMs: 12000, endMs: 200 }, 30);
  assert.ok(clamped.durationMs >= 250);
  assert.ok(clamped.endMs <= 9000);
  assert.equal(project.clips.length, 2);
});

test('Subtitle exporter omits cut-gap words, maps timeline edits, preserves Unicode & rebases selected ranges', () => {
  const project = makeFixtureProject();
  const srt = serializeSubtitlesToSrt(project.transcript!, project.clips);

  assert.doesNotMatch(srt, /secretcut/);
  assert.doesNotMatch(srt, /leakedgap/);
  assert.match(srt, /Hello world/);
  assert.match(srt, /00:00:00,500 --> 00:00:01,800/);
  // c2 started at source 7000ms -> timeline 4000ms; w3 (8000..9000ms) -> timeline 5000..6000ms!
  assert.match(srt, /00:00:05,000 --> 00:00:06,000/);
  assert.match(srt, /Résumé/);

  const vtt = serializeSubtitlesToVtt(project.transcript!, project.clips);
  assert.ok(vtt.startsWith('WEBVTT\n\n'));
  assert.match(vtt, /00:00:05\.000 --> 00:00:06\.000/);

  // Rebased sub-range [4000ms..9000ms] puts w3 at 00:00:01,000..00:00:02,000
  const rebasedSrt = serializeSubtitlesToSrt(project.transcript!, project.clips, {
    range: { startMs: 4000, endMs: 9000 },
  });
  assert.doesNotMatch(rebasedSrt, /Hello world/);
  assert.match(rebasedSrt, /00:00:01,000 --> 00:00:02,000/);

  const txt = serializeTranscriptToPlainText(project.transcript!, project.clips, {
    includeTimestampsInTxt: true,
  });
  assert.match(txt, /\[00:00:00\] Hello world/);

  const blobRes = exportSubtitleBlob(project, 'srt');
  assert.equal(blobRes.cueCount, 2);
  assert.ok(blobRes.blob.size > 20);

  // Empty/deleted-only transcript throws helpful error rather than emitting blank file
  assert.throws(
    () =>
      exportSubtitleBlob(
        { ...project, transcript: [{ id: 'd', word: 'x', startMs: 0, endMs: 500, isFiller: false, deleted: true }] },
        'srt'
      ),
    /No active subtitle cues/i
  );

  // Duplicated clips replicate active cues cleanly across both timeline instances
  const dupCues = buildTimelineSubtitleCues(
    [{ id: 'w1', word: 'Repeat', startMs: 500, endMs: 1200, isFiller: false }],
    [
      { id: 'c1', sourceStartMs: 0, sourceEndMs: 2000, speed: 1 },
      { id: 'c1_dup', sourceStartMs: 0, sourceEndMs: 2000, speed: 1 },
    ]
  );
  assert.equal(dupCues.length, 2);
  assert.equal(dupCues[1].startMs, 2500);
});

test('WAV PCM header and int16 sample encoder produce valid RIFF/WAVE binary payloads', async () => {
  const sampleRate = 44100;
  const channels = 2;
  const sampleCount = 4410; // 0.1s
  const left = new Float32Array(sampleCount).fill(0.5);
  const right = new Float32Array(sampleCount).fill(-0.5);

  const header = buildWavHeaderBytes(sampleCount, sampleRate, channels, 16);
  const pcm = encodePcmChunkToInt16Bytes(left, right, 0, sampleCount, channels);
  assert.equal(header.byteLength, 44);
  assert.equal(pcm.byteLength, sampleCount * channels * 2);

  const view = new DataView(header.buffer);
  assert.equal(String.fromCharCode(...header.slice(0, 4)), 'RIFF');
  assert.equal(view.getUint32(4, true), 36 + pcm.byteLength);
  assert.equal(String.fromCharCode(...header.slice(8, 12)), 'WAVE');
  assert.equal(view.getUint16(22, true), 2);
  assert.equal(view.getUint32(24, true), 44100);

  const wavBlob = new Blob([new Uint8Array(header), new Uint8Array(pcm)], { type: 'audio/wav' });
  const validation = await validateCompletedOutput(wavBlob, 'wav');
  assert.equal(validation.status, 'valid');
  assert.equal(validation.signatureVerified, true);
});

test('Output validator inspects only header/trailer slices and rejects empty or corrupt containers', async () => {
  const emptyCheck = await verifyContainerSignature(new Blob([], { type: 'video/mp4' }), 'mp4');
  assert.equal(emptyCheck.ok, false);

  // Ensure multi-MB MP4 signature check NEVER invokes full blob.arrayBuffer()
  const rawMp4 = new Blob([new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109])], {
    type: 'video/mp4',
  });
  let fullArrayBufferCalled = false;
  const proxied = new Proxy(rawMp4, {
    get(target, prop) {
      if (prop === 'arrayBuffer') {
        return () => {
          fullArrayBufferCalled = true;
          throw new Error('Validator must slice headers instead of calling full blob.arrayBuffer()');
        };
      }
      const val = Reflect.get(target, prop);
      return typeof val === 'function' ? val.bind(target) : val;
    },
  });
  const mp4Validation = await validateCompletedOutput(proxied, 'mp4');
  assert.equal(fullArrayBufferCalled, false);
  assert.equal(mp4Validation.status, 'valid');

  const corruptGif = new Blob([new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x00, 0x00])], {
    type: 'image/gif',
  });
  assert.equal((await validateCompletedOutput(corruptGif, 'gif')).status, 'invalid');
});

test('Output size/storage estimates, capability exclusions, and export history persistence behave safely', async () => {
  const vidRange = estimateExportSizeRange(
    10_000,
    { resolution: '1080p', fps: 60, quality: 'high' },
    true,
    'mp4'
  );
  const customRange = estimateExportSizeRange(
    10_000,
    { resolution: '1080p', fps: 60, quality: 'custom', customBitrateMbps: 24 },
    true,
    'mp4'
  );
  assert.ok(customRange.highBytes > vidRange.highBytes);
  assert.ok(estimateConservativeOpfsRequirementBytes(vidRange.highBytes) > vidRange.highBytes);

  const wavEst = estimateAudioOutputBytes(10_000, 'wav', 48000, 2);
  assert.equal(wavEst, 44 + 10 * 48000 * 2 * 2);
  const gifEst = estimateGifOutputBytes(5000, 720, 15);
  assert.ok(gifEst.highBytes > gifEst.lowBytes);

  const caps = await probeExportCapabilities('1080p', 60);
  assert.match(caps.excludedFormatsReason.av1, /excluded/i);
  assert.match(caps.excludedFormatsReason.ffmpegWasm, /CSp|FFmpeg/i);

  const originalLS = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    value: makeMemoryStorage(),
    configurable: true,
    writable: true,
  });
  try {
    clearExportHistory();
    appendExportHistoryEntry({
      id: 'h1',
      projectId: 'p1',
      projectTitle: 'Proj',
      filename: 'proj.mp4',
      format: 'mp4',
      durationMs: 4000,
      fileSizeBytes: 512000,
      status: 'completed',
      completedAt: Date.now(),
    });
    assert.equal(loadExportHistory().length, 1);
    removeExportHistoryEntry('h1');
    assert.equal(loadExportHistory().length, 0);

    persistCustomExportPresets([]);
    assert.deepEqual(loadCustomExportPresets(), []);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLS,
      configurable: true,
      writable: true,
    });
  }
});
