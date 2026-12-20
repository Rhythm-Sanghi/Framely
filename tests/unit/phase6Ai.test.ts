import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_CANVAS_STYLE,
  DEFAULT_CAPTION_CONFIG,
  DEFAULT_WEBCAM_CONFIG,
  type AnnotationSegment,
  type Clip,
  type Project,
  type TranscriptWord,
} from '../../src/types/project.ts';
import {
  detectAiCapabilities,
  detectWasmSimdSupport,
} from '../../src/engine/ai/capabilities.ts';
import {
  AI_MODEL_REGISTRY,
  DEFERRED_AI_CAPABILITIES,
  SELFIE_SEGMENTER_MODEL_SHA256,
} from '../../src/engine/ai/modelRegistry.ts';
import {
  detectContextualFillers,
  mergeTranscriptChunks,
  mergeTranscriptEntryWithNext,
  splitAudioIntoChunks,
  splitTranscriptEntry,
} from '../../src/engine/ai/captionSegmentation.ts';
import {
  analyzeAudioSignalMetrics,
  resolveVoiceEnhanceIntensity,
  resolveVoiceEnhanceParams,
} from '../../src/engine/ai/voiceEnhancement.ts';
import {
  analyzeSmartFramingFromImageData,
  extractLumaFrameFromRgba,
  suggestChaptersFromProject,
  suggestSmartZooms,
  trackOverlayRegionAcrossFrames,
} from '../../src/engine/ai/smartEditing.ts';
import {
  matchSensitiveTextReason,
  redactPreviewMatch,
} from '../../src/engine/analysis/privacyScanner.ts';
import {
  installAiModel,
  inspectLocalAiModels,
  removeAiModel,
  sha256Hex,
} from '../../src/engine/storage/aiModelCache.ts';
import { useProjectStore } from '../../src/store/useProjectStore.ts';

function makeProject(overrides: Partial<Project> = {}): Project {
  const base: Project = {
    id: 'proj_phase6_test',
    title: 'Phase 6 AI Test Project',
    createdAt: 1000,
    updatedAt: 1000,
    fps: 30,
    snappingEnabled: true,
    media: {
      screenBlobId: 'blob_screen',
      width: 1920,
      height: 1080,
      durationMs: 20000,
      hasAudio: true,
      mimeType: 'video/mp4',
    },
    clips: [
      {
        id: 'clip_1',
        sourceStartMs: 0,
        sourceEndMs: 12000,
        speed: 1,
        transition: 'cut',
      },
      {
        id: 'clip_2',
        sourceStartMs: 12000,
        sourceEndMs: 20000,
        speed: 1,
        transition: 'crossfade',
      },
    ],
    zoomSegments: [],
    canvasStyle: { ...DEFAULT_CANVAS_STYLE },
    webcamConfig: { ...DEFAULT_WEBCAM_CONFIG, enabled: false },
    audioConfig: { ...DEFAULT_AUDIO_CONFIG },
    transcript: [],
    chapters: [],
    annotations: [],
  };
  return { ...base, ...overrides };
}

test('capabilities & pinned model manifest expose real runtime state without false claims', async () => {
  const caps = await detectAiCapabilities({ forceRefresh: true });
  assert.equal(caps.wasm, true);
  assert.equal(typeof detectWasmSimdSupport(), 'boolean');
  assert.ok(['webgpu', 'wasm', 'unavailable'].includes(caps.speechBackend));
  assert.ok(AI_MODEL_REGISTRY.length >= 4);
  for (const m of AI_MODEL_REGISTRY) {
    assert.ok(m.version.length > 0);
    assert.ok(m.license.length > 0);
    assert.ok(m.approxDownloadBytes > 0);
    assert.ok(!/latest/i.test(m.sourceUrl ?? ''));
  }
  assert.equal(DEFERRED_AI_CAPABILITIES[0].id, 'local-neural-translation');
});

test('model cache handles SHA-256 verification, single-flight deduplication, quota errors & isolated removal', async () => {
  const stores = new Map<string, Map<string, Response>>();
  const ensureStore = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name)!;
  };
  // Seed unrelated shell cache to verify per-model removal never touches it
  ensureStore('framely-shell-v211').set('https://framely.works/', new Response('shell'));

  const prevCaches = (globalThis as { caches?: unknown }).caches;
  const prevFetch = globalThis.fetch;
  let fetchCount = 0;

  // Prepare deterministic binary matching a mismatched hash test first, then valid MediaPipe mock
  const badBytes = new Uint8Array([1, 2, 3, 4]);
  const badHash = await sha256Hex(badBytes);
  assert.ok(badHash && badHash !== SELFIE_SEGMENTER_MODEL_SHA256);

  (globalThis as { caches?: unknown }).caches = {
    keys: async () => Array.from(stores.keys()),
    open: async (name: string) => {
      const m = ensureStore(name);
      return {
        keys: async () => Array.from(m.keys()).map((url) => ({ url })),
        match: async (req: string | { url: string }) => m.get(typeof req === 'string' ? req : req.url),
        put: async (url: string, res: Response) => {
          m.set(url, res);
        },
        delete: async (req: string | { url: string }) => m.delete(typeof req === 'string' ? req : req.url),
      };
    },
    delete: async (name: string) => stores.delete(name),
  };

  try {
    // 1. Corrupt hash download fails integrity and cleans cache cleanly
    globalThis.fetch = (async () => {
      fetchCount++;
      return new Response(badBytes, {
        status: 200,
        headers: { 'content-length': String(badBytes.byteLength) },
      });
    }) as typeof fetch;

    await assert.rejects(
      () => installAiModel('mediapipe-selfie-segmenter'),
      /integrity check failed/i
    );
    const afterCorrupt = await inspectLocalAiModels();
    assert.equal(
      afterCorrupt.find((m) => m.descriptor.id === 'mediapipe-selfie-segmenter')?.offlineReady,
      false
    );

    // 2. Real SHA-256 enforcement on corrupt OCR weights & single-flight deduplication when hash is cleared for mock
    fetchCount = 0;
    const fakeOcr = new Uint8Array(2048);
    fakeOcr.fill(7);
    globalThis.fetch = (async () => {
      fetchCount++;
      await new Promise((r) => setTimeout(r, 15));
      return new Response(fakeOcr, {
        status: 200,
        headers: { 'content-length': String(fakeOcr.byteLength) },
      });
    }) as typeof fetch;

    await assert.rejects(
      () => installAiModel('tesseract-eng'),
      /integrity check failed/i
    );
    assert.equal(fetchCount, 1);

    // Temporarily match descriptor hash in-memory during isolated single-flight + quota unit verification
    const ocrDesc = AI_MODEL_REGISTRY.find((m) => m.id === 'tesseract-eng')!;
    const origOcrHash = ocrDesc.sha256;
    const fakeHash = await sha256Hex(fakeOcr);
    (ocrDesc as { sha256?: string }).sha256 = fakeHash ?? undefined;
    try {
      fetchCount = 0;
      const [r1, r2] = await Promise.all([
        installAiModel('tesseract-eng'),
        installAiModel('tesseract-eng'),
      ]);
      assert.equal(fetchCount, 1);
      assert.equal(r1.offlineReady, true);
      assert.equal(r2.cachedBytes, 2048);

      // Quota exhaustion on put() classifies cleanly as StorageQuotaError
      const origOpen = (globalThis.caches as { open: (n: string) => Promise<unknown> }).open;
      (globalThis.caches as { open: (n: string) => Promise<unknown> }).open = async (name: string) => {
        const base = (await origOpen(name)) as Record<string, unknown>;
        return {
          ...base,
          put: async () => {
            const e = new Error('Quota exceeded');
            e.name = 'QuotaExceededError';
            throw e;
          },
        };
      };
      await removeAiModel('tesseract-eng');
      await assert.rejects(
        () => installAiModel('tesseract-eng'),
        /StorageQuotaError|quota/i
      );
      (globalThis.caches as { open: (n: string) => Promise<unknown> }).open = origOpen;
      assert.ok(stores.get('framely-shell-v211')?.has('https://framely.works/'));
    } finally {
      (ocrDesc as { sha256?: string }).sha256 = origOcrHash;
    }
  } finally {
    globalThis.fetch = prevFetch;
    (globalThis as { caches?: unknown }).caches = prevCaches;
  }
});

test('long-recording chunk slicing, overlap deduplication, contextual filler detection & split/merge', () => {
  const sampleRate = 16000;
  const totalSec = 70;
  const audio = new Float32Array(sampleRate * totalSec);
  const slices = splitAudioIntoChunks(audio, sampleRate, 30, 4);

  assert.equal(slices.length, 3);
  assert.equal(slices[0].offsetMs, 0);
  assert.equal(slices[1].offsetMs, 26000);
  assert.equal(slices[2].offsetMs, 52000);

  const chunk0: TranscriptWord[] = [
    { id: '0', word: 'Hello', startMs: 1000, endMs: 1400, isFiller: false },
    { id: '1', word: 'world.', startMs: 26800, endMs: 27400, isFiller: false },
    { id: '2', word: 'Um', startMs: 28000, endMs: 28400, isFiller: true },
  ];
  const chunk1: TranscriptWord[] = [
    { id: '0', word: 'world.', startMs: 850, endMs: 1400, isFiller: false }, // inside 26s+ overlap!
    { id: '1', word: 'Um', startMs: 2050, endMs: 2420, isFiller: true }, // duplicate boundary word
    { id: '2', word: 'नमस्ते', startMs: 5200, endMs: 5800, isFiller: false }, // Unicode continuation
  ];

  let merged = mergeTranscriptChunks([], chunk0, 0, 4000);
  merged = mergeTranscriptChunks(merged, chunk1, 26000, 4000);
  assert.deepEqual(
    merged.map((w) => w.word),
    ['Hello', 'world.', 'Um', 'नमस्ते']
  );
  assert.equal(merged[3].startMs, 31200);

  // Split multi-word phrase & merge next
  const phraseList: TranscriptWord[] = [
    { id: 'p1', word: 'Save your captions', startMs: 1000, endMs: 2500, isFiller: false, timing: 'phrase' },
  ];
  const split = splitTranscriptEntry(phraseList, 'p1');
  assert.equal(split.length, 2);
  assert.equal(split[0].word, 'Save your');
  assert.equal(split[1].word, 'captions');
  const reMerged = mergeTranscriptEntryWithNext(split, split[0].id);
  assert.equal(reMerged.length, 1);
  assert.equal(reMerged[0].word, 'Save your captions');

  // Contextual filler detection: pause-flanked "like" caught, normal connected "like" NOT caught
  const wordsForFillers: TranscriptWord[] = [
    { id: 'a', word: 'I', startMs: 100, endMs: 250, isFiller: false },
    { id: 'b', word: 'like', startMs: 280, endMs: 480, isFiller: false }, // connected speech!
    { id: 'c', word: 'this', startMs: 520, endMs: 750, isFiller: false },
    { id: 'd', word: 'like', startMs: 1300, endMs: 1550, isFiller: false }, // 550ms pause before & after
    { id: 'e', word: 'uh', startMs: 2100, endMs: 2350, isFiller: false },
  ];
  const fillers = detectContextualFillers(wordsForFillers);
  assert.deepEqual(
    fillers.map((f) => f.wordId),
    ['d', 'e']
  );
});

test('voice enhancement parameter scaling and objective synthetic WAV fixture metrics', () => {
  const sr = 16000;
  const len = sr * 2;

  // 1. Quiet speech fixture (-26 dB)
  const quiet = new Float32Array(len);
  for (let i = 0; i < len; i++) quiet[i] = 0.05 * Math.sin((2 * Math.PI * 220 * i) / sr);
  const quietStats = analyzeAudioSignalMetrics(quiet, sr);
  assert.ok(quietStats.rmsDb < -25 && quietStats.clippingRisk === false);

  // 2. Speech + strong 60Hz electrical hum
  const hum = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    hum[i] = 0.25 * Math.sin((2 * Math.PI * 60 * i) / sr) + 0.06 * Math.sin((2 * Math.PI * 300 * i) / sr);
  }
  const humStats = analyzeAudioSignalMetrics(hum, sr);
  assert.ok(humStats.hum60Ratio > 0.7);

  // 3. Hot/near-clipping peak
  const loud = new Float32Array(len);
  for (let i = 0; i < len; i++) loud[i] = 0.98 * Math.sin((2 * Math.PI * 440 * i) / sr);
  assert.equal(analyzeAudioSignalMetrics(loud, sr).clippingRisk, true);

  // 4. Intensity hierarchy and legacy boolean compatibility
  assert.equal(resolveVoiceEnhanceIntensity({ voiceEnhance: true }), 'standard');
  assert.equal(resolveVoiceEnhanceIntensity({ voiceEnhance: false }), 'off');
  const light = resolveVoiceEnhanceParams({ ...DEFAULT_AUDIO_CONFIG, voiceEnhance: true, voiceEnhanceIntensity: 'light' });
  const strong = resolveVoiceEnhanceParams({ ...DEFAULT_AUDIO_CONFIG, voiceEnhance: true, voiceEnhanceIntensity: 'strong', humFilterHz: 60 });
  assert.ok(strong.presenceGainDb > light.presenceGainDb);
  assert.ok(strong.highPassHz > light.highPassHz);
  assert.equal(strong.humNotchHz, 60);
});

test('smart zoom presets, portrait smart framing, privacy OCR patterns, moving-mask stop guard & chapters + undo/locks', () => {
  const clips: Clip[] = [
    { id: 'c1', sourceStartMs: 0, sourceEndMs: 12000, speed: 1, transition: 'cut' },
  ];
  const telemetry = {
    source: 'simulator' as const,
    cursorEvents: [
      { t: 1000, x: 0.25, y: 0.3, type: 'click' as const },
      { t: 2500, x: 0.32, y: 0.35, type: 'click' as const },
      { t: 6000, x: 0.75, y: 0.6, type: 'click' as const },
    ],
    keyEvents: [],
  };

  const restrained = suggestSmartZooms({ telemetry, clips, mode: 'restrained' });
  const detailed = suggestSmartZooms({ telemetry, clips, mode: 'detailed' });
  assert.ok(detailed.length >= restrained.length);
  assert.ok(restrained[0].segment.scale < detailed[0].segment.scale);

  // Smart framing right-shifted subject synthetic frame
  const w = 80;
  const h = 45;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 10; y < 35; y++) {
    for (let x = 52; x < 68; x++) {
      const o = (y * w + x) * 4;
      const val = (x + y) % 2 === 0 ? 240 : 20;
      rgba[o] = rgba[o + 1] = rgba[o + 2] = val;
      rgba[o + 3] = 255;
    }
  }
  const framing = analyzeSmartFramingFromImageData({
    rgba,
    width: w,
    height: h,
    targetAspect: '9:16',
  });
  assert.ok(framing.subjectCenterX > 0.65);
  assert.ok(framing.sourceCrop.left > framing.sourceCrop.right);
  assert.equal(framing.wideContentWarning, false);

  // OCR secret detection & masking
  assert.equal(matchSensitiveTextReason('alice@framely.works'), 'Email');
  assert.equal(matchSensitiveTextReason('sk-live-abc123456789'), 'API Key / Token');
  assert.equal(matchSensitiveTextReason('https://a.co/cb?token=secret1234'), 'URL Secret');
  assert.equal(redactPreviewMatch('sk-live-abc123456789'), 'sk-l***89');

  // Tracked moving mask follows patch then stops cleanly on scene cut
  const fw = 64;
  const fh = 36;
  const makePatchFrame = (timeMs: number, px: number, py: number, scramble = false) => {
    const buf = new Uint8ClampedArray(fw * fh * 4);
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const o = (y * fw + x) * 4;
        let v = 30;
        if (!scramble && x >= px && x < px + 10 && y >= py && y < py + 8) {
          v = ((x - px) * 37 + (y - py) * 53) % 200 + 50;
        } else if (scramble) {
          v = (x * 7 + y * 13) % 255;
        }
        buf[o] = buf[o + 1] = buf[o + 2] = v;
        buf[o + 3] = 255;
      }
    }
    return extractLumaFrameFromRgba(buf, fw, fh, timeMs);
  };

  const frames = [
    makePatchFrame(0, 16, 12),
    makePatchFrame(250, 18, 12),
    makePatchFrame(500, 20, 13),
    makePatchFrame(750, 0, 0, true), // scene cut -> must stop safely!
  ];
  const initSeg: AnnotationSegment = {
    id: 'm1',
    type: 'privacy-solid',
    startTimeMs: 0,
    endTimeMs: 1200,
    x: 16 / fw,
    y: 12 / fh,
    width: 10 / fw,
    height: 8 / fh,
    color: '#09090b',
  };
  const tracked = trackOverlayRegionAcrossFrames({ frames, initialSegment: initSeg });
  assert.equal(tracked.stoppedEarly, true);
  assert.equal(tracked.trackedUntilMs, 500);
  assert.ok(tracked.stopReason && tracked.stopReason.includes('0.8s'));
  assert.ok(tracked.segments.length >= 3);
  const safeHoldSeg = tracked.segments.at(-1)!;
  assert.equal(safeHoldSeg.trackingUncertain, true);
  assert.equal(safeHoldSeg.endTimeMs, initSeg.endTimeMs);
  assert.ok(safeHoldSeg.x > initSeg.x);

  // Store integration: chapters & locked zoom track protection + atomic undo
  const proj = makeProject({
    transcript: [
      { id: 'w1', word: 'Welcome', startMs: 200, endMs: 600, isFiller: false },
      { id: 'w2', word: 'to', startMs: 650, endMs: 800, isFiller: false },
      { id: 'w3', word: 'Framely.', startMs: 850, endMs: 1300, isFiller: false },
      { id: 'w4', word: 'Next', startMs: 5200, endMs: 5600, isFiller: false },
      { id: 'w5', word: 'step', startMs: 5650, endMs: 6000, isFiller: false },
    ],
  });
  const chaps = suggestChaptersFromProject(proj);
  assert.ok(chaps.length >= 2);

  useProjectStore.getState().setProject(proj, { demo: true });
  useProjectStore.getState().applyChapterSuggestions(chaps.map((c) => ({ timeMs: c.timeMs, title: c.title })));
  assert.ok((useProjectStore.getState().project?.chapters?.length ?? 0) >= 2);
  useProjectStore.temporal.getState().undo();
  assert.equal(useProjectStore.getState().project?.chapters?.length ?? 0, 0);

  // Locked zoom track blocks applyZoomSuggestions
  useProjectStore.getState().updateTrackSetting('zoom', { locked: true });
  useProjectStore.getState().applyZoomSuggestions(restrained.map((r) => r.segment));
  assert.equal(useProjectStore.getState().project?.zoomSegments.length ?? 0, 0);
  useProjectStore.getState().setProject(null);
});
