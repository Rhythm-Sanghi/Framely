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
import { DesktopBridgeClient } from '../../src/engine/capture/desktopBridgeClient.ts';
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

class MockBridgeSocket {
  static OPEN = 1;
  static CLOSED = 3;
  static instances: MockBridgeSocket[] = [];

  readyState = MockBridgeSocket.OPEN;
  sent: Array<Record<string, unknown>> = [];
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  onSendHook?: (msg: Record<string, unknown>, ws: MockBridgeSocket) => void;

  constructor(_url: string) {
    MockBridgeSocket.instances.push(this);
    queueMicrotask(() => {
      if (this.readyState === MockBridgeSocket.OPEN) {
        this.onopen?.({});
      }
    });
  }

  send(raw: string) {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    this.sent.push(parsed);
    this.onSendHook?.(parsed, this);
  }

  receive(payload: unknown) {
    if (this.readyState !== MockBridgeSocket.OPEN) return;
    this.onmessage?.({ data: JSON.stringify(payload) });
  }

  close() {
    if (this.readyState === MockBridgeSocket.CLOSED) return;
    this.readyState = MockBridgeSocket.CLOSED;
    this.onclose?.({});
  }
}

async function withMockWebSocket<T>(fn: () => Promise<T>): Promise<T> {
  const prev = (globalThis as unknown as { WebSocket?: unknown }).WebSocket;
  MockBridgeSocket.instances = [];
  (globalThis as unknown as { WebSocket: unknown }).WebSocket = MockBridgeSocket;
  try {
    return await fn();
  } finally {
    if (prev === undefined) {
      delete (globalThis as unknown as { WebSocket?: unknown }).WebSocket;
    } else {
      (globalThis as unknown as { WebSocket: unknown }).WebSocket = prev;
    }
  }
}

function attachProtocolMock(
  ws: MockBridgeSocket,
  opts: {
    validToken?: string;
    shortcutsCliEnabled?: boolean | undefined;
    omitCursorOnlyInPaired?: boolean;
    leaseExpiresInSec?: number;
    rejectStartCapture?: boolean;
    autoRevokeOnStop?: boolean;
    finalBatchOnStop?: { cursorEvents?: unknown[]; keyEvents?: unknown[] };
  } = {}
) {
  const validToken = opts.validToken ?? 'ABCD-1234';
  const autoRevoke = opts.autoRevokeOnStop ?? true;
  ws.onSendHook = (msg) => {
    queueMicrotask(() => {
      if (msg.type === 'PING') {
        const hello: Record<string, unknown> = {
          type: 'HELLO',
          version: '2.1.1',
          platform: 'Windows',
          authRequired: true,
          paired: false,
        };
        if (opts.shortcutsCliEnabled !== undefined) {
          hello.shortcutsCliEnabled = opts.shortcutsCliEnabled;
        }
        ws.receive(hello);
      } else if (msg.type === 'PAIR') {
        if (msg.token === validToken) {
          const paired: Record<string, unknown> = {
            type: 'PAIRED',
            version: '2.1.1',
            screenWidth: 1920,
            screenHeight: 1080,
            platform: 'Windows',
            leaseExpiresInSec: opts.leaseExpiresInSec ?? 1800,
          };
          if (!opts.omitCursorOnlyInPaired) {
            paired.cursorOnly = !(Boolean(opts.shortcutsCliEnabled) && Boolean(msg.keyboardOptIn));
          }
          ws.receive(paired);
        } else {
          ws.receive({
            type: 'AUTH_ERROR',
            code: 'INVALID_OR_EXPIRED_TOKEN',
            error: 'Invalid pairing code.',
          });
        }
      } else if (msg.type === 'START_CAPTURE' && opts.rejectStartCapture) {
        ws.receive({
          type: 'AUTH_ERROR',
          code: 'PAIRING_REQUIRED',
          error: 'Session not paired.',
        });
      } else if (msg.type === 'STOP_CAPTURE' && autoRevoke) {
        if (opts.finalBatchOnStop) {
          ws.receive({ type: 'TELEMETRY', ...opts.finalBatchOnStop });
        }
        ws.receive({
          type: 'AUTHORIZATION_REVOKED',
          reason: 'Capture stopped; pairing rotated for next session.',
        });
      }
    });
  };
}

test('SEC-02 DesktopBridgeClient: fail-closed authorization, buffer lifecycle, and keyboard privacy', async () => {
  await withMockWebSocket(async () => {
    const client = new DesktopBridgeClient();

    // 14. Unpaired stopCapture sends no STOP_CAPTURE and returns null
    assert.equal(await client.stopCapture(), null);

    // Connect without pairing code -> unpaired
    const pConnect = client.connect();
    const ws1 = MockBridgeSocket.instances[0];
    attachProtocolMock(ws1, { shortcutsCliEnabled: true });
    assert.equal(await pConnect, false);
    assert.equal(client.getSnapshot().status, 'unpaired');

    // 1. Telemetry before pairing is rejected
    ws1.receive({
      type: 'TELEMETRY',
      cursorEvents: [{ t: 1, x: 0.1, y: 0.1, type: 'click', cursorStyle: 'pointer' }],
      keyEvents: [{ t: 2, keys: ['Ctrl', 'K'], durationMs: 500 }],
    });
    assert.equal(await client.stopCapture(), null);
    assert.equal(ws1.sent.some((m) => m.type === 'STOP_CAPTURE'), false);

    // 2. Failed pairing does not authorize telemetry
    assert.equal(await client.pair('BAD0-0000', true), false);
    assert.equal(client.getSnapshot().status, 'unpaired');
    ws1.receive({
      type: 'TELEMETRY',
      cursorEvents: [{ t: 3, x: 0.2, y: 0.2, type: 'click', cursorStyle: 'pointer' }],
    });
    assert.equal(client.startCapture(), false);
    assert.equal(await client.stopCapture(), null);

    // 3. Paired but inactive capture does not accept telemetry
    assert.equal(await client.pair('ABCD-1234', false), true);
    assert.equal(client.getSnapshot().status, 'paired');
    ws1.receive({
      type: 'TELEMETRY',
      cursorEvents: [{ t: 4, x: 0.3, y: 0.3, type: 'move', cursorStyle: 'default' }],
    });
    assert.equal(await client.stopCapture(), null);

    // 4. Failed capture startup (server rejects START_CAPTURE) does not authorize telemetry
    attachProtocolMock(ws1, { shortcutsCliEnabled: true, rejectStartCapture: true });
    assert.equal(await client.pair('ABCD-1234', false), true);
    assert.equal(client.startCapture(), true);
    await new Promise((r) => queueMicrotask(r));
    assert.equal(client.getSnapshot().status, 'unpaired');
    ws1.receive({
      type: 'TELEMETRY',
      cursorEvents: [{ t: 5, x: 0.4, y: 0.4, type: 'click', cursorStyle: 'pointer' }],
    });
    assert.equal(await client.stopCapture(), null);

    // 5 & 6 & 12. Cursor-only authorized active capture accepts cursor events, rejects key events, and preserves on completion
    attachProtocolMock(ws1, {
      shortcutsCliEnabled: true,
      finalBatchOnStop: {
        cursorEvents: [{ t: 20, x: 0.55, y: 0.55, type: 'move', cursorStyle: 'default' }],
        keyEvents: [{ t: 21, keys: ['Ctrl', 'X'], durationMs: 300 }],
      },
    });
    assert.equal(await client.pair('ABCD-1234', false), true);
    assert.equal(client.startCapture(), true);
    ws1.receive({
      type: 'TELEMETRY',
      cursorEvents: [{ t: 10, x: 0.5, y: 0.5, type: 'click', cursorStyle: 'pointer' }],
      keyEvents: [{ t: 11, keys: ['Ctrl', 'K'], durationMs: 300 }],
    });
    const cursorOnlyResult = await client.stopCapture();
    assert.ok(cursorOnlyResult);
    assert.equal(cursorOnlyResult.source, 'desktop-bridge');
    assert.equal(cursorOnlyResult.cursorEvents.length, 2);
    assert.deepEqual(cursorOnlyResult.keyEvents, []);

    // 13. Telemetry after capture completion is rejected
    ws1.receive({
      type: 'TELEMETRY',
      cursorEvents: [{ t: 30, x: 0.9, y: 0.9, type: 'click', cursorStyle: 'pointer' }],
    });
    assert.equal(await client.stopCapture(), null);

    // 7. Missing keyboard capability information fails closed (no cursorOnly/shortcutsCliEnabled -> cursorOnly: true)
    client.disconnect();
    const pMissing = client.connect('ABCD-1234', true);
    const wsMissing = MockBridgeSocket.instances[MockBridgeSocket.instances.length - 1];
    attachProtocolMock(wsMissing, { shortcutsCliEnabled: undefined, omitCursorOnlyInPaired: true });
    assert.equal(await pMissing, true);
    assert.equal(client.getSnapshot().info?.cursorOnly, true);
    assert.equal(client.startCapture(), true);
    wsMissing.receive({
      type: 'TELEMETRY',
      cursorEvents: [{ t: 40, x: 0.25, y: 0.25, type: 'click', cursorStyle: 'pointer' }],
      keyEvents: [{ t: 41, keys: ['Ctrl', 'P'], durationMs: 400 }],
    });
    const missingCapResult = await client.stopCapture();
    assert.ok(missingCapResult);
    assert.equal(missingCapResult.cursorEvents.length, 1);
    assert.deepEqual(missingCapResult.keyEvents, []);

    // 8 & 15. Explicitly authorized keyboard capture preserves permitted shortcuts without stale telemetry
    client.disconnect();
    const pKey = client.connect('ABCD-1234', true);
    const wsKey = MockBridgeSocket.instances[MockBridgeSocket.instances.length - 1];
    attachProtocolMock(wsKey, { shortcutsCliEnabled: true });
    assert.equal(await pKey, true);
    assert.equal(client.getSnapshot().info?.cursorOnly, false);
    assert.equal(client.startCapture(), true);
    wsKey.receive({
      type: 'TELEMETRY',
      cursorEvents: [{ t: 50, x: 0.6, y: 0.6, type: 'click', cursorStyle: 'pointer' }],
      keyEvents: [{ t: 51, keys: ['Ctrl', 'K'], durationMs: 800 }],
    });
    const keyResult = await client.stopCapture();
    assert.ok(keyResult);
    assert.equal(keyResult.cursorEvents.length, 1);
    assert.deepEqual(keyResult.keyEvents, [{ t: 51, keys: ['Ctrl', 'K'], durationMs: 800 }]);

    // Continue subsequent tests on wsKey
    const wsActive = wsKey;

    // 9a. Revoked authorization mid-capture clears buffers and rejects subsequent telemetry
    assert.equal(await client.pair('ABCD-1234', true), true);
    assert.equal(client.startCapture(), true);
    wsActive.receive({
      type: 'TELEMETRY',
      cursorEvents: [{ t: 60, x: 0.7, y: 0.7, type: 'click', cursorStyle: 'pointer' }],
    });
    wsActive.receive({ type: 'AUTHORIZATION_REVOKED', reason: 'Manual revoke' });
    assert.equal(client.getSnapshot().status, 'unpaired');
    wsActive.receive({
      type: 'TELEMETRY',
      cursorEvents: [{ t: 61, x: 0.8, y: 0.8, type: 'click', cursorStyle: 'pointer' }],
    });
    assert.equal(await client.stopCapture(), null);

    // 9b. Expired lease rejects subsequent telemetry
    const realNow = Date.now;
    let fakeNow = 1_000_000;
    Date.now = () => fakeNow;
    try {
      attachProtocolMock(wsActive, { shortcutsCliEnabled: true, leaseExpiresInSec: 10 });
      assert.equal(await client.pair('ABCD-1234', false), true);
      assert.equal(client.startCapture(), true);
      fakeNow += 20_000; // exceed 10s lease
      wsActive.receive({
        type: 'TELEMETRY',
        cursorEvents: [{ t: 70, x: 0.15, y: 0.15, type: 'click', cursorStyle: 'pointer' }],
      });
      assert.equal(client.getSnapshot().status, 'unpaired');
      assert.equal(await client.stopCapture(), null);
    } finally {
      Date.now = realNow;
    }

    // 10. Disconnect clears buffers & invalidates session
    attachProtocolMock(wsActive, { shortcutsCliEnabled: true });
    assert.equal(await client.pair('ABCD-1234', false), true);
    assert.equal(client.startCapture(), true);
    wsActive.receive({
      type: 'TELEMETRY',
      cursorEvents: [{ t: 80, x: 0.45, y: 0.45, type: 'click', cursorStyle: 'pointer' }],
    });
    client.disconnect();
    assert.equal(client.getSnapshot().status, 'disconnected');
    assert.equal(await client.stopCapture(), null);

    // 11. Stale WebSocket messages cannot contaminate a new recording
    const pConn2 = client.connect('ABCD-1234', false);
    const ws2 = MockBridgeSocket.instances[MockBridgeSocket.instances.length - 1];
    attachProtocolMock(ws2, { shortcutsCliEnabled: true });
    assert.equal(await pConn2, true);
    assert.equal(client.startCapture(), true);
    // Simulate stale wsActive firing messages/close after replacement
    wsActive.readyState = MockBridgeSocket.OPEN;
    wsActive.receive({
      type: 'TELEMETRY',
      cursorEvents: [{ t: 999, x: 0.99, y: 0.99, type: 'click', cursorStyle: 'pointer' }],
    });
    wsActive.close();
    assert.equal(client.getSnapshot().status, 'paired');
    ws2.receive({
      type: 'TELEMETRY',
      cursorEvents: [{ t: 90, x: 0.35, y: 0.35, type: 'click', cursorStyle: 'pointer' }],
    });
    const isolatedResult = await client.stopCapture();
    assert.ok(isolatedResult);
    assert.deepEqual(isolatedResult.cursorEvents, [
      { t: 90, x: 0.35, y: 0.35, type: 'click', cursorStyle: 'pointer' },
    ]);
  });
});
