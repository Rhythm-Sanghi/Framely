import test from 'node:test';
import assert from 'node:assert/strict';

import { evaluateCapabilities } from '../../src/engine/capture/capabilities.ts';

test('evaluateCapabilities: desktop Chromium with full APIs enables screen, camera, mic, WebCodecs, and disk streaming', () => {
  const caps = evaluateCapabilities({
    isSecureContext: true,
    hasMediaDevices: true,
    hasGetDisplayMedia: true,
    hasGetUserMedia: true,
    hasMediaRecorder: true,
    isTypeSupported: (m) => m.startsWith('video/webm') || m.startsWith('audio/webm'),
    hasAudioContext: true,
    hasIndexedDB: true,
    hasWebCodecs: true,
    hasFilePicker: true,
    hasDocPip: true,
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/134.0.0.0',
    maxTouchPoints: 0,
  });

  assert.equal(caps.canRecordScreen, true);
  assert.equal(caps.canRecordScreenAndCamera, true);
  assert.equal(caps.canRecordCamera, true);
  assert.equal(caps.canRecordMicrophone, true);
  assert.equal(caps.canImportVideo, true);
  assert.equal(caps.canExportWebCodecs, true);
  assert.equal(caps.canDirectToDisk, true);
  assert.equal(caps.recommendedMode, 'screen');
  assert.equal(caps.displayCaptureLimitationReason, null);
});

test('evaluateCapabilities: mobile Safari / iOS without getDisplayMedia recommends camera-only and exposes MP4 MediaRecorder', () => {
  const caps = evaluateCapabilities({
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
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15',
    maxTouchPoints: 5,
  });

  assert.equal(caps.canRecordScreen, false);
  assert.equal(caps.canRecordScreenAndCamera, false);
  assert.equal(caps.canRecordCamera, true);
  assert.equal(caps.canRecordMicrophone, true);
  assert.equal(caps.canRecordAny, true);
  assert.equal(caps.recommendedMode, 'camera');
  assert.equal(caps.likelyMobileDevice, true);
  assert.match(caps.displayCaptureLimitationReason ?? '', /built-in screen recorder/i);
  assert.ok(caps.videoMimeTypes.includes('video/mp4'));
});

test('evaluateCapabilities: insecure HTTP context disables capture honestly while preserving import/edit checks', () => {
  const caps = evaluateCapabilities({
    isSecureContext: false,
    hasMediaDevices: false,
    hasGetDisplayMedia: false,
    hasGetUserMedia: false,
    hasMediaRecorder: true,
    isTypeSupported: () => true,
    hasAudioContext: true,
    hasIndexedDB: true,
    hasWebCodecs: false,
    hasFilePicker: false,
    hasDocPip: false,
  });

  assert.equal(caps.canRecordScreen, false);
  assert.equal(caps.canRecordCamera, false);
  assert.equal(caps.canRecordMicrophone, false);
  assert.equal(caps.canRecordAny, false);
  assert.equal(caps.canEdit, true);
  assert.equal(caps.canDirectToDisk, false);
  assert.equal(caps.recommendedMode, null);
  assert.match(caps.displayCaptureLimitationReason ?? '', /HTTPS/i);
});
