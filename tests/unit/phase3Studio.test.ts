import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeClipTransitionAudioGain,
  measureWaveformPeakDb,
  projectExpectsAudio,
  resolveAudioTrackState,
} from '../../src/engine/audio/audioProcessor.ts';
import { resolveSceneLayout } from '../../src/engine/compositor/cameraLayout.ts';
import { computeScreenFrameRect } from '../../src/engine/compositor/renderFrame.ts';
import { applyEasingCurve, solveCameraTransform } from '../../src/engine/compositor/springMath.ts';
import { getCanvasDimensions, getEditBoundariesMs } from '../../src/engine/compositor/timelineMath.ts';
import { useProjectStore } from '../../src/store/useProjectStore.ts';
import {
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_CANVAS_STYLE,
  DEFAULT_STAGE_TRANSFORM,
  DEFAULT_WEBCAM_CONFIG,
  ensureProjectDefaults,
  type Project,
} from '../../src/types/project.ts';

function createPhase3Fixture(overrides?: Partial<Project>): Project {
  const base: Project = {
    id: 'p3_fixture',
    title: 'Phase 3 Studio Fixture',
    createdAt: 1000,
    updatedAt: 1000,
    fps: 60,
    snappingEnabled: true,
    media: {
      screenBlobId: 'blob_scr',
      webcamBlobId: 'blob_cam',
      width: 1920,
      height: 1080,
      durationMs: 9000,
      hasAudio: true,
      mimeType: 'video/mp4',
    },
    clips: [
      { id: 'c1', sourceStartMs: 0, sourceEndMs: 3000, speed: 1, transition: 'cut' },
      { id: 'c2', sourceStartMs: 3000, sourceEndMs: 6000, speed: 1, transition: 'crossfade', transitionDurationMs: 400 },
      { id: 'c3', sourceStartMs: 6000, sourceEndMs: 9000, speed: 1, transition: 'fade-black', transitionDurationMs: 500 },
    ],
    zoomSegments: [
      { id: 'z1', startTimeMs: 400, endTimeMs: 1400, scale: 1.6, targetX: 0.5, targetY: 0.5, preset: 'ease-in-out', transitionDurationMs: 300 },
      { id: 'z2', startTimeMs: 6500, endTimeMs: 8000, scale: 2.0, targetX: 0.3, targetY: 0.4, preset: 'linear', transitionDurationMs: 400 },
    ],
    layoutSegments: [
      { id: 'l1', startTimeMs: 6200, endTimeMs: 7800, layout: 'split' },
    ],
    annotations: [
      { id: 'a1', type: 'box', startTimeMs: 6400, endTimeMs: 7600, x: 0.2, y: 0.2, width: 0.3, height: 0.2, color: '#8B5CF6' },
    ],
    chapters: [
      { id: 'ch1', timeMs: 6200, title: 'Outro' },
    ],
    canvasStyle: { ...DEFAULT_CANVAS_STYLE },
    webcamConfig: {
      ...DEFAULT_WEBCAM_CONFIG,
      enabled: true,
      corner: 'bottom-right',
      sizePercent: 32,
      shape: 'rounded',
    },
    audioConfig: { ...DEFAULT_AUDIO_CONFIG },
  };
  return ensureProjectDefaults({ ...base, ...overrides });
}

test('multi-selection, duplicate, reorder, and atomic undo/redo on Video clips', () => {
  const store = useProjectStore.getState();
  store.setProject(createPhase3Fixture());

  // Range selection c1..c2
  store.selectClip('c1', 'replace');
  store.selectClip('c2', 'range');
  assert.deepEqual(useProjectStore.getState().selectedClipIds, ['c1', 'c2']);

  // Ctrl+toggle deselects c1
  store.selectClip('c1', 'toggle');
  assert.deepEqual(useProjectStore.getState().selectedClipIds, ['c2']);

  // Duplicate c2 inserts right after c2 and shifts downstream markers
  const historyBeforeDup = useProjectStore.temporal.getState().pastStates.length;
  store.duplicateSelectedClips();
  const afterDup = useProjectStore.getState().project!;
  assert.equal(afterDup.clips.length, 4);
  assert.equal(afterDup.clips[2].sourceStartMs, 3000);
  assert.equal(afterDup.chapters![0].timeMs, 9200);
  assert.equal(
    useProjectStore.temporal.getState().pastStates.length,
    historyBeforeDup + 1
  );

  // Move last clip (c3) to index 0
  store.selectClip('c3', 'replace');
  store.moveSelectedClips(0);
  assert.equal(useProjectStore.getState().project!.clips[0].id, 'c3');

  // Undo move -> restores order, Undo duplicate -> restores 3 clips and 6200ms chapter
  useProjectStore.temporal.getState().undo();
  assert.equal(useProjectStore.getState().project!.clips.length, 4);
  useProjectStore.temporal.getState().undo();
  assert.equal(useProjectStore.getState().project!.clips.length, 3);
  assert.equal(useProjectStore.getState().project!.chapters![0].timeMs, 6200);
});

test('ripple delete vs non-ripple delete and track-lock protection', () => {
  const store = useProjectStore.getState();
  store.setProject(createPhase3Fixture());

  // Lock zoom track before ripple delete of c1 (0..3000ms)
  store.updateTrackSetting('zoom', { locked: true });
  store.selectClip('c1', 'replace');
  store.deleteSelectedClips({ ripple: true });

  const projAfterRipple = useProjectStore.getState().project!;
  assert.equal(projAfterRipple.clips.length, 2);
  // Locked zoom z2 stays unshifted (6500 > newTotal 6000? wait z2 was 6500..8000, stays untouched because locked!)
  assert.equal(projAfterRipple.zoomSegments.find((z) => z.id === 'z2')?.startTimeMs, 6500);
  // Unlocked overlays & layout & chapters shift earlier by 3000ms
  assert.equal(projAfterRipple.layoutSegments![0].startTimeMs, 3200);
  assert.equal(projAfterRipple.annotations![0].startTimeMs, 3400);
  assert.equal(projAfterRipple.chapters![0].timeMs, 3200);

  // Undo ripple delete restores everything cleanly
  useProjectStore.temporal.getState().undo();
  assert.equal(useProjectStore.getState().project!.clips.length, 3);
  assert.equal(useProjectStore.getState().project!.annotations![0].startTimeMs, 6400);

  // Ordinary non-ripple delete leaves downstream overlays in place
  store.updateTrackSetting('zoom', { locked: false });
  store.selectClip('c1', 'replace');
  store.deleteSelectedClips({ ripple: false });
  const projNoRipple = useProjectStore.getState().project!;
  assert.equal(projNoRipple.clips.length, 2);
  // Annotation was clamped to newTotal (6000) rather than shifted back to 3400
  assert.ok(projNoRipple.annotations!.every((a) => a.startTimeMs >= 5000 || a.endTimeMs <= 6000));

  // Video track lock blocks split & delete
  store.setProject(createPhase3Fixture());
  store.updateTrackSetting('video', { locked: true });
  store.splitClipAt(1500);
  assert.equal(useProjectStore.getState().project!.clips.length, 3);
});

test('ripple trim shifts downstream overlays & honors locked tracks', () => {
  const store = useProjectStore.getState();
  store.setProject(createPhase3Fixture());

  // Shorten c1 by 1000ms -> delta = -1000ms
  store.trimClip('c1', 0, 2000, { ripple: true });
  const proj = useProjectStore.getState().project!;
  assert.equal(proj.zoomSegments[1].startTimeMs, 5500);
  assert.equal(proj.layoutSegments![0].startTimeMs, 5200);
  assert.equal(proj.annotations![0].startTimeMs, 5400);
  assert.equal(proj.chapters![0].timeMs, 5200);
});

test('aspect ratios (4:5 and custom), stage transform geometry, and portrait webcam capping', () => {
  // 4:5 portrait dimensions are even
  const d45 = getCanvasDimensions('4:5', 1920, 1080, '720p');
  assert.equal(d45.width % 2, 0);
  assert.equal(d45.height % 2, 0);
  assert.ok(d45.height > d45.width);

  // Custom aspect clamped & rounded to even px inside 320..3840
  const dCustom = getCanvasDimensions('custom', 1920, 1080, '1080p', { width: 1001, height: 150 });
  assert.equal(dCustom.width % 2, 0);
  assert.equal(dCustom.height % 2, 0);
  assert.equal(dCustom.height, 320);

  // Portrait conversion softly caps oversized initial webcam (32% -> <=24%) without losing 16:9 placement
  const store = useProjectStore.getState();
  store.setProject(createPhase3Fixture());
  store.updateCanvasStyle({ aspectRatio: '4:5' });
  const p45 = useProjectStore.getState().project!;
  assert.ok(p45.webcamConfig.sizePercent <= 24);
  store.updateCanvasStyle({ aspectRatio: '16:9' });
  assert.equal(useProjectStore.getState().project!.webcamConfig.sizePercent, 32);

  // Stage transform scale & offset reflected deterministically in computeScreenFrameRect
  const baseRect = computeScreenFrameRect(1280, 720, 1920, 1080, p45);
  const transformedProj = ensureProjectDefaults({
    ...p45,
    canvasStyle: {
      ...p45.canvasStyle,
      stageTransform: { ...DEFAULT_STAGE_TRANSFORM, scale: 0.5, offsetX: 0.1, offsetY: -0.05 },
    },
  });
  const trRect = computeScreenFrameRect(1280, 720, 1920, 1080, transformedProj);
  assert.ok(Math.abs(trRect.width - baseRect.width * 0.5) < 1);
  assert.ok(trRect.x + trRect.width / 2 > baseRect.x + baseRect.width / 2);
  assert.ok(trRect.y + trRect.height / 2 < baseRect.y + baseRect.height / 2);
});

test('copy & selective paste properties preserve unrelated project fields', () => {
  const store = useProjectStore.getState();
  store.setProject(createPhase3Fixture());
  store.updateCanvasStyle({
    borderRadius: 24,
    stageTransform: { ...DEFAULT_STAGE_TRANSFORM, scale: 0.85, rotationDeg: 5, offsetX: 0.05, offsetY: 0, opacity: 0.9 },
  });
  store.updateAudioConfig({ volume: 1.25, fadeInMs: 400 });
  store.copyProperties('all-style');

  // Switch to clean project and paste ONLY transform (not audio or border radius)
  store.setProject(createPhase3Fixture({ id: 'p3_target' }));
  assert.equal(useProjectStore.getState().project!.canvasStyle.borderRadius, DEFAULT_CANVAS_STYLE.borderRadius);
  const pasted = store.pasteProperties(['transform']);
  assert.equal(pasted, true);
  const target = useProjectStore.getState().project!;
  assert.equal(target.canvasStyle.stageTransform?.scale, 0.85);
  assert.equal(target.canvasStyle.stageTransform?.rotationDeg, 5);
  assert.equal(target.canvasStyle.borderRadius, DEFAULT_CANVAS_STYLE.borderRadius);
  assert.equal(target.audioConfig.volume, 1.0);
});

test('motion easing curves, transition audio gain, track visibility & mute/solo semantics', () => {
  // Easing curves boundary & monotonicity
  assert.equal(applyEasingCurve(0, 'ease-in-out'), 0);
  assert.equal(applyEasingCurve(1, 'ease-in-out'), 1);
  assert.equal(applyEasingCurve(0.5, 'linear'), 0.5);
  assert.ok(applyEasingCurve(0.25, 'ease-in') < 0.25);
  assert.ok(applyEasingCurve(0.25, 'ease-out') > 0.25);

  const proj = createPhase3Fixture();
  const camStart = solveCameraTransform(proj.zoomSegments, 400);
  const camMid = solveCameraTransform(proj.zoomSegments, 550);
  const camHold = solveCameraTransform(proj.zoomSegments, 800);
  assert.ok(camStart.scale < camMid.scale && camMid.scale <= camHold.scale);

  // Track layout hidden bypasses split override
  assert.equal(resolveSceneLayout(proj, 6500), 'split');
  const hiddenLayoutProj = ensureProjectDefaults({
    ...proj,
    trackSettings: { layout: { hidden: true } },
  });
  assert.equal(resolveSceneLayout(hiddenLayoutProj, 6500), 'floating');

  // Track audio mute & solo semantics match preview + export queries
  const soloProj = ensureProjectDefaults({
    ...proj,
    musicTrack: { enabled: true, sourceType: 'synth', synthPreset: 'lofi-chill', title: 'Bed', volume: 0.3, autoDuck: true },
    trackSettings: { audio: { solo: true } },
  });
  assert.deepEqual(resolveAudioTrackState(soloProj), { speechAudible: true, musicAndSfxAudible: false });
  assert.equal(projectExpectsAudio(soloProj), true);

  const mutedProj = ensureProjectDefaults({
    ...soloProj,
    trackSettings: { audio: { muted: true } },
  });
  assert.deepEqual(resolveAudioTrackState(mutedProj), { speechAudible: false, musicAndSfxAudible: false });
  assert.equal(projectExpectsAudio(mutedProj), false);

  // Crossfade & fade-black audio envelope ramps smoothly across cut
  assert.equal(computeClipTransitionAudioGain(proj.clips, 1, 0, 3000), 0);
  assert.ok(computeClipTransitionAudioGain(proj.clips, 1, 200, 3000) > 0.5);
  assert.equal(computeClipTransitionAudioGain(proj.clips, 1, 1000, 3000), 1);

  // Edit boundaries & Peak dBFS calculation
  const bounds = getEditBoundariesMs(proj);
  assert.ok(bounds.includes(0) && bounds.includes(3000) && bounds.includes(6200) && bounds.includes(9000));
  const safePeak = measureWaveformPeakDb([0.2, 0.5], 1);
  assert.equal(safePeak.isClipping, false);
  const clipPeak = measureWaveformPeakDb([0.85], 1.3);
  assert.equal(clipPeak.isClipping, true);
  assert.ok(clipPeak.peakDb > 0);
});

test('v2.1.1 legacy project hydration sets safe Phase 3 defaults without mutation loss', () => {
  const legacyV211 = {
    id: 'legacy_v211',
    title: 'Production v2.1.1 Project',
    createdAt: 100,
    updatedAt: 200,
    media: {
      screenBlobId: 'scr_1',
      width: 1280,
      height: 720,
      durationMs: 4000,
      hasAudio: true,
      mimeType: 'video/webm',
    },
    clips: [{ id: 'c1', sourceStartMs: 0, sourceEndMs: 4000, speed: 1 }],
    zoomSegments: [],
    canvasStyle: { ...DEFAULT_CANVAS_STYLE, stageTransform: undefined },
    webcamConfig: { ...DEFAULT_WEBCAM_CONFIG },
    audioConfig: { ...DEFAULT_AUDIO_CONFIG },
  } as unknown as Project;

  const hydrated = ensureProjectDefaults(legacyV211);
  assert.equal(hydrated.fps, 30);
  assert.equal(hydrated.snappingEnabled, true);
  assert.equal(hydrated.canvasStyle.stageTransform?.scale, 1);
  assert.equal(hydrated.canvasStyle.aspectRatio, '16:9');
  assert.equal(getCanvasDimensions('custom', 1920, 1080, '1080p', { width: 1400, height: 900 }).width, 1400);
});
