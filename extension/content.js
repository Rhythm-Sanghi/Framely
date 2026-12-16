// Framely — Recording-Scoped Telemetry Content Script
// Dynamically injected ONLY during authorized recording sessions (via activeTab or optional host permission).
// Keyboard tracking is DISABLED by default, suppresses editable/password/Shadow DOM inputs and AltGr,
// and tears down all listeners immediately when recording stops.

(() => {
  const ALLOWED_COMMAND_KEYS = new Set([
    'Enter',
    'Escape',
    'Tab',
    'Backspace',
    'Delete',
    'Space',
    ' ',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'Home',
    'End',
    'PageUp',
    'PageDown',
    '/',
    '.',
    ',',
    '-',
    '=',
  ]);

  function getDeepActiveElement(doc) {
    let el = doc?.activeElement || null;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) {
      el = el.shadowRoot.activeElement;
    }
    return el;
  }

  function isSensitiveElementNode(node) {
    if (!node || typeof node !== 'object' || node.nodeType !== 1) return false;
    const tag = String(node.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (node.isContentEditable) return true;
    const ceAttr = typeof node.getAttribute === 'function' ? node.getAttribute('contenteditable') : null;
    if (ceAttr !== null && String(ceAttr).toLowerCase() !== 'false') return true;
    const role = typeof node.getAttribute === 'function' ? String(node.getAttribute('role') || '').toLowerCase() : '';
    if (role === 'textbox' || role === 'searchbox' || role === 'combobox') return true;
    const ac = typeof node.getAttribute === 'function' ? String(node.getAttribute('autocomplete') || '').toLowerCase() : '';
    if (ac && (ac.includes('password') || ac.includes('cc-') || ac.includes('one-time-code'))) return true;
    if (typeof node.hasAttribute === 'function' && (node.hasAttribute('data-private') || node.hasAttribute('data-sensitive'))) {
      return true;
    }
    return false;
  }

  function isSensitiveOrEditableContext(event, doc = typeof document !== 'undefined' ? document : null) {
    if (event && typeof event.composedPath === 'function') {
      const path = event.composedPath();
      for (const node of path) {
        if (isSensitiveElementNode(node)) return true;
      }
    }
    if (event?.target && isSensitiveElementNode(event.target)) return true;
    const deepActive = getDeepActiveElement(doc);
    if (isSensitiveElementNode(deepActive)) return true;
    return false;
  }

  function formatKeyLabel(key) {
    if (key === ' ') return 'Space';
    if (key.length === 1) return key.toUpperCase();
    return key;
  }

  /**
   * Privacy-preserving shortcut classifier:
   * - Rejects all events inside inputs, textareas, password fields, contenteditable, and Shadow DOM inputs.
   * - Rejects IME composition, AltGraph, and synthesized Ctrl+Alt printable characters.
   * - Rejects raw unmodified character typing and ambiguous symbols.
   */
  function classifyExtensionShortcut(e, opts = {}) {
    if (!e || opts.keyboardEnabled === false) return null;
    if (e.isComposing) return null;
    if (e.key === 'AltGraph') return null;
    if (typeof e.getModifierState === 'function' && e.getModifierState('AltGraph')) return null;

    if (opts.inSensitiveContext || isSensitiveOrEditableContext(e, opts.doc)) {
      return null;
    }

    const modOnly = new Set(['Meta', 'Control', 'Alt', 'Shift', 'OS', 'AltGraph']);
    if (modOnly.has(e.key)) return null;

    const meta = Boolean(e.metaKey);
    const ctrl = Boolean(e.ctrlKey);
    const alt = Boolean(e.altKey);
    const shift = Boolean(e.shiftKey);

    // Synthesized Ctrl+Alt on international keyboards produces AltGr printable input; drop unless Meta is held
    if (ctrl && alt && !meta && typeof e.key === 'string' && e.key.length === 1) {
      return null;
    }

    const hasCommandModifier = meta || ctrl || alt;
    const isFnKey = /^F(?:[1-9]|1[0-2])$/.test(String(e.key || ''));
    const isStandaloneNav = e.key === 'Escape' || isFnKey || (!shift && String(e.key || '').startsWith('Arrow'));

    if (!hasCommandModifier && !isStandaloneNav) {
      return null;
    }

    let keyLabel = null;
    if (typeof e.key === 'string' && e.key.length === 1 && /^[a-zA-Z0-9]$/.test(e.key)) {
      keyLabel = formatKeyLabel(e.key);
    } else if (ALLOWED_COMMAND_KEYS.has(e.key) || isFnKey) {
      keyLabel = formatKeyLabel(e.key);
    } else if (hasCommandModifier && typeof e.code === 'string' && /^Key([A-Z])$/.test(e.code)) {
      keyLabel = e.code.slice(3);
    } else if (hasCommandModifier && typeof e.code === 'string' && /^Digit([0-9])$/.test(e.code)) {
      keyLabel = e.code.slice(5);
    }

    if (!keyLabel) return null;

    const keys = [];
    const platform = typeof navigator !== 'undefined' ? navigator.platform || '' : '';
    const isMac = platform.toUpperCase().includes('MAC');
    if (meta) keys.push(isMac ? '⌘' : 'Win');
    if (ctrl) keys.push('Ctrl');
    if (alt) keys.push(isMac ? '⌥' : 'Alt');
    if (shift && hasCommandModifier) keys.push('⇧');
    keys.push(keyLabel);

    return keys;
  }

  // Export pure helpers when loaded inside Node unit tests (zero browser side effects)
  if (typeof globalThis !== 'undefined' && typeof chrome === 'undefined') {
    globalThis.__framelyExtensionPrivacy = {
      isSensitiveElementNode,
      isSensitiveOrEditableContext,
      classifyExtensionShortcut,
    };
    return;
  }

  // Clean up any prior injected instance cleanly before binding listeners
  if (typeof window.__framelyTelemetryCleanup === 'function') {
    window.__framelyTelemetryCleanup();
  }

  let capturing = false;
  let keyboardOptIn = false;
  let recordingStartEpoch = 0;
  let lastMoveSent = 0;
  let pendingCursor = [];
  let pendingKeys = [];
  let flushTimer = null;

  let drawMode = false;
  let laserMode = false;
  let isDrawingStroke = false;
  let overlayCanvas = null;
  let overlayCtx = null;
  const laserTrail = [];
  const committedStrokes = [];
  let currentStroke = null;
  let overlayRaf = 0;

  function detectCursorStyle(target) {
    if (!target || !(target instanceof Element)) return 'default';
    try {
      const style = window.getComputedStyle(target).cursor;
      if (style === 'pointer') return 'pointer';
      if (style === 'text' || style === 'vertical-text') return 'text';
    } catch {
      // Ignore cross-origin frame access errors
    }
    return 'default';
  }

  function normalizeCoords(e) {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    return {
      x: Math.max(0, Math.min(1, e.clientX / w)),
      y: Math.max(0, Math.min(1, e.clientY / h)),
    };
  }

  function elapsedMs() {
    return Math.max(0, Date.now() - recordingStartEpoch);
  }

  function flushBatch() {
    if (!capturing || (pendingCursor.length === 0 && pendingKeys.length === 0)) return;
    const cursorBatch = pendingCursor;
    const keyBatch = pendingKeys;
    pendingCursor = [];
    pendingKeys = [];

    chrome.runtime
      .sendMessage({
        type: 'SSW_TELEMETRY_BATCH',
        cursorEvents: cursorBatch,
        keyEvents: keyBatch,
      })
      .catch(() => {});
  }

  function onPointerMove(e) {
    if (laserMode) {
      laserTrail.push({ x: e.clientX, y: e.clientY, t: performance.now() });
      kickOverlayLoop();
    }
    if (!capturing) return;
    const now = performance.now();
    if (now - lastMoveSent < 16) return;
    lastMoveSent = now;
    const { x, y } = normalizeCoords(e);
    pendingCursor.push({
      t: elapsedMs(),
      x,
      y,
      type: 'move',
      cursorStyle: detectCursorStyle(e.target),
    });
  }

  function onPointerClick(e) {
    if (!capturing) return;
    const { x, y } = normalizeCoords(e);
    pendingCursor.push({
      t: elapsedMs(),
      x,
      y,
      type: 'click',
      cursorStyle: detectCursorStyle(e.target),
    });
    flushBatch();
  }

  function onKeyDown(e) {
    if (capturing) {
      if (e.altKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        drawMode = !drawMode;
        const c = ensureOverlayCanvas();
        c.style.pointerEvents = drawMode ? 'auto' : 'none';
        c.style.cursor = drawMode ? 'crosshair' : 'default';
        kickOverlayLoop();
      } else if (e.altKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        laserMode = !laserMode;
        kickOverlayLoop();
      } else if (e.key === 'Escape' && (drawMode || committedStrokes.length > 0 || laserMode)) {
        drawMode = false;
        laserMode = false;
        committedStrokes.length = 0;
        laserTrail.length = 0;
        if (overlayCanvas) {
          overlayCanvas.style.pointerEvents = 'none';
          overlayCanvas.style.cursor = 'default';
        }
      }
    }

    if (!capturing || !keyboardOptIn) return;
    const keys = classifyExtensionShortcut(e, { keyboardEnabled: keyboardOptIn, doc: document });
    if (!keys || keys.length === 0) return;

    pendingKeys.push({
      t: elapsedMs(),
      keys,
      durationMs: 1400,
    });
    flushBatch();
  }

  function onResizeOverlay() {
    if (!overlayCanvas) return;
    overlayCanvas.width = window.innerWidth;
    overlayCanvas.height = window.innerHeight;
  }

  function onPointerUpOverlay() {
    isDrawingStroke = false;
    currentStroke = null;
  }

  function ensureOverlayCanvas() {
    if (overlayCanvas) return overlayCanvas;
    overlayCanvas = document.createElement('canvas');
    overlayCanvas.id = 'framely-live-overlay';
    overlayCanvas.style.cssText =
      'position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;pointer-events:none;';
    overlayCanvas.width = window.innerWidth;
    overlayCanvas.height = window.innerHeight;
    document.documentElement.appendChild(overlayCanvas);
    overlayCtx = overlayCanvas.getContext('2d');

    overlayCanvas.addEventListener('pointerdown', (ev) => {
      if (!drawMode) return;
      isDrawingStroke = true;
      currentStroke = [{ x: ev.clientX, y: ev.clientY }];
      committedStrokes.push(currentStroke);
    });
    overlayCanvas.addEventListener('pointermove', (ev) => {
      if (drawMode && isDrawingStroke && currentStroke) {
        currentStroke.push({ x: ev.clientX, y: ev.clientY });
      }
    });
    return overlayCanvas;
  }

  function renderOverlayLoop() {
    if (!overlayCanvas || !overlayCtx) return;
    const now = performance.now();
    overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

    for (const stroke of committedStrokes) {
      if (stroke.length < 2) continue;
      overlayCtx.save();
      overlayCtx.strokeStyle = '#f43f5e';
      overlayCtx.lineWidth = 4;
      overlayCtx.lineCap = 'round';
      overlayCtx.lineJoin = 'round';
      overlayCtx.shadowColor = 'rgba(244, 63, 94, 0.55)';
      overlayCtx.shadowBlur = 8;
      overlayCtx.beginPath();
      overlayCtx.moveTo(stroke[0].x, stroke[0].y);
      for (let i = 1; i < stroke.length; i++) {
        overlayCtx.lineTo(stroke[i].x, stroke[i].y);
      }
      overlayCtx.stroke();
      overlayCtx.restore();
    }

    while (laserTrail.length > 0 && now - laserTrail[0].t > 550) {
      laserTrail.shift();
    }
    if (laserTrail.length >= 2) {
      for (let i = 1; i < laserTrail.length; i++) {
        const p0 = laserTrail[i - 1];
        const p1 = laserTrail[i];
        const alpha = Math.max(0, 1 - (now - p1.t) / 550);
        overlayCtx.save();
        overlayCtx.strokeStyle = `rgba(99, 102, 241, ${alpha})`;
        overlayCtx.lineWidth = 6 * alpha;
        overlayCtx.lineCap = 'round';
        overlayCtx.shadowColor = `rgba(129, 140, 248, ${alpha})`;
        overlayCtx.shadowBlur = 12;
        overlayCtx.beginPath();
        overlayCtx.moveTo(p0.x, p0.y);
        overlayCtx.lineTo(p1.x, p1.y);
        overlayCtx.stroke();
        overlayCtx.restore();
      }
    }

    if (drawMode || laserMode || committedStrokes.length > 0 || laserTrail.length > 0) {
      overlayRaf = requestAnimationFrame(renderOverlayLoop);
    } else {
      overlayRaf = 0;
    }
  }

  function kickOverlayLoop() {
    ensureOverlayCanvas();
    if (!overlayRaf) overlayRaf = requestAnimationFrame(renderOverlayLoop);
  }

  function setCaptureActive(active, startEpoch, optInKbd) {
    capturing = Boolean(active);
    keyboardOptIn = Boolean(optInKbd);
    if (capturing) {
      recordingStartEpoch = startEpoch || Date.now();
      pendingCursor = [];
      pendingKeys = [];
      if (!flushTimer) {
        flushTimer = setInterval(flushBatch, 120);
      }
    } else {
      flushBatch();
      if (flushTimer) {
        clearInterval(flushTimer);
        flushTimer = null;
      }
      pendingCursor = [];
      pendingKeys = [];
      drawMode = false;
      laserMode = false;
      committedStrokes.length = 0;
      laserTrail.length = 0;
    }
  }

  function teardown() {
    setCaptureActive(false, 0, false);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('click', onPointerClick);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('resize', onResizeOverlay);
    window.removeEventListener('pointerup', onPointerUpOverlay);
    if (overlayRaf) {
      cancelAnimationFrame(overlayRaf);
      overlayRaf = 0;
    }
    if (overlayCanvas && overlayCanvas.parentNode) {
      overlayCanvas.parentNode.removeChild(overlayCanvas);
    }
    overlayCanvas = null;
    overlayCtx = null;
    chrome.runtime.onMessage.removeListener(onRuntimeMessage);
    if (window.__framelyTelemetryCleanup === teardown) {
      delete window.__framelyTelemetryCleanup;
    }
  }

  function onRuntimeMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'SSW_CAPTURE_STATE') {
      if (msg.teardown || !msg.active) {
        teardown();
      } else {
        setCaptureActive(true, msg.recordingStartEpoch, msg.keyboardOptIn);
      }
    }
  }

  window.__framelyTelemetryCleanup = teardown;

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('click', onPointerClick, { passive: true });
  window.addEventListener('keydown', onKeyDown, { capture: true, passive: false });
  window.addEventListener('resize', onResizeOverlay, { passive: true });
  window.addEventListener('pointerup', onPointerUpOverlay, { passive: true });
  chrome.runtime.onMessage.addListener(onRuntimeMessage);

  // Immediately pull current recording status after dynamic injection
  chrome.runtime.sendMessage({ type: 'SSW_GET_STATUS' }, (res) => {
    if (chrome.runtime.lastError || !res) return;
    if (res.isRecording) {
      setCaptureActive(true, res.recordingStartEpoch, res.keyboardOptIn);
    } else {
      teardown();
    }
  });
})();
