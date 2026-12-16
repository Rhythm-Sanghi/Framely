import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import {
  getBitrateForSettings,
  getWebmBitrateForSettings,
  estimateExportSizeRange,
} from '../../src/engine/export/webcodecsExporter.ts';
import {
  formatExportQualityLabel,
  sanitizeCustomExportPreset,
} from '../../src/engine/presets/exportPresets.ts';
import { projectExpectsAudio } from '../../src/engine/audio/audioProcessor.ts';
import {
  projectHasPrivacyOverlays,
  UNREDACTED_ARCHIVE_WARNING,
} from '../../src/engine/storage/projectArchive.ts';
import { matchSensitiveTextReason } from '../../src/engine/analysis/privacyScanner.ts';
import { ensureProjectDefaults } from '../../src/types/project.ts';

async function loadExtensionClassifier() {
  const code = await fs.readFile(path.resolve('extension', 'content.js'), 'utf8');
  const g = globalThis as unknown as {
    chrome?: unknown;
    __framelyExtensionPrivacy?: {
      isSensitiveOrEditableContext: (e: unknown, doc?: unknown) => boolean;
      classifyExtensionShortcut: (
        e: Record<string, unknown>,
        opts?: { keyboardEnabled?: boolean; inSensitiveContext?: boolean; doc?: unknown }
      ) => string[] | null;
    };
  };
  const prevChrome = g.chrome;
  delete g.chrome;
  delete g.__framelyExtensionPrivacy;
  // Evaluate pure content.js helper block inside Node without browser chrome globals
  new Function(code)();
  const exported = g.__framelyExtensionPrivacy!;
  if (prevChrome !== undefined) g.chrome = prevChrome;
  return exported;
}

test('SEC-04 extension: cursor-only default + suppresses AltGr, password, input, Shadow DOM, and IME typing', async () => {
  const ext = await loadExtensionClassifier();

  // Disabled by default (cursor-only)
  assert.equal(
    ext.classifyExtensionShortcut({ key: 'k', ctrlKey: true }, { keyboardEnabled: false }),
    null
  );

  // Legitimate shortcuts when explicitly enabled outside inputs
  assert.deepEqual(
    ext.classifyExtensionShortcut({ key: 'k', ctrlKey: true, getModifierState: () => false }, { keyboardEnabled: true }),
    ['Ctrl', 'K']
  );
  assert.deepEqual(
    ext.classifyExtensionShortcut(
      { key: 'p', ctrlKey: true, shiftKey: true, getModifierState: () => false },
      { keyboardEnabled: true }
    ),
    ['Ctrl', '⇧', 'P']
  );
  assert.deepEqual(
    ext.classifyExtensionShortcut({ key: 'ArrowRight', getModifierState: () => false }, { keyboardEnabled: true }),
    ['ArrowRight']
  );

  // AltGr / synthesized Ctrl+Alt printable characters suppressed
  assert.equal(
    ext.classifyExtensionShortcut(
      { key: '@', ctrlKey: true, altKey: true, getModifierState: (m: string) => m === 'AltGraph' },
      { keyboardEnabled: true }
    ),
    null
  );
  assert.equal(
    ext.classifyExtensionShortcut(
      { key: '€', ctrlKey: true, altKey: true, getModifierState: () => false },
      { keyboardEnabled: true }
    ),
    null
  );
  assert.equal(
    ext.classifyExtensionShortcut(
      { key: '[', ctrlKey: true, altKey: true, getModifierState: () => false },
      { keyboardEnabled: true }
    ),
    null
  );

  // Raw typing & IME composing suppressed
  assert.equal(ext.classifyExtensionShortcut({ key: 'a', getModifierState: () => false }, { keyboardEnabled: true }), null);
  assert.equal(
    ext.classifyExtensionShortcut({ key: 'k', ctrlKey: true, isComposing: true, getModifierState: () => false }, { keyboardEnabled: true }),
    null
  );

  // Password field / ordinary input / textarea / contenteditable / Shadow DOM suppression
  const passwordEl = { nodeType: 1, tagName: 'INPUT', getAttribute: (k: string) => (k === 'type' ? 'password' : null), hasAttribute: () => false };
  const inputEl = { nodeType: 1, tagName: 'INPUT', getAttribute: () => null, hasAttribute: () => false };
  const textareaEl = { nodeType: 1, tagName: 'TEXTAREA', getAttribute: () => null, hasAttribute: () => false };
  const ceEl = { nodeType: 1, tagName: 'DIV', isContentEditable: true, getAttribute: () => 'true', hasAttribute: () => false };
  const shadowDoc = { activeElement: { shadowRoot: { activeElement: passwordEl } } };

  for (const target of [passwordEl, inputEl, textareaEl, ceEl]) {
    assert.equal(
      ext.classifyExtensionShortcut(
        { key: 'k', ctrlKey: true, target, composedPath: () => [target], getModifierState: () => false },
        { keyboardEnabled: true, doc: null }
      ),
      null
    );
  }
  assert.equal(
    ext.classifyExtensionShortcut(
      { key: 'k', ctrlKey: true, getModifierState: () => false },
      { keyboardEnabled: true, doc: shadowDoc }
    ),
    null
  );
});

test('SEC-02 & SEC-04 desktop bridge: strict origins, pairing lifecycle, lease expiry, and AltGr suppression', () => {
  const pyScript = `
import sys, types, json, time
pynput = types.ModuleType('pynput')
pynput.mouse = types.SimpleNamespace(Controller=object, Button=types.SimpleNamespace(left=1,right=2,middle=3), Listener=object)
class DummyKey:
    ctrl='ctrl'; ctrl_l='ctrl_l'; ctrl_r='ctrl_r'; alt='alt'; alt_l='alt_l'; alt_r='alt_r'; alt_gr='alt_gr'
    shift='shift'; shift_l='shift_l'; shift_r='shift_r'; cmd='cmd'; cmd_l='cmd_l'; cmd_r='cmd_r'
    enter='enter'; esc='esc'; tab='tab'; backspace='backspace'; delete='delete'; space='space'
    up='up'; down='down'; left='left'; right='right'
class CharKey:
    def __init__(self, char, vk=0): self.char = char; self.vk = vk
pynput.keyboard = types.SimpleNamespace(Key=DummyKey, KeyCode=types.SimpleNamespace(from_char=lambda c: CharKey(c)), Listener=object)
websockets = types.ModuleType('websockets')
websockets.serve = None
websockets.exceptions = types.SimpleNamespace(ConnectionClosed=Exception)
sys.modules['pynput'] = pynput
sys.modules['websockets'] = websockets
sys.path.insert(0, r'${path.resolve('desktop-bridge').replace(/\\/g, '\\\\')}')
import framely_bridge as fb

# 1. Origin allowlist
assert fb.is_allowed_origin('https://framely.works', allow_dev=False) is True
for bad in [
    None, '', 'null', 'not-a-url', 'http://framely.works',
    'https://www.framely.works', 'https://sub.framely.works',
    'https://framely.pages.dev', 'https://evil.framely.pages.dev',
    'https://framely-studio.workers.dev', 'https://evil.framely-studio.workers.dev',
    'https://user@framely.works', 'https://framely.works:8443',
    'http://localhost:5173', 'http://127.0.0.1:4173', 'file://'
]:
    assert fb.is_allowed_origin(bad, allow_dev=False) is False, f'Unexpectedly allowed prod: {bad}'

assert fb.is_allowed_origin('http://localhost:5173', allow_dev=True) is True
assert fb.is_allowed_origin('http://127.0.0.1:4173', allow_dev=True) is True
assert fb.is_allowed_origin('http://localhost:9999', allow_dev=True) is False
assert fb.is_allowed_origin('https://framely.pages.dev', allow_dev=True) is False

# 2. Pairing & Authorization revocation
st = fb.BridgeState(allow_shortcuts_cli=True)
ws1, ws2 = object(), object()
assert st.start(ws1) is False  # unpaired cannot capture
ok_bad, _ = st.authorize_client(ws1, 'WRONG-CODE', keyboard_opt_in=True, announce_rotate=False)
assert ok_bad is False
code = st.pairing_code
ok_good, _ = st.authorize_client(ws1, code, keyboard_opt_in=True, announce_rotate=False)
assert ok_good is True
assert st.start(ws2) is False  # another client cannot hijack capture
assert st.start(ws1) is True

# Cursor-only default unless both CLI flag + opt-in
st_default = fb.BridgeState(allow_shortcuts_cli=False)
st_default.authorize_client(ws1, st_default.pairing_code, keyboard_opt_in=True, announce_rotate=False)
st_default.start(ws1)
st_default.active_raw_modifiers.add(DummyKey.ctrl_l)
st_default.on_key_press(CharKey('k'))
assert len(st_default.key_events) == 0

# AltGr & Windows LCtrl+RAlt suppressed cleanly; legitimate Ctrl+K / Ctrl+Shift+P allowed
st.active_raw_modifiers.clear()
st.on_key_press(DummyKey.ctrl_l)
st.on_key_press(DummyKey.alt_r)
st.on_key_press(CharKey('@'))
st.on_key_press(CharKey('€'))
st.on_key_press(CharKey('['))
st.active_raw_modifiers.clear()
st.on_key_press(DummyKey.alt_gr)
st.on_key_press(CharKey('@'))
st.active_raw_modifiers.clear()
assert len(st.key_events) == 0

st.on_key_press(DummyKey.ctrl_l)
st.on_key_press(CharKey('k'))
st.on_key_press(DummyKey.shift)
st.on_key_press(CharKey('p'))
assert [ev['keys'] for ev in st.key_events] == [['Ctrl', 'K'], ['Ctrl', 'Shift', 'P']]

# Stopping revokes authorization & rotates pairing code
old_code = code
payload = st.stop(ws1, announce_rotate=False)
assert payload is not None and len(payload['keyEvents']) == 2
assert st.pairing_code != old_code
assert st.is_client_authorized(ws1) is False
assert st.start(ws1) is False

# Disconnect also revokes active capture
code2 = st.pairing_code
assert st.authorize_client(ws1, code2, announce_rotate=False)[0] is True
assert st.start(ws1) is True
st.revoke_client(ws1, announce=False)
assert st.capturing is False and st.is_client_authorized(ws1) is False

print('PY_SECURITY_TESTS_OK')
`;
  const out = execFileSync('python', ['-c', pyScript], { encoding: 'utf8' });
  assert.ok(out.includes('PY_SECURITY_TESTS_OK'));
});

test('SEC-06 CSP: script-src excludes cdn.jsdelivr.net and runtimes are self-hosted', async () => {
  const headers = await fs.readFile(path.resolve('public', '_headers'), 'utf8');
  const scriptSrcLine = headers.match(/script-src[^;]+/)?.[0] ?? '';
  assert.ok(!scriptSrcLine.includes('cdn.jsdelivr.net'));
  assert.ok(!scriptSrcLine.includes("'unsafe-eval'"));
  assert.ok(scriptSrcLine.includes("'self'"));

  const segmenterSrc = await fs.readFile(path.resolve('src', 'engine', 'vision', 'cameraSegmenter.ts'), 'utf8');
  assert.ok(!segmenterSrc.includes('/latest/'));
  assert.ok(!segmenterSrc.includes('cdn.jsdelivr.net'));
  assert.ok(segmenterSrc.includes('SELFIE_SEGMENTER_MODEL_SHA256'));

  const scannerSrc = await fs.readFile(path.resolve('src', 'engine', 'analysis', 'privacyScanner.ts'), 'utf8');
  assert.ok(scannerSrc.includes('__OCR_RUNTIME_PATH__'));
  assert.ok(scannerSrc.includes("overlayType: PrivacyRedactionType = 'privacy-solid'"));
});

test('SEC-07, BUG-02, BUG-03: archive disclosures, Maximum quality presets, and VBR audio-aware range', () => {
  assert.ok(UNREDACTED_ARCHIVE_WARNING.includes('original, unredacted source media'));
  const cleanProj = ensureProjectDefaults({ id: 'p1', title: 'Clean' });
  assert.equal(projectHasPrivacyOverlays(cleanProj), false);

  const redactedProj = ensureProjectDefaults({
    id: 'p2',
    title: 'Redacted',
    annotations: [
      { id: 'a1', type: 'privacy-solid', startTimeMs: 0, endTimeMs: 2000, x: 0.1, y: 0.1, width: 0.2, height: 0.1, color: '#09090b' },
    ],
  });
  assert.equal(projectHasPrivacyOverlays(redactedProj), true);
  assert.equal(matchSensitiveTextReason('user@example.com'), 'Email');
  assert.equal(matchSensitiveTextReason('hello'), null);

  // BUG-02: UI labels Maximum while preserving lossless preset key & strict WebM monotonicity
  assert.equal(formatExportQualityLabel('lossless'), 'Maximum');
  const legacyPreset = sanitizeCustomExportPreset({
    id: 'cp1',
    name: 'Legacy',
    aspectRatio: '16:9',
    format: 'mp4',
    resolution: '1080p',
    fps: 60,
    quality: 'lossless',
  });
  assert.equal(legacyPreset?.quality, 'lossless');
  assert.ok(
    getWebmBitrateForSettings({ resolution: '1080p', fps: 60, quality: 'lossless' }) >
      getWebmBitrateForSettings({ resolution: '1080p', fps: 60, quality: 'high' })
  );
  assert.ok(
    getBitrateForSettings({ resolution: '1080p', fps: 60, quality: 'lossless' }) >
      getBitrateForSettings({ resolution: '1080p', fps: 60, quality: 'high' })
  );

  // BUG-03: silent video with synth music still expects audio; VBR range wraps realistic UI outputs
  const silentWithMusic = ensureProjectDefaults({
    id: 'p3',
    title: 'Music clip',
    media: { screenBlobId: 'b1', captureSource: 'screen', width: 1920, height: 1080, durationMs: 7500, hasAudio: false, mimeType: 'video/mp4' },
    musicTrack: { sourceType: 'synth', synthPreset: 'ambient', volume: 0.4, duckingAmount: 0.5, enabled: true },
  });
  assert.equal(projectExpectsAudio(silentWithMusic), true);

  const demoRange = estimateExportSizeRange(7500, { resolution: '1080p', fps: 60, quality: 'high' }, false, 'mp4');
  assert.ok(demoRange.lowBytes < 2_600_000 && demoRange.highBytes > 10_000_000);
  const webmRange = estimateExportSizeRange(7500, { resolution: '1080p', fps: 60, quality: 'high' }, true, 'webm');
  assert.notEqual(webmRange.highBytes, demoRange.highBytes);
});
