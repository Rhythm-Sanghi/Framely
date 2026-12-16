import test from 'node:test';
import assert from 'node:assert/strict';

import {
  shiftChaptersForCuts,
  shiftSegmentsForCuts,
  shiftTimelinePointForCuts,
} from '../../src/engine/compositor/timelineMath.ts';
import { sanitizeCustomExportPreset } from '../../src/engine/presets/exportPresets.ts';
import { computeEnvelopeGain } from '../../src/engine/audio/audioProcessor.ts';
import {
  collectProjectBlobIds,
  ensureProjectDefaults,
  MAX_PROJECT_SNAPSHOTS,
  type ChapterMarker,
  type Project,
} from '../../src/types/project.ts';

test('timelineMath: chapter and segment alignment across removed ranges', () => {
  const cuts = [{ startTimeMs: 2000, endTimeMs: 5000 }]; // 3000ms removed out of 10000ms -> 7000ms remaining
  const newTotalMs = 7000;

  assert.equal(shiftTimelinePointForCuts(1000, cuts, newTotalMs), 1000);
  assert.equal(shiftTimelinePointForCuts(3500, cuts, newTotalMs), 2000);
  assert.equal(shiftTimelinePointForCuts(6500, cuts, newTotalMs), 3500);

  const chapters: ChapterMarker[] = [
    { id: 'c1', timeMs: 1200, title: 'Intro' },
    { id: 'c2', timeMs: 3200, title: 'Seam boundary' },
    { id: 'c3', timeMs: 7000, title: 'Demo' },
  ];
  const shiftedCh = shiftChaptersForCuts(chapters, cuts, newTotalMs) ?? [];
  assert.deepEqual(
    shiftedCh.map((c) => ({ id: c.id, timeMs: c.timeMs })),
    [
      { id: 'c1', timeMs: 1200 },
      { id: 'c2', timeMs: 2000 },
      { id: 'c3', timeMs: 4000 },
    ]
  );

  const shiftedSegs = shiftSegmentsForCuts(
    [
      { id: 's1', startTimeMs: 1500, endTimeMs: 2500 }, // survives at 1500..2000 (500ms >= 200ms)
      { id: 's2', startTimeMs: 2200, endTimeMs: 4500 }, // completely inside cut -> 0ms -> dropped
      { id: 's3', startTimeMs: 6000, endTimeMs: 8000 }, // shifts to 3000..5000
    ],
    cuts,
    newTotalMs
  );
  assert.deepEqual(shiftedSegs, [
    { id: 's1', startTimeMs: 1500, endTimeMs: 2000 },
    { id: 's3', startTimeMs: 3000, endTimeMs: 5000 },
  ]);
});

test('exportPresets: sanitizeCustomExportPreset validates and normalizes stored values', () => {
  assert.equal(sanitizeCustomExportPreset(null), null);
  assert.equal(sanitizeCustomExportPreset({ name: '   ', id: 'abc' }), null);

  const valid = sanitizeCustomExportPreset({
    id: 'custom_1',
    name: '  YouTube 4K60  ',
    aspectRatio: '16:9',
    format: 'mp4',
    resolution: '4k',
    fps: 60,
    quality: 'lossless',
    createdAt: 100,
    updatedAt: 200,
  });
  assert.ok(valid);
  assert.equal(valid.name, 'YouTube 4K60');
  assert.equal(valid.resolution, '4k');
  assert.equal(valid.fps, 60);

  const corrupted = sanitizeCustomExportPreset({
    id: 'custom_2',
    name: 'Fallback Check',
    aspectRatio: '99:1',
    format: 'avi',
    resolution: '8k',
    fps: 120,
    quality: 'ultra',
    gifWidth: 9999,
    gifFps: 99,
  });
  assert.ok(corrupted);
  assert.equal(corrupted.aspectRatio, '16:9');
  assert.equal(corrupted.format, 'mp4');
  assert.equal(corrupted.resolution, '1080p');
  assert.equal(corrupted.fps, 60);
  assert.equal(corrupted.quality, 'high');
  assert.equal(corrupted.gifWidth, 720);
  assert.equal(corrupted.gifFps, 15);
});

test('audioProcessor: computeEnvelopeGain handles fade-in, fade-out, short clips, and clip volume', () => {
  assert.equal(computeEnvelopeGain(0, 10000, { fadeInMs: 1000, fadeOutMs: 1000 }, 1), 0);
  assert.equal(computeEnvelopeGain(500, 10000, { fadeInMs: 1000, fadeOutMs: 1000 }, 1), 0.5);
  assert.equal(computeEnvelopeGain(5000, 10000, { fadeInMs: 1000, fadeOutMs: 1000 }, 0.6), 0.6);
  assert.equal(computeEnvelopeGain(9500, 10000, { fadeInMs: 1000, fadeOutMs: 1000 }, 1), 0.5);
  assert.equal(computeEnvelopeGain(10000, 10000, { fadeInMs: 1000, fadeOutMs: 1000 }, 1), 0);

  // Short clip (1000ms total) with 2000ms requested fade-in clamps to half duration (500ms)
  assert.equal(computeEnvelopeGain(250, 1000, { fadeInMs: 2000, fadeOutMs: 0 }, 1), 0.5);
  assert.equal(computeEnvelopeGain(500, 1000, { fadeInMs: 2000, fadeOutMs: 0 }, 1), 1);
});

test('project schema: backward compatibility & collectProjectBlobIds including snapshots', () => {
  const legacyRaw = {
    id: 'proj_legacy',
    title: 'Legacy V1 Project',
    createdAt: 1000,
    updatedAt: 2000,
    media: {
      screenBlobId: 'blob_screen_1',
      webcamBlobId: 'blob_cam_1',
      width: 1920,
      height: 1080,
      durationMs: 6000,
      hasAudio: true,
      mimeType: 'video/mp4',
    },
    clips: [
      { id: 'c1', sourceStartMs: 0, sourceEndMs: 3000, speed: 1, sourceBlobId: 'blob_extra_1' },
    ],
    zoomSegments: [],
    canvasStyle: {
      aspectRatio: '16:9',
      backgroundType: 'gradient',
      gradientId: 'obsidian-aurora',
      paddingPx: 48,
      borderRadiusPx: 14,
      shadowBlurPx: 32,
      frameStyle: 'none',
    },
    brandWatermark: {
      enabled: true,
      logoBlobId: 'blob_wm_1',
      labelText: 'Framely',
      corner: 'bottom-left',
      opacity: 0.7,
    },
    webcamConfig: {
      enabled: true,
      composition: 'pip',
      shape: 'circle',
      corner: 'bottom-right',
      sizePercent: 22,
      mirror: true,
    },
    audioConfig: {
      voiceEnhance: false,
      noiseReduction: false,
      autoLevel: false,
      volume: 1,
      muted: false,
      silenceThresholdDb: -42,
      minSilenceMs: 700,
    },
    snapshots: [
      {
        id: 'snap_1',
        name: 'Snapshot 1',
        createdAt: 1500,
        canvasStyle: {
          aspectRatio: '16:9',
          backgroundType: 'custom-image',
          customImageId: 'blob_snap_bg',
          gradientId: 'obsidian-aurora',
          paddingPx: 48,
          borderRadiusPx: 14,
          shadowBlurPx: 32,
          frameStyle: 'none',
        },
        webcamConfig: {
          enabled: true,
          composition: 'pip',
          shape: 'circle',
          corner: 'bottom-right',
          sizePercent: 22,
          mirror: true,
        },
        audioConfig: {
          voiceEnhance: false,
          noiseReduction: false,
          autoLevel: false,
          volume: 1,
          muted: false,
          silenceThresholdDb: -42,
          minSilenceMs: 700,
        },
        clips: [{ id: 'c1', sourceStartMs: 0, sourceEndMs: 3000, speed: 1 }],
        zoomSegments: [],
      },
    ],
  } as unknown as Project;

  const normalized = ensureProjectDefaults(legacyRaw);
  assert.equal(normalized.audioConfig.fadeInMs, 0);
  assert.equal(normalized.audioConfig.fadeOutMs, 0);
  assert.ok(normalized.webcamConfig.aspectPlacements?.['16:9']);
  assert.ok(MAX_PROJECT_SNAPSHOTS >= 8);

  const blobIds = collectProjectBlobIds(normalized);
  assert.ok(blobIds.includes('blob_screen_1'));
  assert.ok(blobIds.includes('blob_cam_1'));
  assert.ok(blobIds.includes('blob_extra_1'));
  assert.ok(blobIds.includes('blob_wm_1'));
  assert.ok(blobIds.includes('blob_snap_bg'));
});
