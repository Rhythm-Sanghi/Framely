// Framely — Manifest V3 Background Service Worker
// Enforces strict origin validation, least-privilege activeTab / optional cross-tab injection,
// cursor-only default privacy, and full teardown when recording stops or permissions change.

const STORAGE_KEY = 'ssw_telemetry_state';
const PREFS_KEY = 'ssw_companion_prefs';

const PRODUCTION_ORIGINS = new Set(['https://framely.works']);
const DEV_LOOPBACK_ORIGINS = new Set([
  'http://localhost:4173',
  'http://localhost:4174',
  'http://localhost:5173',
  'http://127.0.0.1:4173',
  'http://127.0.0.1:4174',
  'http://127.0.0.1:5173',
]);
const DEV_LOOPBACK_PATTERNS = [
  'http://localhost:4173/*',
  'http://localhost:4174/*',
  'http://localhost:5173/*',
  'http://127.0.0.1:4173/*',
  'http://127.0.0.1:4174/*',
  'http://127.0.0.1:5173/*',
];

function parseOriginStrict(raw) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    return u.origin;
  } catch {
    return null;
  }
}

function isAllowedStudioOrigin(rawUrlOrOrigin, devOriginsEnabled = false) {
  const origin = parseOriginStrict(rawUrlOrOrigin);
  if (!origin) return false;
  if (PRODUCTION_ORIGINS.has(origin)) return true;
  if (devOriginsEnabled && DEV_LOOPBACK_ORIGINS.has(origin)) return true;
  return false;
}

function isInjectableWebUrl(urlStr) {
  if (!urlStr || typeof urlStr !== 'string') return false;
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    if (u.hostname === 'chromewebstore.google.com' || u.hostname === 'chrome.google.com') return false;
    return true;
  } catch {
    return false;
  }
}

let state = {
  isRecording: false,
  recordingStartEpoch: 0,
  studioTabId: null,
  authorizedTabId: null,
  injectedTabIds: [],
  keyboardOptIn: false,
  devOriginsEnabled: false,
  sessionEvents: {
    source: 'extension',
    cursorEvents: [],
    keyEvents: [],
  },
};

const hydratedPromise = chrome.storage.local.get([STORAGE_KEY, PREFS_KEY]).then((res) => {
  if (res?.[PREFS_KEY]) {
    state.keyboardOptIn = Boolean(res[PREFS_KEY].keyboardOptIn);
    state.devOriginsEnabled = Boolean(res[PREFS_KEY].devOriginsEnabled);
  }
  if (res?.[STORAGE_KEY]) {
    state = {
      ...state,
      ...res[STORAGE_KEY],
      keyboardOptIn: state.keyboardOptIn,
      devOriginsEnabled: state.devOriginsEnabled,
    };
  }
});

function persistState() {
  chrome.storage.local.set({ [STORAGE_KEY]: state }).catch(() => {});
}

function persistPrefs() {
  chrome.storage.local
    .set({
      [PREFS_KEY]: {
        keyboardOptIn: state.keyboardOptIn,
        devOriginsEnabled: state.devOriginsEnabled,
      },
    })
    .catch(() => {});
}

async function hasCrossTabHostPermission() {
  try {
    return await chrome.permissions.contains({ origins: ['<all_urls>'] });
  } catch {
    return false;
  }
}

async function injectCaptureScriptIntoTab(tabId) {
  if (!state.isRecording || typeof tabId !== 'number') return false;
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab?.url || !isInjectableWebUrl(tab.url)) return false;

    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js'],
    });

    if (!state.injectedTabIds.includes(tabId)) {
      state.injectedTabIds.push(tabId);
      persistState();
    }

    await chrome.tabs
      .sendMessage(tabId, {
        type: 'SSW_CAPTURE_STATE',
        active: true,
        recordingStartEpoch: state.recordingStartEpoch,
        keyboardOptIn: state.keyboardOptIn,
      })
      .catch(() => {});
    return true;
  } catch {
    return false;
  }
}

async function teardownAllInjectedTabs() {
  const tabIds = Array.from(new Set(state.injectedTabIds));
  state.injectedTabIds = [];
  state.authorizedTabId = null;
  for (const tabId of tabIds) {
    await chrome.tabs
      .sendMessage(tabId, { type: 'SSW_CAPTURE_STATE', active: false, teardown: true })
      .catch(() => {});
  }
  persistState();
}

function relayToStudio(payload) {
  if (typeof state.studioTabId === 'number') {
    chrome.tabs.sendMessage(state.studioTabId, payload).catch(() => {});
  }
}

async function stopActiveTelemetry(deliverToStudio = true) {
  state.isRecording = false;
  const finalTelemetry = {
    source: 'extension',
    cursorEvents: [...state.sessionEvents.cursorEvents],
    keyEvents: [...state.sessionEvents.keyEvents],
  };
  await teardownAllInjectedTabs();
  if (deliverToStudio) {
    relayToStudio({
      type: 'SSW_TELEMETRY_FINAL',
      telemetry: finalTelemetry,
    });
  }
  // Never retain captured keyboard telemetry after session ends
  state.sessionEvents = {
    source: 'extension',
    cursorEvents: [],
    keyEvents: [],
  };
  persistState();
  return finalTelemetry;
}

// Clear stale idle telemetry / active flags on browser startup
chrome.runtime.onStartup.addListener(() => {
  void hydratedPromise.then(() => stopActiveTelemetry(false));
});

// Immediately stop cross-tab capture if user revokes host permissions
chrome.permissions.onRemoved.addListener(() => {
  void hydratedPromise.then(async () => {
    const crossTab = await hasCrossTabHostPermission();
    if (!crossTab && state.isRecording && !state.authorizedTabId) {
      await stopActiveTelemetry(true);
    }
  });
});

// Dynamically inject ONLY during active cross-tab authorized sessions
chrome.tabs.onActivated.addListener(({ tabId }) => {
  void hydratedPromise.then(async () => {
    if (!state.isRecording) return;
    if (await hasCrossTabHostPermission()) {
      await injectCaptureScriptIntoTab(tabId);
    }
  });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete') return;
  void hydratedPromise.then(async () => {
    if (!state.isRecording) return;
    if (tabId === state.authorizedTabId || (await hasCrossTabHostPermission())) {
      if (tab?.url && isInjectableWebUrl(tab.url)) {
        await injectCaptureScriptIntoTab(tabId);
      }
    }
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void hydratedPromise.then(async () => {
    state.injectedTabIds = state.injectedTabIds.filter((id) => id !== tabId);
    if (tabId === state.authorizedTabId) {
      state.authorizedTabId = null;
    }
    if (tabId === state.studioTabId && state.isRecording) {
      state.studioTabId = null;
      await stopActiveTelemetry(false);
    } else {
      persistState();
    }
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return;

  hydratedPromise.then(async () => {
    const senderUrl = sender.origin || sender.tab?.url || sender.url || '';
    const isInternalExtensionSender = sender.id === chrome.runtime.id && !sender.tab;
    const isAuthorizedStudioSender = isAllowedStudioOrigin(senderUrl, state.devOriginsEnabled);

    if (message.type === 'SSW_GET_STUDIO_CONFIG') {
      sendResponse({ devOriginsEnabled: state.devOriginsEnabled });
      return;
    }

    if (message.type === 'SSW_SET_PREFS' && isInternalExtensionSender) {
      if (typeof message.keyboardOptIn === 'boolean') {
        state.keyboardOptIn = message.keyboardOptIn;
      }
      if (typeof message.devOriginsEnabled === 'boolean') {
        state.devOriginsEnabled = message.devOriginsEnabled;
      }
      persistPrefs();
      sendResponse({ ok: true, keyboardOptIn: state.keyboardOptIn, devOriginsEnabled: state.devOriginsEnabled });
      return;
    }

    if (message.type === 'SSW_AUTHORIZE_ACTIVE_TAB' && isInternalExtensionSender) {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (activeTab?.id && isInjectableWebUrl(activeTab.url)) {
        state.authorizedTabId = activeTab.id;
        persistState();
        sendResponse({ ok: true, tabId: activeTab.id });
      } else {
        sendResponse({ ok: false, error: 'Current page cannot be instrumented by browser extensions.' });
      }
      return;
    }

    if (message.type === 'SSW_INJECT_STUDIO_DEV_BRIDGES' && isInternalExtensionSender && state.devOriginsEnabled) {
      const tabs = await chrome.tabs.query({ url: DEV_LOOPBACK_PATTERNS });
      for (const t of tabs) {
        if (t.id) {
          await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['studioBridge.js'] }).catch(() => {});
        }
      }
      sendResponse({ ok: true });
      return;
    }

    if (message.type === 'SSW_REGISTER_STUDIO') {
      if (!isAuthorizedStudioSender || !sender.tab?.id) {
        sendResponse({ ok: false, error: 'Untrusted Studio origin' });
        return;
      }
      state.studioTabId = sender.tab.id;
      persistState();
      const crossTabGranted = await hasCrossTabHostPermission();
      sendResponse({
        ok: true,
        isRecording: state.isRecording,
        crossTabGranted,
        keyboardOptIn: state.keyboardOptIn,
        activeTabAuthorized: Boolean(state.authorizedTabId),
      });
      return;
    }

    if (message.type === 'SSW_START_TELEMETRY') {
      if (!isInternalExtensionSender && !isAuthorizedStudioSender) {
        sendResponse({ ok: false, error: 'Untrusted origin' });
        return;
      }
      if (typeof message.keyboardOptIn === 'boolean') {
        state.keyboardOptIn = message.keyboardOptIn;
        persistPrefs();
      }

      const crossTab = await hasCrossTabHostPermission();
      let targetTabId = state.authorizedTabId;
      if (isInternalExtensionSender) {
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (activeTab?.id) {
          targetTabId = activeTab.id;
          state.authorizedTabId = activeTab.id;
        }
      } else if (sender.tab?.id) {
        state.studioTabId = sender.tab.id;
      }

      state.isRecording = true;
      state.recordingStartEpoch = Date.now();
      state.injectedTabIds = [];
      state.sessionEvents = {
        source: 'extension',
        cursorEvents: [],
        keyEvents: [],
      };
      persistState();

      let injected = false;
      if (crossTab) {
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (activeTab?.id) {
          injected = await injectCaptureScriptIntoTab(activeTab.id);
        }
      } else if (targetTabId) {
        injected = await injectCaptureScriptIntoTab(targetTabId);
      }

      relayToStudio({
        type: 'SSW_CAPTURE_STATE',
        active: true,
        permissionMode: crossTab ? 'cross-tab' : injected ? 'activeTab' : 'needs-tab-grant',
      });

      sendResponse({
        ok: true,
        recordingStartEpoch: state.recordingStartEpoch,
        crossTabGranted: crossTab,
        injected,
        permissionMode: crossTab ? 'cross-tab' : injected ? 'activeTab' : 'needs-tab-grant',
      });
      return;
    }

    if (message.type === 'SSW_STOP_TELEMETRY') {
      if (!isInternalExtensionSender && !isAuthorizedStudioSender) {
        sendResponse({ ok: false, error: 'Untrusted origin' });
        return;
      }
      const finalTelemetry = await stopActiveTelemetry(true);
      sendResponse({ ok: true, telemetry: finalTelemetry });
      return;
    }

    if (message.type === 'SSW_GET_STATUS') {
      const isAuthorizedTab =
        isInternalExtensionSender ||
        isAuthorizedStudioSender ||
        (sender.tab?.id && state.injectedTabIds.includes(sender.tab.id));
      if (!isAuthorizedTab) {
        sendResponse({ isRecording: false, cursorCount: 0, keyCount: 0 });
        return;
      }
      const crossTabGranted = await hasCrossTabHostPermission();
      sendResponse({
        isRecording: state.isRecording,
        recordingStartEpoch: state.recordingStartEpoch,
        keyboardOptIn: state.keyboardOptIn,
        devOriginsEnabled: state.devOriginsEnabled,
        crossTabGranted,
        activeTabAuthorized: Boolean(state.authorizedTabId),
        cursorCount: state.sessionEvents.cursorEvents.length,
        keyCount: state.sessionEvents.keyEvents.length,
        telemetry: isInternalExtensionSender ? state.sessionEvents : undefined,
      });
      return;
    }

    if (message.type === 'SSW_TELEMETRY_BATCH' && state.isRecording) {
      if (!sender.tab?.id || !state.injectedTabIds.includes(sender.tab.id)) {
        sendResponse({ ok: false });
        return;
      }
      const cBatch = Array.isArray(message.cursorEvents) ? message.cursorEvents : [];
      const kBatch = state.keyboardOptIn && Array.isArray(message.keyEvents) ? message.keyEvents : [];

      for (const ev of cBatch) state.sessionEvents.cursorEvents.push(ev);
      for (const kev of kBatch) state.sessionEvents.keyEvents.push(kev);
      persistState();

      relayToStudio({
        type: 'SSW_TELEMETRY_LIVE_BATCH',
        cursorEvents: cBatch,
        keyEvents: kBatch,
      });
      sendResponse({ ok: true });
    }
  });

  return true;
});
