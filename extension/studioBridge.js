// Framely Studio Bridge — Runs ONLY on trusted Framely Studio origin (or explicitly enabled local dev loopback)
// Contains zero pointer/keyboard capture listeners. Strictly relays authorized control & telemetry messages.

(() => {
  if (window.__framelyStudioBridgeInstalled) return;
  window.__framelyStudioBridgeInstalled = true;

  const PRODUCTION_ORIGIN = 'https://framely.works';
  const DEV_ORIGINS = new Set([
    'http://localhost:4173',
    'http://localhost:4174',
    'http://localhost:5173',
    'http://127.0.0.1:4173',
    'http://127.0.0.1:4174',
    'http://127.0.0.1:5173',
  ]);

  let devOriginsEnabled = false;

  function parseOrigin(raw) {
    if (!raw || typeof raw !== 'string') return null;
    try {
      const u = new URL(raw);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      return u.origin;
    } catch {
      return null;
    }
  }

  function isTrustedCurrentOrigin() {
    const cur = parseOrigin(window.location.origin);
    if (!cur) return false;
    if (cur === PRODUCTION_ORIGIN) return true;
    return devOriginsEnabled && DEV_ORIGINS.has(cur);
  }

  chrome.runtime.sendMessage({ type: 'SSW_GET_STUDIO_CONFIG' }, (res) => {
    if (!chrome.runtime.lastError && res) {
      devOriginsEnabled = Boolean(res.devOriginsEnabled);
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (!isTrustedCurrentOrigin()) return;

    if (msg.type === 'SSW_CAPTURE_STATE') {
      window.postMessage(
        {
          source: 'ssw-extension',
          type: 'SSW_CAPTURE_STATE',
          active: Boolean(msg.active),
          permissionMode: msg.permissionMode ?? 'activeTab',
        },
        window.location.origin
      );
    } else if (msg.type === 'SSW_TELEMETRY_LIVE_BATCH' || msg.type === 'SSW_TELEMETRY_FINAL') {
      window.postMessage({ source: 'ssw-extension', ...msg }, window.location.origin);
    }
  });

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.source !== 'ssw-studio') return;
    if (!isTrustedCurrentOrigin()) return;

    const curOrigin = window.location.origin;

    if (event.data.type === 'SSW_PING_EXTENSION') {
      chrome.runtime.sendMessage({ type: 'SSW_REGISTER_STUDIO', origin: curOrigin }, (res) => {
        if (chrome.runtime.lastError || !res?.ok) return;
        window.postMessage(
          {
            source: 'ssw-extension',
            type: 'SSW_PONG_EXTENSION',
            version: '2.1.1',
            crossTabGranted: Boolean(res.crossTabGranted),
            keyboardOptIn: Boolean(res.keyboardOptIn),
            activeTabAuthorized: Boolean(res.activeTabAuthorized),
          },
          curOrigin
        );
      });
    } else if (event.data.type === 'SSW_START_TELEMETRY') {
      chrome.runtime.sendMessage(
        {
          type: 'SSW_START_TELEMETRY',
          origin: curOrigin,
          keyboardOptIn: typeof event.data.keyboardOptIn === 'boolean' ? event.data.keyboardOptIn : undefined,
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
    } else if (event.data.type === 'SSW_STOP_TELEMETRY') {
      chrome.runtime.sendMessage({ type: 'SSW_STOP_TELEMETRY', origin: curOrigin }, () => {
        void chrome.runtime.lastError;
      });
    }
  });
})();
