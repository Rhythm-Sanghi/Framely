import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeFloatingCameraBox,
  computeSplitOrPresenterRegions,
  hasLegacyPresetLayoutSegments,
  resolveAspectCameraPlacement,
  resolveCompositionLayoutForAspect,
  resolveSceneLayout,
} from '../../src/engine/compositor/cameraLayout.ts';
import {
  applyLookRecipe,
  findLookRecipe,
  LOOK_RECIPES,
  PURPOSE_LOOKS,
  removeLookFromProject,
  restorePreviousAppearance,
} from '../../src/engine/presets/lookRecipes.ts';
import { drawCaptions, exportTranscriptToSrt } from '../../src/engine/compositor/captionRenderer.ts';
import { isWordTimingUnsupported, readWhisperTimings } from '../../src/engine/compositor/whisperTimings.ts';
import { PUBLISHING_EXPORT_PRESETS } from '../../src/engine/presets/exportPresets.ts';
import { useProjectStore } from '../../src/store/useProjectStore.ts';
import {
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_CANVAS_STYLE,
  DEFAULT_CAPTION_CONFIG,
  DEFAULT_WEBCAM_CONFIG,
  ensureProjectDefaults,
  type Project,
} from '../../src/types/project.ts';

function createScreenWebcamProject(overrides?: Partial<Project>): Project {
  const base: Project = {
    id: 'test_proj_cam',
    title: 'Screen + Webcam Fixture',
    createdAt: 1000,
    updatedAt: 1000,
    media: {
      screenBlobId: 'blob_screen_1',
      webcamBlobId: 'blob_webcam_1',
      width: 1920,
      height: 1080,
      durationMs: 6000,
      hasAudio: true,
      mimeType: 'video/mp4',
    },
    clips: [
      { id: 'c1', sourceStartMs: 0, sourceEndMs: 3000, speed: 1 },
      { id: 'c2', sourceStartMs: 3000, sourceEndMs: 6000, speed: 1.25 },
    ],
    zoomSegments: [
      { id: 'z1', startTimeMs: 500, endTimeMs: 2000, scale: 1.7, targetX: 0.4, targetY: 0.5, preset: 'snappy' },
    ],
    canvasStyle: { ...DEFAULT_CANVAS_STYLE },
    webcamConfig: {
      ...DEFAULT_WEBCAM_CONFIG,
      enabled: true,
      corner: 'bottom-right',
      sizePercent: 18,
      shape: 'circle',
    },
    audioConfig: { ...DEFAULT_AUDIO_CONFIG, voiceEnhance: false },
    captionConfig: { ...DEFAULT_CAPTION_CONFIG, enabled: true, preset: 'apple-minimal' },
    ...overrides,
  };
  return ensureProjectDefaults(base);
}

test('1 & 2: 16:9 -> 9:16 -> 16:9 restores original camera config and avoids cumulative scaling', () => {
  useProjectStore.temporal.getState().clear();
  const initial = createScreenWebcamProject();
  useProjectStore.getState().setProject(initial);

  const origBox169 = computeFloatingCameraBox(
    1280,
    720,
    useProjectStore.getState().project!.webcamConfig,
    resolveAspectCameraPlacement(useProjectStore.getState().project!)
  );

  // Switch to 9:16 and customize 9:16 camera placement & composition independently
  useProjectStore.getState().updateCanvasStyle({ aspectRatio: '9:16' });
  useProjectStore.getState().updateWebcamConfig({
    corner: 'custom',
    customX: 0.5,
    customY: 0.78,
    sizePercent: 26,
    shape: 'vertical',
  });
  useProjectStore.getState().setCompositionLayout('vertical-stack');

  // Switch back to 16:9 -> original 16:9 placement & composition must restore intact
  useProjectStore.getState().updateCanvasStyle({ aspectRatio: '16:9' });
  const restored = useProjectStore.getState().project!;
  const placement169 = resolveAspectCameraPlacement(restored);
  assert.equal(placement169.corner, 'bottom-right');
  assert.equal(placement169.sizePercent, 18);
  assert.equal(placement169.shape, 'circle');
  assert.equal(resolveCompositionLayoutForAspect(restored, '16:9'), 'floating');

  // Repeated format switching (20 cycles) causes zero cumulative camera scaling
  for (let i = 0; i < 20; i++) {
    useProjectStore.getState().updateCanvasStyle({ aspectRatio: i % 2 === 0 ? '9:16' : '16:9' });
  }
  useProjectStore.getState().updateCanvasStyle({ aspectRatio: '16:9' });
  const afterLoop = useProjectStore.getState().project!;
  const finalBox169 = computeFloatingCameraBox(
    1280,
    720,
    afterLoop.webcamConfig,
    resolveAspectCameraPlacement(afterLoop)
  );
  assert.equal(Math.round(finalBox169.width), Math.round(origBox169.width));
  assert.equal(Math.round(finalBox169.height), Math.round(origBox169.height));
  assert.equal(resolveAspectCameraPlacement(afterLoop).sizePercent, 18);

  // Switching back to 9:16 retains the 9:16 override
  useProjectStore.getState().updateCanvasStyle({ aspectRatio: '9:16' });
  const p916 = useProjectStore.getState().project!;
  assert.equal(resolveAspectCameraPlacement(p916).sizePercent, 26);
  assert.equal(resolveAspectCameraPlacement(p916).shape, 'vertical');
  assert.equal(resolveCompositionLayoutForAspect(p916, '9:16'), 'vertical-stack');
});

test('3 & 5 & 6: Changing or removing Studio Look never alters camera, timeline edits, captions, or audio', () => {
  useProjectStore.temporal.getState().clear();
  const proj = createScreenWebcamProject({
    captionConfig: { ...DEFAULT_CAPTION_CONFIG, enabled: true, preset: 'editorial-clean', fontSize: 30 },
    audioConfig: { ...DEFAULT_AUDIO_CONFIG, volume: 1.2, voiceEnhance: true },
  });
  useProjectStore.getState().setProject(proj);

  for (const look of LOOK_RECIPES) {
    useProjectStore.getState().applyLook(look.id);
    const cur = useProjectStore.getState().project!;
    assert.equal(cur.canvasStyle.aspectRatio, '16:9');
    assert.equal(cur.webcamConfig.sizePercent, 18);
    assert.equal(cur.webcamConfig.corner, 'bottom-right');
    assert.equal(cur.layoutSegments?.length ?? 0, 0);
    assert.equal(cur.clips.length, 2);
    assert.equal(cur.zoomSegments.length, 1);
    assert.equal(cur.captionConfig?.preset, 'editorial-clean');
    assert.equal(cur.audioConfig.volume, 1.2);
  }

  // Remove look preserves timeline edits, media, camera, captions, and audio
  useProjectStore.getState().applyLook('periwinkle');
  useProjectStore.getState().removeLook();
  const afterRemove = useProjectStore.getState().project!;
  assert.equal(afterRemove.appliedLook, null);
  assert.equal(afterRemove.canvasStyle.paddingPercent, 0);
  assert.equal(afterRemove.media.webcamBlobId, 'blob_webcam_1');
  assert.equal(afterRemove.clips.length, 2);
  assert.equal(afterRemove.zoomSegments.length, 1);
  assert.equal(afterRemove.webcamConfig.sizePercent, 18);
  assert.equal(afterRemove.captionConfig?.preset, 'editorial-clean');
});

test('4: Publishing preset discloses changes and applies without overwriting 16:9 camera or audio', () => {
  useProjectStore.temporal.getState().clear();
  const proj = createScreenWebcamProject();
  useProjectStore.getState().setProject(proj);

  const shortsPreset = PUBLISHING_EXPORT_PRESETS.find((p) => p.id === 'shorts-9x16');
  assert.ok(shortsPreset);
  assert.ok(shortsPreset.disclosure.length > 20);

  useProjectStore.temporal.getState().clear();
  useProjectStore.getState().applyPublishingPreset('shorts-9x16', true);
  const p916 = useProjectStore.getState().project!;
  assert.equal(p916.canvasStyle.aspectRatio, '9:16');
  assert.equal(resolveCompositionLayoutForAspect(p916, '9:16'), 'vertical-stack');
  assert.equal(useProjectStore.temporal.getState().pastStates.length, 1);
  useProjectStore.temporal.getState().undo();
  assert.equal(useProjectStore.getState().project!.canvasStyle.aspectRatio, '16:9');
  useProjectStore.temporal.getState().redo();
  assert.equal(resolveCompositionLayoutForAspect(useProjectStore.getState().project!), 'vertical-stack');

  // Returning to 16:9 keeps 16:9 floating layout intact
  useProjectStore.getState().updateCanvasStyle({ aspectRatio: '16:9' });
  assert.equal(resolveCompositionLayoutForAspect(useProjectStore.getState().project!, '16:9'), 'floating');
});

test('7, 8, 9, 10: Preview cancel creates 0 history, Apply Look creates 1 undo transaction, Restore Previous & Redo work', () => {
  useProjectStore.temporal.getState().clear();
  const proj = createScreenWebcamProject({
    canvasStyle: { ...DEFAULT_CANVAS_STYLE, gradientId: 'graphite', paddingPercent: 4, borderRadius: 8 },
  });
  useProjectStore.getState().setProject(proj);
  useProjectStore.temporal.getState().clear();

  // Preview look + cancel preview creates 0 undo entries and leaves project untouched
  useProjectStore.getState().setPreviewLookId('porcelain');
  assert.equal(useProjectStore.getState().previewLookId, 'porcelain');
  useProjectStore.getState().setPreviewLookId(null);
  assert.equal(useProjectStore.temporal.getState().pastStates.length, 0);
  assert.equal(useProjectStore.getState().project!.canvasStyle.gradientId, 'graphite');

  // Apply Look creates 1 undo transaction
  useProjectStore.getState().applyLook('periwinkle');
  assert.equal(useProjectStore.temporal.getState().pastStates.length, 1);
  assert.equal(useProjectStore.getState().project!.canvasStyle.gradientId, 'periwinkle');
  assert.equal(useProjectStore.getState().project!.appliedLook?.lookId, 'periwinkle');
  assert.equal(useProjectStore.getState().project!.appliedLook?.customized, false);

  // Customize padding -> sets customized flag
  useProjectStore.getState().updateCanvasStyle({ paddingPercent: 10 });
  assert.equal(useProjectStore.getState().project!.appliedLook?.customized, true);

  // Restore Previous Appearance -> restores pre-look graphite/4%/8px
  useProjectStore.getState().restorePreviousAppearance();
  const restoredPrev = useProjectStore.getState().project!;
  assert.equal(restoredPrev.canvasStyle.gradientId, 'graphite');
  assert.equal(restoredPrev.canvasStyle.paddingPercent, 4);
  assert.equal(restoredPrev.appliedLook, null);

  // Undo & Redo step back and forward cleanly
  useProjectStore.temporal.getState().undo();
  assert.equal(useProjectStore.getState().project!.canvasStyle.gradientId, 'periwinkle');
  useProjectStore.temporal.getState().redo();
  assert.equal(useProjectStore.getState().project!.canvasStyle.gradientId, 'graphite');
});

test('12: Legacy v2.0.1 project with lay_shorts_ split segment hydrates safely & recovers without deleting user edits', () => {
  const legacyProject = {
    ...createScreenWebcamProject(),
    canvasStyle: {
      ...DEFAULT_CANVAS_STYLE,
      aspectRatio: '16:9' as const,
      gradientId: 'cyber-magenta',
    },
    layoutSegments: [
      { id: 'lay_shorts_1700000000', startTimeMs: 0, endTimeMs: 6000, layout: 'split' as const },
      { id: 'layout_user_1', startTimeMs: 1000, endTimeMs: 2500, layout: 'camera-focus' as const },
    ],
  } as Project;

  const hydrated = ensureProjectDefaults(legacyProject);
  assert.equal(hasLegacyPresetLayoutSegments(hydrated), true);
  assert.equal(resolveSceneLayout(hydrated, 400), 'floating');
  const portrait = { ...hydrated, canvasStyle: { ...hydrated.canvasStyle, aspectRatio: '9:16' as const } };
  assert.equal(resolveSceneLayout(portrait, 400), 'split');
  assert.equal(resolveSceneLayout(portrait, 1500), 'camera-focus');

  useProjectStore.getState().setProject(hydrated);
  useProjectStore.getState().setCompositionLayout('presenter');
  // Recovering preset-only segments removes lay_shorts_* while preserving user-created layout_user_1
  useProjectStore.getState().recoverLegacyLayouts('preset-only');
  const recovered = useProjectStore.getState().project!;
  assert.equal(hasLegacyPresetLayoutSegments(recovered), false);
  assert.equal(recovered.layoutSegments?.length, 1);
  assert.equal(recovered.layoutSegments?.[0].id, 'layout_user_1');
  assert.equal(recovered.media.webcamBlobId, 'blob_webcam_1');
  assert.equal(resolveCompositionLayoutForAspect(recovered), 'presenter');
  useProjectStore.getState().recoverLegacyLayouts('all');
  assert.equal(resolveCompositionLayoutForAspect(useProjectStore.getState().project!), 'presenter');
});

test('Legacy on-canvas camera size survives hydration and format switching', () => {
  const project = createScreenWebcamProject({
    webcamConfig: { ...DEFAULT_WEBCAM_CONFIG, sizePercent: 40 },
  });
  useProjectStore.getState().setProject(project);
  useProjectStore.getState().updateCanvasStyle({ aspectRatio: '1:1' });
  useProjectStore.getState().updateWebcamConfig({ sizePercent: 28 });
  useProjectStore.getState().updateCanvasStyle({ aspectRatio: '16:9' });
  const restored = useProjectStore.getState().project!;
  assert.equal(resolveAspectCameraPlacement(restored).sizePercent, 40);
  assert.equal(computeFloatingCameraBox(1280, 720, restored.webcamConfig, resolveAspectCameraPlacement(restored)).height, 288);
});

test('14 & 15: Camera hiding preserves webcam media & resets work across categories', () => {
  useProjectStore.temporal.getState().clear();
  const proj = createScreenWebcamProject();
  useProjectStore.getState().setProject(proj);

  // Hide camera -> preserves webcamBlobId & placement
  useProjectStore.getState().updateWebcamConfig({ enabled: false });
  assert.equal(useProjectStore.getState().project!.webcamConfig.enabled, false);
  assert.equal(useProjectStore.getState().project!.media.webcamBlobId, 'blob_webcam_1');

  // Restore camera
  useProjectStore.getState().updateWebcamConfig({ enabled: true });
  assert.equal(useProjectStore.getState().project!.webcamConfig.enabled, true);

  // Reset camera position & appearance
  useProjectStore.getState().updateWebcamConfig({ corner: 'custom', customX: 0.2, customY: 0.3, sizePercent: 28, borderWidth: 7 });
  useProjectStore.getState().resetCameraPosition();
  assert.equal(useProjectStore.getState().project!.webcamConfig.corner, DEFAULT_WEBCAM_CONFIG.corner);
  assert.equal(useProjectStore.getState().project!.webcamConfig.borderWidth, 7);
  useProjectStore.getState().resetCameraAppearance();
  assert.equal(useProjectStore.getState().project!.webcamConfig.borderWidth, DEFAULT_WEBCAM_CONFIG.borderWidth);

  // Reset caption styling preserves transcript words
  useProjectStore.getState().setTranscript([{ id: 'w1', word: 'Hello', startMs: 0, endMs: 500, isFiller: false }]);
  useProjectStore.getState().updateCaptionConfig({ preset: 'creator-pop', fontSize: 44 });
  useProjectStore.getState().resetCaptionStyling();
  assert.equal(useProjectStore.getState().project!.captionConfig?.preset, DEFAULT_CAPTION_CONFIG.preset);
  assert.equal(useProjectStore.getState().project!.transcript?.length, 1);

  // Verify split/presenter region geometry stays inside canvas bounds across 16:9, 9:16, 1:1
  for (const [w, h] of [[1920, 1080], [1080, 1920], [1080, 1080]]) {
    const reg = computeSplitOrPresenterRegions('presenter', w, h, 6);
    assert.ok(reg.camRegion.x >= 0 && reg.camRegion.y >= 0);
    assert.ok(reg.camRegion.x + reg.camRegion.width <= w + 0.5);
    assert.ok(reg.camRegion.y + reg.camRegion.height <= h + 0.5);
  }
});

test('LookRecipe helper functions: apply, remove, restore work purely', () => {
  const proj = createScreenWebcamProject();
  const periwinkle = findLookRecipe('periwinkle')!;
  const styled = applyLookRecipe(proj, periwinkle);
  assert.equal(styled.canvasStyle.gradientId, 'periwinkle');
  assert.equal(styled.appliedLook?.lookId, 'periwinkle');

  const removed = removeLookFromProject(styled);
  assert.equal(removed.appliedLook, null);
  assert.equal(removed.canvasStyle.paddingPercent, 0);

  const restored = restorePreviousAppearance(styled);
  assert.equal(restored.canvasStyle.gradientId, proj.canvasStyle.gradientId);
});

test('Purpose-led Looks preserve the backdrop and its saved motion controls', () => {
  const canvasStyle = {
    ...DEFAULT_CANVAS_STYLE,
    gradientId: 'periwinkle',
    animatedBackground: true,
    animationSpeed: 1.7,
  };
  const project = createScreenWebcamProject({ canvasStyle });
  const applied = PURPOSE_LOOKS.map((look) => applyLookRecipe(project, look));
  assert.equal(new Set(applied.map((item) => item.canvasStyle.paddingPercent)).size, 3);
  for (const item of applied) {
    assert.equal(item.canvasStyle.backgroundType, canvasStyle.backgroundType);
    assert.equal(item.canvasStyle.gradientId, canvasStyle.gradientId);
    assert.equal(item.canvasStyle.animatedBackground, true);
    assert.equal(item.canvasStyle.animationSpeed, 1.7);
    assert.deepEqual(restorePreviousAppearance(item).canvasStyle, { ...project.canvasStyle, customImageId: undefined });
  }
});


test('An oversized portrait caption stays inside the text-safe area', () => {
  const width = 1080;
  const positions: [number, number][] = [];
  const ctx = {
    font: '',
    measureText(text: string) {
      const px = Number(this.font.match(/([0-9.]+)px/)?.[1]);
      return { width: px * text.length * 0.6 };
    },
    fillText(text: string, x: number) {
      positions.push([x, x + this.measureText(text).width]);
    },
    save() {},
    restore() {},
    beginPath() {},
    roundRect() {},
    fill() {},
  };
  drawCaptions(ctx as unknown as CanvasRenderingContext2D, width, 1920, 200, [
    { id: 'caption-test', word: 'Supercalifragilisticexpialidocious', startMs: 0, endMs: 1000, isFiller: false },
  ], {
    ...DEFAULT_CAPTION_CONFIG,
    enabled: true,
    preset: 'subtitle-classic',
    fontSize: 54,
  });
  assert.equal(positions.length, 1);
  assert.ok(positions[0][0] >= width * 0.1 - 0.01);
  assert.ok(positions[0][1] <= width * 0.9 + 0.01);
});


test('Whisper timing conversion preserves real bounds and keeps untimed words out of fallback cues', () => {
  const words = readWhisperTimings({ chunks: [
    { text: ' Choose', timestamp: [1.52, 1.81] },
    { text: ' tutorial', timestamp: [1.81, 2.26] },
  ] }, 4000, 'word');
  assert.deepEqual(words?.map(({ word, startMs, endMs, timing }) => ({ word, startMs, endMs, timing })), [
    { word: 'Choose', startMs: 1520, endMs: 1810, timing: undefined },
    { word: 'tutorial', startMs: 1810, endMs: 2260, timing: undefined },
  ]);
  assert.equal(readWhisperTimings({ text: 'Choose tutorial' }, 4000, 'word'), null);
  assert.equal(readWhisperTimings({ chunks: [{ text: 'Choose', timestamp: [1, null] }] }, 4000, 'word'), null);
  assert.equal(isWordTimingUnsupported(new Error('Model outputs must contain cross attentions')), true);
  assert.equal(isWordTimingUnsupported(new Error('Network request failed')), false);

  const phrases = readWhisperTimings({ chunks: [
    { text: 'Choose Tutorial', timestamp: [1.52, 2.26] },
    { text: 'Keep the controls readable', timestamp: [2.26, 3.64] },
  ] }, 4000, 'phrase');
  assert.deepEqual(phrases?.map(({ word, startMs, endMs, timing }) => ({ word, startMs, endMs, timing })), [
    { word: 'Choose Tutorial', startMs: 1520, endMs: 2260, timing: 'phrase' },
    { word: 'Keep the controls readable', startMs: 2260, endMs: 3640, timing: 'phrase' },
  ]);
  const srt = exportTranscriptToSrt(phrases!, [{ id: 'source', sourceStartMs: 0, sourceEndMs: 4000, speed: 1 }]);
  assert.match(srt, /00:00:01,520 --> 00:00:02,260\nChoose Tutorial/);
  assert.match(srt, /00:00:02,260 --> 00:00:03,640\nKeep the controls readable/);
});

test('Phrase captions wrap but never animate or highlight a visual word', () => {
  const drawn: { text: string; color: string }[] = [];
  const ctx = {
    font: '', fillStyle: '',
    measureText(text: string) { return { width: text.length * 55 }; },
    fillText(text: string) { drawn.push({ text, color: this.fillStyle }); },
    save() {}, restore() {}, beginPath() {}, roundRect() {}, fill() {}, stroke() {},
  };
  const phrase = { id: 'phrase', timing: 'phrase' as const, word: 'Choose Tutorial to keep the controls readable',
    startMs: 1500, endMs: 4000, isFiller: false };
  const config = { ...DEFAULT_CAPTION_CONFIG, textColor: '#ffffff', highlightColor: '#1122ff' };
  drawCaptions(ctx as unknown as CanvasRenderingContext2D, 1080, 1920, 1499, [phrase], config);
  assert.equal(drawn.length, 0);
  drawCaptions(ctx as unknown as CanvasRenderingContext2D, 1080, 1920, 1500, [phrase], config);
  assert.equal(drawn.map(({text}) => text).join(' '), phrase.word);
  assert.ok(drawn.every(({color}) => color !== config.highlightColor));
});
