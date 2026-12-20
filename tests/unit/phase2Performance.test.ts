import assert from 'node:assert/strict';
import test from 'node:test';
import { webmAudioLeadInSeconds } from '../../src/engine/audio/webmTiming.ts';
import {
  ensureSeekableWebm,
  inspectWebmMetadata,
} from '../../src/engine/capture/webmDurationFix.ts';
import { projectHasPrivacyOverlays } from '../../src/engine/storage/privacyArchiveHelpers.ts';
import {
  describeStoragePersistence,
  getStoragePersistenceStatus,
  isQuotaExceededError,
  requestPersistentStorageOnce,
  StorageQuotaError,
} from '../../src/engine/storage/storagePersistence.ts';
import { getLocalSwUpdateBlockReason } from '../../src/engine/storage/swUpdateLifecycle.ts';
import { isOpfsTempLocked } from '../../src/db/database.ts';
import { useProjectStore } from '../../src/store/useProjectStore.ts';
import { collectProjectBlobIds, ensureProjectDefaults } from '../../src/types/project.ts';

function encodeShortEl(id: number[], payload: Uint8Array): Uint8Array {
  const len = payload.length;
  const size = len < 0x7f
    ? new Uint8Array([0x80 | len])
    : new Uint8Array([0x40 | (len >> 8), len & 0xff]);
  const out = new Uint8Array(id.length + size.length + payload.length);
  out.set(id, 0);
  out.set(size, id.length);
  out.set(payload, id.length + size.length);
  return out;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function buildMinimalWebmWithoutDurationOrCues(): Blob {
  // EBML header: 0x1A45DFA3
  const ebmlHeader = encodeShortEl([0x1a, 0x45, 0xdf, 0xa3], new Uint8Array([0x42, 0x86, 0x81, 0x01]));
  // Info: TimecodeScale 1_000_000 (0x0F4240), NO Duration
  const timecodeScale = encodeShortEl([0x2a, 0xd7, 0xb1], new Uint8Array([0x0f, 0x42, 0x40]));
  const info = encodeShortEl([0x15, 0x49, 0xa9, 0x66], timecodeScale);
  // Tracks: TrackEntry with TrackNumber=1, TrackType=1 (video)
  const trackNum = encodeShortEl([0xd7], new Uint8Array([0x01]));
  const trackType = encodeShortEl([0x83], new Uint8Array([0x01]));
  const trackEntry = encodeShortEl([0xae], concatBytes([trackNum, trackType]));
  const tracks = encodeShortEl([0x16, 0x54, 0xae, 0x6b], trackEntry);
  // Two Clusters at 0ms and 1000ms
  const c1 = encodeShortEl([0x1f, 0x43, 0xb6, 0x75], encodeShortEl([0xe7], new Uint8Array([0x00])));
  const c2 = encodeShortEl([0x1f, 0x43, 0xb6, 0x75], encodeShortEl([0xe7], new Uint8Array([0x03, 0xe8])));
  const segBody = concatBytes([info, tracks, c1, c2]);
  // Unknown-size Segment (typical MediaRecorder streaming header)
  const segHeader = new Uint8Array([0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
  return new Blob([ebmlHeader, segHeader, segBody], { type: 'video/webm' });
}

test('BUG-07 WebM EBML inspection & non-destructive Duration/Cues repair', async () => {
  const brokenWebm = buildMinimalWebmWithoutDurationOrCues();
  const initial = await inspectWebmMetadata(brokenWebm);
  assert.equal(initial.isWebm, true);
  assert.equal(initial.validStructure, true);
  assert.equal(initial.hasDuration, false);
  assert.equal(initial.hasCues, false);
  assert.equal(initial.clusters.length, 2);
  assert.equal(initial.durationMs, 2000);

  const repaired = await ensureSeekableWebm(brokenWebm);
  assert.equal(repaired.repaired, true);
  assert.ok(repaired.repairReason?.includes('Duration'));
  assert.ok(repaired.repairReason?.includes('Cues'));

  const post = await inspectWebmMetadata(repaired.blob);
  assert.equal(post.isWebm, true);
  assert.equal(post.validStructure, true);
  assert.equal(post.hasDuration, true);
  assert.equal(post.hasCues, true);
  assert.equal(post.durationMs, 2000);

  // Already-seekable WebM is untouched
  const secondPass = await ensureSeekableWebm(repaired.blob);
  assert.equal(secondPass.repaired, false);
});

test('WebM repair indexes video keyframes and skips audio-led delta clusters', async () => {
  const base = buildMinimalWebmWithoutDurationOrCues();
  const header = base.slice(0, (await inspectWebmMetadata(base)).firstClusterOffset);
  const cluster = (tick: number, key: boolean) => encodeShortEl([0x1f, 0x43, 0xb6, 0x75], concatBytes([
    encodeShortEl([0xe7], new Uint8Array([tick])),
    encodeShortEl([0xa3], new Uint8Array([0x82, 0, 0, 0x80, 1])),
    encodeShortEl([0xa3], new Uint8Array([0x81, 0, 0, key ? 0x80 : 0, 2])),
  ]));
  const source = new Blob([header, cluster(0, true), cluster(40, false), cluster(80, true)], { type: 'video/webm' });
  const repaired = await ensureSeekableWebm(source, 120);
  const index = await inspectWebmMetadata(repaired.blob);
  assert.equal(index.clusters.length, 3);
  const cues = new Uint8Array(await repaired.blob.slice(index.clustersEndOffset).arrayBuffer());
  const times = [];
  for (let i = 0; i + 2 < cues.length; i++) {
    if (cues[i] === 0xb3 && cues[i + 1] === 0x81) times.push(cues[i + 2]);
  }
  assert.deepEqual(times, [0, 80]);
});

test('WebM sample placement uses track timestamps, signed block offsets and the container scale', () => {
  const el = (id: number[], ...bytes: number[]) => encodeShortEl(id, new Uint8Array(bytes));
  const entry = (n: number, type: number) =>
    el([0xae], ...el([0xd7], n), ...el([0x83], type));
  const header = concatBytes([
    el([0x1a, 0x45, 0xdf, 0xa3]),
    new Uint8Array([0x18, 0x53, 0x80, 0x67, 0xff]),
    el([0x15, 0x49, 0xa9, 0x66], ...el([0x2a, 0xd7, 0xb1], 0x1e, 0x84, 0x80)), // 2 ms
    el([0x16, 0x54, 0xae, 0x6b], ...entry(4, 2), ...entry(7, 1)),
    new Uint8Array([0x1f, 0x43, 0xb6, 0x75, 0xff]),
    el([0xe7], 100),
    el([0xa3], 0x87, 0xff, 0xfe, 0x80, 0x11), // video at tick 98
  ]);
  const withAudio = (ticks: number) => concatBytes([
    header,
    new Uint8Array([0x1f, 0x43, 0xb6, 0x75, 0xff]),
    el([0xe7], ticks >> 8, ticks & 255),
    el([0xa0], ...el([0xa1], 0x84, 0, 0, 0, 0x22)),
  ]);
  assert.equal(webmAudioLeadInSeconds(withAudio(442)), 0.688);
  assert.equal(webmAudioLeadInSeconds(withAudio(505)), 0.814);
  assert.equal(webmAudioLeadInSeconds(withAudio(98)), 0);
  assert.equal(webmAudioLeadInSeconds(withAudio(80)), 0);
  assert.equal(webmAudioLeadInSeconds(withAudio(442).slice(0, -1)), 0);
  assert.equal(webmAudioLeadInSeconds(header), 0);
  assert.equal(webmAudioLeadInSeconds(new Uint8Array([0, 1, 2])), 0);
});

test('BUG-07 malformed WebM bytes fail inspection safely without throwing', async () => {
  const garbage = new Blob([new Uint8Array([0x00, 0x11, 0x22, 0x33, 0x44, 0x55])], {
    type: 'video/webm',
  });
  const res = await inspectWebmMetadata(garbage);
  assert.equal(res.isWebm, false);
  assert.equal(res.validStructure, false);
  const repaired = await ensureSeekableWebm(garbage, 500);
  assert.equal(repaired.repaired, false);
  assert.equal(repaired.blob, garbage);
});

test('BUG-06 storage persistence & quota error detection degrade gracefully', async () => {
  const status = await getStoragePersistenceStatus();
  assert.equal(status, 'unsupported');
  const req = await requestPersistentStorageOnce();
  assert.equal(req.status, 'unsupported');
  assert.equal(req.requested, false);
  assert.ok(describeStoragePersistence('best-effort').includes('Best-effort'));
  assert.ok(describeStoragePersistence('persistent').includes('Persistent'));

  const qErr = new StorageQuotaError();
  assert.equal(isQuotaExceededError(qErr), true);
  assert.equal(isQuotaExceededError({ name: 'QuotaExceededError' }), true);
  assert.equal(isQuotaExceededError({ inner: { name: 'NS_ERROR_DOM_QUOTA_REACHED' } }), true);
  assert.equal(isQuotaExceededError(new Error('network error')), false);
});

test('SW update lifecycle blocks unsafe transitions and clears on idle', () => {
  const store = useProjectStore.getState();
  store.setProject(null);
  store.setView('landing');
  store.setExportModalOpen(false);
  assert.equal(getLocalSwUpdateBlockReason(), null);

  store.setView('recording');
  assert.ok(getLocalSwUpdateBlockReason()?.includes('recording'));

  store.setView('landing');
  store.setExportModalOpen(true);
  assert.ok(getLocalSwUpdateBlockReason()?.includes('export'));
  store.setExportModalOpen(false);

  store.beginBusyOperation('ai');
  assert.ok(getLocalSwUpdateBlockReason()?.includes('AI'));
  store.endBusyOperation('ai');

  store.beginBusyOperation('import');
  assert.ok(getLocalSwUpdateBlockReason()?.includes('import'));
  store.endBusyOperation('import');

  store.beginBusyOperation('recovery');
  assert.ok(getLocalSwUpdateBlockReason()?.includes('recovery'));
  store.endBusyOperation('recovery');

  assert.equal(getLocalSwUpdateBlockReason(), null);
});

test('project schema preserves originalScreenBlobId and audio captureSource safely', () => {
  const p = ensureProjectDefaults({
    id: 'proj_audio_1',
    title: 'Voice Note',
    createdAt: 1,
    updatedAt: 1,
    media: {
      screenBlobId: 'blob_repaired',
      originalScreenBlobId: 'blob_original',
      captureSource: 'audio',
      width: 1280,
      height: 720,
      durationMs: 3000,
      hasAudio: true,
      mimeType: 'audio/webm',
    },
    clips: [{ id: 'c1', sourceStartMs: 0, sourceEndMs: 3000, speed: 1 }],
    zoomSegments: [],
    canvasStyle: {
      aspectRatio: '16:9',
      backgroundType: 'gradient',
      gradientId: 'obsidian',
      solidColor: '#09090b',
      customImageBlur: 0,
      noiseEnabled: false,
      paddingPercent: 8,
      borderRadius: 12,
      shadowIntensity: 0.6,
      insetBorder: true,
      deviceFrame: 'none',
      macWindowChrome: false,
    },
    webcamConfig: {
      enabled: false,
      corner: 'bottom-right',
      shape: 'rounded',
      sizePercent: 18,
      borderWidth: 2,
      borderColor: '#ffffff',
      shadowEnabled: true,
      mirrored: true,
    },
    audioConfig: {
      muted: false,
      volume: 1,
      voiceEnhance: false,
      noiseReduction: false,
      autoRemoveSilence: false,
      silenceThresholdDb: -40,
      minSilenceMs: 650,
    },
  });

  const ids = collectProjectBlobIds(p);
  assert.ok(ids.includes('blob_repaired'));
  assert.ok(ids.includes('blob_original'));
  assert.equal(projectHasPrivacyOverlays(p), false);
});

test('BUG-07 unknown-size Clusters, truncated final Cluster, and audio-only WebM (TrackType=2) repair', async () => {
  const ebmlHeader = encodeShortEl([0x1a, 0x45, 0xdf, 0xa3], new Uint8Array([0x42, 0x86, 0x81, 0x01]));
  const info = encodeShortEl(
    [0x15, 0x49, 0xa9, 0x66],
    encodeShortEl([0x2a, 0xd7, 0xb1], new Uint8Array([0x0f, 0x42, 0x40]))
  );
  // Audio-only Tracks: TrackNumber=2, TrackType=2
  const trackEntryAudio = encodeShortEl(
    [0xae],
    concatBytes([encodeShortEl([0xd7], new Uint8Array([0x02])), encodeShortEl([0x83], new Uint8Array([0x02]))])
  );
  const tracksAudio = encodeShortEl([0x16, 0x54, 0xae, 0x6b], trackEntryAudio);
  const unknownClusterHdr = new Uint8Array([0x1f, 0x43, 0xb6, 0x75, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
  const tc0 = encodeShortEl([0xe7], new Uint8Array([0x00]));
  const tc1200 = encodeShortEl([0xe7], new Uint8Array([0x04, 0xb0]));
  const lastBlock = encodeShortEl([0xa3], new Uint8Array([0x82, 0, 0, 0x80, 0xaa, 0xbb]));
  const segHdrUnknown = new Uint8Array([0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);

  const audioUnknownClusterWebm = new Blob(
    [ebmlHeader, segHdrUnknown, info, tracksAudio, unknownClusterHdr, tc0, unknownClusterHdr, tc1200, lastBlock],
    { type: 'audio/webm' }
  );
  const pre = await inspectWebmMetadata(audioUnknownClusterWebm);
  assert.equal(pre.validStructure, true);
  assert.equal(pre.videoTrackNumber, 2);
  assert.equal(pre.clusters.length, 2);
  assert.equal(pre.clusters[0].sizeUnknown, true);

  const repairedAudio = await ensureSeekableWebm(audioUnknownClusterWebm);
  assert.equal(repairedAudio.repaired, true);
  const postAudio = await inspectWebmMetadata(repairedAudio.blob);
  assert.equal(postAudio.hasDuration, true);
  assert.equal(postAudio.hasCues, true);
  assert.equal(postAudio.clusters.every((c) => !c.sizeUnknown), true);
  assert.equal(postAudio.clusters[1].timecodeTicks, 1200);
  // A short MediaRecorder stream may consist entirely of one open-ended Cluster.
  for (const prefix of [[], [unknownClusterHdr, tc0]]) {
    const original = new Blob(
      [ebmlHeader, segHdrUnknown, info, tracksAudio, ...prefix, unknownClusterHdr, tc1200, lastBlock],
      { type: 'audio/webm' }
    );
    const repaired = await ensureSeekableWebm(original, 2000);
    assert.equal(repaired.repaired, true);
    const index = await inspectWebmMetadata(repaired.blob);
    const last = index.clusters[index.clusters.length - 1];
    const body = repaired.blob.slice(last.fileOffset + last.headerLen, index.clustersEndOffset);
    assert.deepEqual(new Uint8Array(await body.arrayBuffer()), concatBytes([tc1200, lastBlock]));
  }

  // Truncated finite trailing Cluster: claims 50,000 bytes but ends after 2 bytes
  const truncatedCluster = new Uint8Array([0x1f, 0x43, 0xb6, 0x75, 0x41, 0x38, 0xe7, 0x81, 0x05]);
  const truncatedWebm = new Blob([ebmlHeader, segHdrUnknown, info, tracksAudio, truncatedCluster], {
    type: 'video/webm',
  });
  const repairedTrunc = await ensureSeekableWebm(truncatedWebm, 1000);
  assert.equal(repairedTrunc.repaired, true);
  const postTrunc = await inspectWebmMetadata(repairedTrunc.blob);
  assert.equal(postTrunc.validStructure, true);
  assert.equal(postTrunc.hasCues, true);
});

test('BUG-06 isOpfsTempLocked fails conservatively without Web Locks & SW lifecycle blocks save error', async () => {
  // Exercise both states even on CI runtimes without native Web Locks.
  const origDesc = Object.getOwnPropertyDescriptor(globalThis.navigator, 'locks');
  try {
    Object.defineProperty(globalThis.navigator, 'locks', {
      configurable: true,
      value: { request: async (_key: string, _opts: unknown, callback: (lock: object) => boolean) => callback({}) },
    });
    assert.equal(await isOpfsTempLocked('framely_stream_1000_free.mp4'), false);
    Object.defineProperty(globalThis.navigator, 'locks', { value: undefined, configurable: true });
    assert.equal(await isOpfsTempLocked('framely_stream_1000_unknown.mp4'), true);
  } finally {
    if (origDesc) {
      Object.defineProperty(globalThis.navigator, 'locks', origDesc);
    } else {
      Reflect.deleteProperty(globalThis.navigator, 'locks');
    }
  }

  const store = useProjectStore.getState();
  store.setView('editor');
  useProjectStore.setState({ saveStatus: 'error' });
  const reason = getLocalSwUpdateBlockReason();
  assert.ok(reason && /Could not save the project/i.test(reason));
  useProjectStore.setState({ saveStatus: 'saved' });
  store.setProject(null);
  store.setView('landing');
});
