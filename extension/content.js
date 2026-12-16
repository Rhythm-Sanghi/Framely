// Framely — Content Script
// 1) Captures 60Hz cursor coordinates, clicks, cursor styles & shortcuts using synced epoch timestamps
// 2) Relays telemetry seamlessly across framely.works, localhost, *.pages.dev, *.workers.dev & recorded tabs

(() => {
  let capturing = false;
  let recordingStartEpoch = 0;
  let lastMoveSent = 0;
  let pendingCursor = [];
  let pendingKeys = [];
  let flushTimer = null;

  function isAllowedStudioOrigin() {
    const { protocol, hostname } = window.location;
    if (
      (protocol === 'https:' &&
        (hostname === 'framely.works' ||
          hostname === 'www.framely.works' ||
          hostname === 'framely.pages.dev' ||
          hostname.endsWith('.framely.pages.dev') ||
          hostname === 'framely-studio.workers.dev' ||
          hostname.endsWith('.framely-studio.workers.dev'))) ||
      ((protocol === 'http:' || protocol === 'https:') &&
        (hostname === 'localhost' || hostname === '127.0.0.1'))
    ) {
      return true;
    }
    return false;
  }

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

  function formatKeyCombo(e) {
    const keys = [];
    const isMac = navigator.platform.toUpperCase().includes('MAC');
    if (e.metaKey) keys.push(isMac ? '⌘' : 'Win');
    if (e.ctrlKey) keys.push('Ctrl');
    if (e.altKey) keys.push(isMac ? '⌥' : 'Alt');
    if (e.shiftKey) keys.push('⇧');

    const ignored = new Set(['Meta', 'Control', 'Alt', 'Shift']);
    if (!ignored.has(e.key)) {
      const label = e.key.length === 1 ? e.key.toUpperCase() : e.key;
      keys.push(label);
    }
    return keys;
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
    if (!capturing) return;
    const hasModifier = e.metaKey || e.ctrlKey || e.altKey;
    const specialKeys = [
      'Enter',
      'Escape',
      'Tab',
      'Backspace',
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
    ];
    if (!hasModifier && !specialKeys.includes(e.key)) return;

    const keys = formatKeyCombo(e);
    if (keys.length === 0) return;

    pendingKeys.push({
      t: elapsedMs(),
      keys,
      durationMs: 1400,
    });
    flushBatch();
  }

  function setCaptureActive(active, startEpoch) {
    capturing = active;
    if (active) {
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
    }
  }

  // Sync with active recording if user opens or navigates to a tab mid-recording
  chrome.runtime.sendMessage({ type: 'SSW_GET_STATUS' }, (res) => {
    if (chrome.runtime.lastError || !res) return;
    if (res.isRecording) {
      setCaptureActive(true, res.recordingStartEpoch);
    }
  });

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('click', onPointerClick, { passive: true });
  window.addEventListener('keydown', onKeyDown, { passive: true });

  // Live Laser Pointer (Alt+L) & Freehand Draw Mode (Alt+D), Esc to Clear
  let drawMode = false;
  let laserMode = false;
  let isDrawingStroke = false;
  let overlayCanvas = null;
  let overlayCtx = null;
  const laserTrail = [];
  const committedStrokes = [];
  let currentStroke = null;
  let overlayRaf = 0;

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

    window.addEventListener('resize', () => {
      if (!overlayCanvas) return;
      overlayCanvas.width = window.innerWidth;
      overlayCanvas.height = window.innerHeight;
    });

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
    window.addEventListener('pointerup', () => {
      isDrawingStroke = false;
      currentStroke = null;
    });
    return overlayCanvas;
  }

  function renderOverlayLoop() {
    if (!overlayCanvas || !overlayCtx) return;
    const now = performance.now();
    overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

    // Draw permanent strokes (Alt+D)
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

    // Draw fading laser trail (Alt+L)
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

  window.addEventListener(
    'pointermove',
    (ev) => {
      if (!laserMode) return;
      laserTrail.push({ x: ev.clientX, y: ev.clientY, t: performance.now() });
      kickOverlayLoop();
    },
    { passive: true }
  );

  window.addEventListener('keydown', (ev) => {
    if (ev.altKey && ev.key.toLowerCase() === 'd') {
      ev.preventDefault();
      drawMode = !drawMode;
      const c = ensureOverlayCanvas();
      c.style.pointerEvents = drawMode ? 'auto' : 'none';
      c.style.cursor = drawMode ? 'crosshair' : 'default';
      kickOverlayLoop();
    } else if (ev.altKey && ev.key.toLowerCase() === 'l') {
      ev.preventDefault();
      laserMode = !laserMode;
      kickOverlayLoop();
    } else if (ev.key === 'Escape' && (drawMode || committedStrokes.length > 0 || laserMode)) {
      drawMode = false;
      laserMode = false;
      committedStrokes.length = 0;
      laserTrail.length = 0;
      if (overlayCanvas) {
        overlayCanvas.style.pointerEvents = 'none';
        overlayCanvas.style.cursor = 'default';
      }
    }
  });

  // Bridge: Extension -> Framely web page (strictly scoped to verified Studio origin)
  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'SSW_CAPTURE_STATE') {
      setCaptureActive(Boolean(msg.active), msg.recordingStartEpoch);
      if (isAllowedStudioOrigin()) {
        window.postMessage(
          { source: 'ssw-extension', type: 'SSW_CAPTURE_STATE', active: Boolean(msg.active) },
          window.location.origin
        );
      }
    } else if (msg.type === 'SSW_TELEMETRY_LIVE_BATCH' && isAllowedStudioOrigin()) {
      window.postMessage({ source: 'ssw-extension', ...msg }, window.location.origin);
    } else if (msg.type === 'SSW_TELEMETRY_FINAL' && isAllowedStudioOrigin()) {
      window.postMessage({ source: 'ssw-extension', ...msg }, window.location.origin);
    }
  });

  // Bridge: Framely web page -> Extension (only accept control messages from allowed Studio origins)
  window.addEventListener('message', (event) => {
    if (
      event.source !== window ||
      !isAllowedStudioOrigin() ||
      !event.data ||
      event.data.source !== 'ssw-studio'
    ) {
      return;
    }
    if (event.data.type === 'SSW_PING_EXTENSION') {
      chrome.runtime.sendMessage({ type: 'SSW_REGISTER_STUDIO' }).catch(() => {});
      window.postMessage(
        { source: 'ssw-extension', type: 'SSW_PONG_EXTENSION', version: '2.1.0' },
        window.location.origin
      );
    } else if (event.data.type === 'SSW_START_TELEMETRY') {
      chrome.runtime.sendMessage({ type: 'SSW_START_TELEMETRY' }).catch(() => {});
    } else if (event.data.type === 'SSW_STOP_TELEMETRY') {
      chrome.runtime.sendMessage({ type: 'SSW_STOP_TELEMETRY' }).catch(() => {});
    }
  });
})();
