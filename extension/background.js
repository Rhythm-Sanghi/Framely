// Framely — Manifest V3 Background Service Worker
// Persists session telemetry in chrome.storage.local so MV3 worker restarts never lose data,
// and relays 60Hz cursor/keystroke events across any recorded tab and the Studio tab.

const STORAGE_KEY = 'ssw_telemetry_state';

let state = {
  isRecording: false,
  recordingStartEpoch: 0,
  studioTabId: null,
  sessionEvents: {
    source: 'extension',
    cursorEvents: [],
    keyEvents: [],
  },
};

const hydratedPromise = chrome.storage.local.get(STORAGE_KEY).then((res) => {
  if (res && res[STORAGE_KEY]) {
    state = { ...state, ...res[STORAGE_KEY] };
  }
});

function persistState() {
  chrome.storage.local.set({ [STORAGE_KEY]: state }).catch(() => {});
}

function relayToTabs(payload, excludeTabId) {
  chrome.tabs.query({}, (tabs) => {
    for (const tab of tabs) {
      if (!tab.id || tab.id === excludeTabId) continue;
      chrome.tabs.sendMessage(tab.id, payload).catch(() => {});
    }
  });
}

function relayToStudio(payload) {
  if (state.studioTabId) {
    chrome.tabs.sendMessage(state.studioTabId, payload).catch(() => {
      relayToTabs(payload);
    });
  } else {
    relayToTabs(payload);
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return;

  hydratedPromise.then(() => {
    if (message.type === 'SSW_REGISTER_STUDIO' && sender.tab?.id) {
      state.studioTabId = sender.tab.id;
      persistState();
      sendResponse({ ok: true, isRecording: state.isRecording });
      return;
    }

    if (message.type === 'SSW_START_TELEMETRY') {
      state.isRecording = true;
      state.recordingStartEpoch = Date.now();
      if (sender.tab?.id) state.studioTabId = sender.tab.id;
      state.sessionEvents = {
        source: 'extension',
        cursorEvents: [],
        keyEvents: [],
      };
      persistState();
      relayToTabs({
        type: 'SSW_CAPTURE_STATE',
        active: true,
        recordingStartEpoch: state.recordingStartEpoch,
      });
      sendResponse({ ok: true, recordingStartEpoch: state.recordingStartEpoch });
      return;
    }

    if (message.type === 'SSW_STOP_TELEMETRY') {
      state.isRecording = false;
      persistState();
      relayToTabs({ type: 'SSW_CAPTURE_STATE', active: false });
      relayToStudio({
        type: 'SSW_TELEMETRY_FINAL',
        telemetry: state.sessionEvents,
      });
      sendResponse({ ok: true, telemetry: state.sessionEvents });
      return;
    }

    if (message.type === 'SSW_GET_STATUS') {
      sendResponse({
        isRecording: state.isRecording,
        recordingStartEpoch: state.recordingStartEpoch,
        cursorCount: state.sessionEvents.cursorEvents.length,
        keyCount: state.sessionEvents.keyEvents.length,
        telemetry: state.sessionEvents,
      });
      return;
    }

    if (message.type === 'SSW_TELEMETRY_BATCH' && state.isRecording) {
      const cBatch = Array.isArray(message.cursorEvents) ? message.cursorEvents : [];
      const kBatch = Array.isArray(message.keyEvents) ? message.keyEvents : [];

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
