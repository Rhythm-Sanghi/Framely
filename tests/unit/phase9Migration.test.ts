import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  collectProjectBlobIds,
  ensureProjectDefaults,
  DEFAULT_CANVAS_STYLE,
  DEFAULT_WEBCAM_CONFIG,
  type Project,
} from '../../src/types/project.ts';

function buildV211BaseProject(overrides: Partial<Project> = {}): Project {
  // Saved by dd890ce in an isolated v2.1.1 build, with a fixed update time.
  const legacy = JSON.parse(readFileSync('tests/fixtures/project-v2.1.1.json', 'utf8'));
  return { ...legacy, ...overrides };
}

test('v2.1.1 backward compatibility: migrates screen, camera, voice, import, captions, zooms, styles, aspects, privacy, and voiceovers cleanly and idempotently', () => {
  const variants: Project[] = [
    buildV211BaseProject({ id: 'v211_screen' }),
    buildV211BaseProject({
      id: 'v211_camera',
      media: {
        screenBlobId: 'blob_cam_main',
        webcamBlobId: 'blob_cam_pip',
        captureSource: 'camera',
        width: 1280,
        height: 720,
        durationMs: 8000,
        hasAudio: true,
        mimeType: 'video/webm',
      },
      webcamConfig: { ...DEFAULT_WEBCAM_CONFIG, enabled: true, sizePercent: 28 },
    }),
    buildV211BaseProject({
      id: 'v211_voice',
      media: {
        screenBlobId: 'blob_voice_wav',
        captureSource: 'audio',
        width: 1280,
        height: 720,
        durationMs: 5000,
        hasAudio: true,
        mimeType: 'audio/webm',
      },
    }),
    buildV211BaseProject({
      id: 'v211_import',
      media: {
        screenBlobId: 'blob_imp_mp4',
        captureSource: 'import',
        width: 1920,
        height: 1080,
        durationMs: 10000,
        hasAudio: true,
        mimeType: 'video/mp4',
      },
    }),
    buildV211BaseProject({
      id: 'v211_captions_default',
      transcript: [{ id: 'w2', word: 'Hello', startMs: 100, endMs: 600, isFiller: false }],
      captionConfig: { ...buildV211BaseProject().captionConfig!, verticalPosition: 85 },
    }),
    buildV211BaseProject({
      id: 'v211_captions_custom_pos',
      captionConfig: { ...buildV211BaseProject().captionConfig!, verticalPosition: 62 },
    }),
    buildV211BaseProject({
      id: 'v211_zooms',
      zoomSegments: [
        { id: 'z_manual', startTimeMs: 500, endTimeMs: 2500, scale: 2, targetX: 0.4, targetY: 0.3, preset: 'snappy' },
        { id: 'z_auto', startTimeMs: 4000, endTimeMs: 6500, scale: 1.6, targetX: 0.7, targetY: 0.6, preset: 'smooth' },
      ],
    }),
    buildV211BaseProject({
      id: 'v211_styled',
      canvasStyle: { ...DEFAULT_CANVAS_STYLE, backgroundType: 'image', customImageId: 'blob_bg_img' },
      brandWatermark: { enabled: true, logoBlobId: 'blob_logo', corner: 'top-right', sizePx: 44, opacity: 0.85 },
    }),
    buildV211BaseProject({ id: 'v211_9_16', canvasStyle: { ...DEFAULT_CANVAS_STYLE, aspectRatio: '9:16' } }),
    buildV211BaseProject({ id: 'v211_1_1', canvasStyle: { ...DEFAULT_CANVAS_STYLE, aspectRatio: '1:1' } }),
    buildV211BaseProject({
      id: 'v211_privacy_masks',
      annotations: [
        { id: 'a_priv', type: 'privacy-solid', text: '', x: 0.5, y: 0.5, width: 0.2, height: 0.08, startTimeMs: 200, endTimeMs: 2200, color: '#09090b' },
      ],
    }),
    buildV211BaseProject({
      id: 'v211_voiceover',
      voiceoverClips: [{ id: 'vo_1', blobId: 'blob_vo_1', startTimeMs: 1000, durationMs: 3000, volume: 1 }],
    }),
  ];

  for (const legacy of variants) {
    const firstPass = ensureProjectDefaults(legacy);
    const secondPass = ensureProjectDefaults(firstPass);

    assert.deepEqual(secondPass, firstPass, `Migration for ${legacy.id} must be idempotent`);
    assert.equal(firstPass.media.screenBlobId, legacy.media.screenBlobId);
    assert.deepEqual(firstPass.clips, legacy.clips);
    assert.deepEqual(firstPass.zoomSegments, legacy.zoomSegments);
    assert.deepEqual(firstPass.transcript, legacy.transcript);
    assert.deepEqual(firstPass.annotations, legacy.annotations);
    assert.deepEqual(firstPass.layoutSegments, legacy.layoutSegments);
    assert.deepEqual(firstPass.voiceoverClips, legacy.voiceoverClips);
    assert.deepEqual(collectProjectBlobIds(firstPass), collectProjectBlobIds(legacy));
    assert.equal(firstPass.audioConfig.volume, 0);
    assert.equal(firstPass.musicTrack?.volume, 0);
    assert.equal(firstPass.webcamConfig.mirrored, legacy.webcamConfig.mirrored);
    assert.equal(firstPass.fps, 30);
    assert.equal(firstPass.snappingEnabled, true);
    assert.equal(firstPass.canvasStyle.aspectRatio, legacy.canvasStyle.aspectRatio);

    if (legacy.id === 'v211_captions_default') {
      assert.equal(firstPass.captionConfig?.safeAreaAware, true);
    } else if (legacy.id === 'v211_captions_custom_pos') {
      assert.equal(firstPass.captionConfig?.safeAreaAware, false);
    }

    const blobIds = collectProjectBlobIds(firstPass);
    assert.ok(blobIds.includes(legacy.media.screenBlobId));
  }

  // Defensive handling of partially corrupted arrays without destroying project identity or media
  const malformed = buildV211BaseProject({
    id: 'v211_partial_corrupt',
    clips: undefined as unknown as Project['clips'],
    zoomSegments: undefined as unknown as Project['zoomSegments'],
  });
  const recovered = ensureProjectDefaults(malformed);
  assert.equal(recovered.media.screenBlobId, malformed.media.screenBlobId);
  assert.deepEqual(recovered.clips, []);
  assert.deepEqual(recovered.zoomSegments, []);
});

test('a damaged zoom is repaired before rendering while valid zeros and disabled settings survive', () => {
  const legacy = buildV211BaseProject({ snappingEnabled: false });
  Reflect.deleteProperty(legacy.zoomSegments[0], 'scale');
  const project = ensureProjectDefaults(legacy);
  assert.equal(project.zoomSegments[0].scale, 1.5);
  assert.equal(project.zoomSegments[0].targetX, 0);
  assert.equal(project.snappingEnabled, false);
  assert.equal(project.canvasStyle.paddingPercent, 0);
  assert.deepEqual(ensureProjectDefaults(project), project);
});
