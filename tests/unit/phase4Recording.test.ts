import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateCapabilities } from '../../src/engine/capture/capabilities.ts';
import {
  estimateRemainingRecordingSeconds,
  finishChunkRecorder,
  parseRecordingQualityPreset,
  RecordingFinalizationError,
} from '../../src/engine/capture/captureEngine.ts';
import {
  BUILTIN_RECORDING_PRESETS,
  deleteCustomRecordingPreset,
  duplicateCustomRecordingPreset,
  getDefaultRecordingPreferences,
  loadCustomRecordingPresets,
  loadRecordingPreferences,
  renameCustomRecordingPreset,
  resetRecordingPreferences,
  resolveReconciledDevicePreference,
  saveCustomRecordingPreset,
  saveRecordingPreferences,
} from '../../src/engine/capture/recordingPresets.ts';

function withMockLocalStorage(fn: () => void): void {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
  const g = globalThis as unknown as { localStorage?: unknown };
  const prev = g.localStorage;
  g.localStorage = mockStorage;
  try {
    fn();
  } finally {
    if (prev === undefined) {
      delete g.localStorage;
    } else {
      g.localStorage = prev;
    }
  }
}

test('short take silences inputs and waits for bytes, then the final stop event', async () => {
  const track = { enabled: true };
  const recorder = Object.assign(new EventTarget(), {
    stream: { getTracks: () => [track] },
    state: 'recording',
    stop() { this.state = 'inactive'; },
  });
  const complete = finishChunkRecorder(recorder as unknown as MediaRecorder, true);
  assert.equal(track.enabled, false);
  const emit = (size: number) => recorder.dispatchEvent(
    Object.assign(new Event('dataavailable'), { data: new Blob([new Uint8Array(size)]) })
  );
  emit(0);
  assert.equal(recorder.state, 'recording');
  emit(1);
  assert.equal(recorder.state, 'inactive');
  const alreadyInactive = finishChunkRecorder(recorder as unknown as MediaRecorder, false);
  let finished = false;
  void alreadyInactive.then(() => { finished = true; });
  await Promise.resolve();
  assert.equal(finished, false);
  emit(8192);
  recorder.dispatchEvent(new Event('stop'));
  assert.deepEqual(await Promise.all([complete, alreadyInactive]), [true, true]);
});

test('evaluateCapabilities detects Android, iOS, Region/Element Capture, and PWA status without UA-only breakage', () => {
  const androidCaps = evaluateCapabilities({
    isSecureContext: true,
    hasMediaDevices: true,
    hasGetDisplayMedia: false,
    hasGetUserMedia: true,
    hasMediaRecorder: true,
    isTypeSupported: (m) => m.startsWith('video/webm') || m.startsWith('audio/webm'),
    hasAudioContext: true,
    hasIndexedDB: true,
    hasWebCodecs: true,
    hasFilePicker: false,
    hasDocPip: false,
    hasRegionCapture: false,
    hasElementCapture: false,
    isStandalonePwa: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/134.0.0.0 Mobile Safari/537.36',
    maxTouchPoints: 5,
  });
  assert.equal(androidCaps.mobilePlatform, 'android');
  assert.equal(androidCaps.likelyMobileDevice, true);
  assert.equal(androidCaps.isStandalonePwa, true);
  assert.equal(androidCaps.canRecordScreen, false);
  assert.equal(androidCaps.canRecordCamera, true);
  assert.equal(androidCaps.canRecordMicrophone, true);
  assert.equal(androidCaps.recommendedMode, 'camera');
  assert.match(androidCaps.displayCaptureLimitationReason ?? '', /Android/i);

  const iosCaps = evaluateCapabilities({
    isSecureContext: true,
    hasMediaDevices: true,
    hasGetDisplayMedia: false,
    hasGetUserMedia: true,
    hasMediaRecorder: true,
    isTypeSupported: (m) => m.startsWith('video/mp4') || m.startsWith('audio/mp4'),
    hasAudioContext: true,
    hasIndexedDB: true,
    hasWebCodecs: true,
    hasFilePicker: false,
    hasDocPip: false,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    maxTouchPoints: 5,
  });
  assert.equal(iosCaps.mobilePlatform, 'ios');
  assert.equal(iosCaps.recommendedMode, 'camera');
  assert.match(iosCaps.displayCaptureLimitationReason ?? '', /Control Center/i);

  const desktopCaps = evaluateCapabilities({
    isSecureContext: true,
    hasMediaDevices: true,
    hasGetDisplayMedia: true,
    hasGetUserMedia: true,
    hasMediaRecorder: true,
    hasAudioContext: true,
    hasIndexedDB: true,
    hasWebCodecs: true,
    hasFilePicker: true,
    hasDocPip: true,
    hasRegionCapture: true,
    hasElementCapture: true,
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/134.0.0.0',
    maxTouchPoints: 0,
  });
  assert.equal(desktopCaps.mobilePlatform, 'desktop');
  assert.equal(desktopCaps.hasRegionCapture, true);
  assert.equal(desktopCaps.hasElementCapture, true);
});

test('parseRecordingQualityPreset covers 720p, 1080p, 1440p, 4K and 30/60 fps with scaled bitrates', () => {
  const hd = parseRecordingQualityPreset('720p30');
  assert.deepEqual({ width: hd.width, height: hd.height, fps: hd.fps }, { width: 1280, height: 720, fps: 30 });

  const qhd = parseRecordingQualityPreset('1440p60');
  assert.deepEqual({ width: qhd.width, height: qhd.height, fps: qhd.fps }, { width: 2560, height: 1440, fps: 60 });
  assert.ok(qhd.videoBitsPerSecond > hd.videoBitsPerSecond);

  const uhd = parseRecordingQualityPreset('2160p60');
  assert.deepEqual({ width: uhd.width, height: uhd.height, fps: uhd.fps }, { width: 3840, height: 2160, fps: 60 });
  assert.ok(uhd.videoBitsPerSecond >= 24_000_000);
});

test('estimateRemainingRecordingSeconds subtracts safety reserve and degrades safely on invalid inputs', () => {
  assert.equal(estimateRemainingRecordingSeconds(null, 500_000), null);
  assert.equal(estimateRemainingRecordingSeconds(500 * 1024 * 1024, 0), null);
  assert.equal(estimateRemainingRecordingSeconds(10 * 1024 * 1024, 1_000_000), 0);

  const sec = estimateRemainingRecordingSeconds(132 * 1024 * 1024, 1_000_000);
  // 132 MiB - 32 MiB reserve = 100 MiB / 1_000_000 B/s ≈ 104s
  assert.ok(sec !== null && sec >= 100 && sec <= 106);
});

test('recordingPresets supports built-in workflows, custom preset CRUD, passive persistence & reset', () => {
  assert.equal(BUILTIN_RECORDING_PRESETS.length, 7);
  const vertical = BUILTIN_RECORDING_PRESETS.find((p) => p.id === 'vertical-creator');
  assert.equal(vertical?.settings.preferredAspectRatio, '9:16');

  withMockLocalStorage(() => {
    const initial = loadRecordingPreferences('screen');
    assert.equal(initial.workflowMode, 'screen');
    assert.equal(initial.countdown, 3);

    const updated = {
      ...getDefaultRecordingPreferences('screen'),
      workflowMode: 'screen-cam' as const,
      qualityPreset: '1440p60' as const,
      countdown: 10 as const,
      webcamDeviceId: 'cam_usb_01',
      micDeviceId: 'mic_usb_01',
    };
    saveRecordingPreferences(updated);

    const reloaded = loadRecordingPreferences('screen');
    assert.equal(reloaded.workflowMode, 'screen-cam');
    assert.equal(reloaded.qualityPreset, '1440p60');
    assert.equal(reloaded.countdown, 10);
    assert.equal(reloaded.webcamDeviceId, 'cam_usb_01');

    // Custom preset CRUD
    let custom = saveCustomRecordingPreset('Weekly Update', reloaded);
    assert.equal(custom.length, 1);
    const id = custom[0].id;
    custom = renameCustomRecordingPreset(id, 'Renamed Weekly');
    assert.equal(custom[0].name, 'Renamed Weekly');
    custom = duplicateCustomRecordingPreset(id);
    assert.equal(custom.length, 2);
    custom = deleteCustomRecordingPreset(custom[0].id);
    assert.equal(custom.length, 1);
    assert.equal(loadCustomRecordingPresets().length, 1);

    // Reset restores safe defaults cleanly
    const reset = resetRecordingPreferences('screen');
    assert.equal(reset.workflowMode, 'screen');
    assert.equal(reset.countdown, 3);
    assert.equal(reset.webcamDeviceId, '');
  });
});

test('resolveReconciledDevicePreference preserves ungranted redacted IDs and clears missing hardware post-permission', () => {
  // Pre-permission: browser returns empty deviceId strings -> keep remembered ID passively
  const prePerm = resolveReconciledDevicePreference('mic_saved_99', [
    { deviceId: '', label: 'Microphone 1' },
  ]);
  assert.deepEqual(prePerm, { deviceId: 'mic_saved_99', missingRemembered: false });

  // Post-permission: remembered device still plugged in -> keep it
  const present = resolveReconciledDevicePreference('mic_saved_99', [
    { deviceId: 'mic_builtin', label: 'Built-in' },
    { deviceId: 'mic_saved_99', label: 'USB Podcaster' },
  ]);
  assert.deepEqual(present, { deviceId: 'mic_saved_99', missingRemembered: false });

  // Post-permission: remembered USB mic unplugged -> fall back gracefully
  const unplugged = resolveReconciledDevicePreference('mic_saved_99', [
    { deviceId: 'mic_builtin', label: 'Built-in' },
  ]);
  assert.deepEqual(unplugged, { deviceId: '', missingRemembered: true });
});

test('RecordingFinalizationError preserves optional recoverable media blob for user backup', () => {
  const blob = new Blob(['webm-bytes'], { type: 'video/webm' });
  const err = new RecordingFinalizationError('Quota exceeded during save', {
    recoverableBlob: blob,
    recoverableMimeType: 'video/webm',
  });
  assert.equal(err.name, 'RecordingFinalizationError');
  assert.equal(err.recoverableBlob?.size, 10);
  assert.equal(err.recoverableMimeType, 'video/webm');
});
