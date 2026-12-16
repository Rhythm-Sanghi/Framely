const statusText = document.getElementById('statusText');
const countsText = document.getElementById('countsText');
const toggleBtn = document.getElementById('toggleBtn');
const crossTabBtn = document.getElementById('crossTabBtn');
const permHint = document.getElementById('permHint');
const downloadBtn = document.getElementById('downloadBtn');
const kbdOptIn = document.getElementById('kbdOptIn');
const devOptIn = document.getElementById('devOptIn');

const DEV_LOOPBACK_ORIGINS = [
  'http://localhost:4173/*',
  'http://localhost:4174/*',
  'http://localhost:5173/*',
  'http://127.0.0.1:4173/*',
  'http://127.0.0.1:4174/*',
  'http://127.0.0.1:5173/*',
];

let currentState = {
  isRecording: false,
  crossTabGranted: false,
  telemetry: { source: 'extension', cursorEvents: [], keyEvents: [] },
};
let lastSessionDownload = null;

function refreshStatus() {
  chrome.runtime.sendMessage({ type: 'SSW_GET_STATUS' }, (res) => {
    if (chrome.runtime.lastError || !res) return;
    currentState = res;
    statusText.textContent = res.isRecording
      ? res.crossTabGranted
        ? 'Recording (Cross-Tab)'
        : 'Recording (Active Tab)'
      : 'Idle (zero listeners)';
    countsText.textContent = `${res.cursorCount} moves • ${res.keyCount} keys`;
    toggleBtn.textContent = res.isRecording
      ? 'Stop & Remove Scripts'
      : 'Start Telemetry on This Tab';
    toggleBtn.className = res.isRecording ? 'danger' : 'primary';

    if (kbdOptIn && kbdOptIn.checked !== Boolean(res.keyboardOptIn)) {
      kbdOptIn.checked = Boolean(res.keyboardOptIn);
    }
    if (devOptIn && devOptIn.checked !== Boolean(res.devOriginsEnabled)) {
      devOptIn.checked = Boolean(res.devOriginsEnabled);
    }

    if (crossTabBtn) {
      crossTabBtn.textContent = res.crossTabGranted
        ? 'Revoke Cross-Tab Permission'
        : 'Enable Cross-Tab Tracking Permission';
    }
    if (permHint) {
      permHint.textContent = res.crossTabGranted
        ? 'Cross-Tab enabled: injects only into tabs you switch to during active recordings and removes scripts immediately on stop.'
        : 'activeTab only: authorizes only the active tab you start from. Switching tabs mid-recording requires enabling optional Cross-Tab permission.';
    }
  });
}

kbdOptIn?.addEventListener('change', () => {
  chrome.runtime.sendMessage(
    { type: 'SSW_SET_PREFS', keyboardOptIn: Boolean(kbdOptIn.checked) },
    () => refreshStatus()
  );
});

devOptIn?.addEventListener('change', async () => {
  const enable = Boolean(devOptIn.checked);
  if (enable) {
    const granted = await chrome.permissions.request({ origins: DEV_LOOPBACK_ORIGINS }).catch(() => false);
    if (!granted) {
      devOptIn.checked = false;
      return;
    }
    chrome.runtime.sendMessage({ type: 'SSW_SET_PREFS', devOriginsEnabled: true }, () => {
      chrome.runtime.sendMessage({ type: 'SSW_INJECT_STUDIO_DEV_BRIDGES' }, () => refreshStatus());
    });
  } else {
    await chrome.permissions.remove({ origins: DEV_LOOPBACK_ORIGINS }).catch(() => false);
    chrome.runtime.sendMessage({ type: 'SSW_SET_PREFS', devOriginsEnabled: false }, () => refreshStatus());
  }
});

crossTabBtn?.addEventListener('click', async () => {
  if (currentState.crossTabGranted) {
    await chrome.permissions.remove({ origins: ['<all_urls>'] }).catch(() => false);
    refreshStatus();
  } else {
    await chrome.permissions.request({ origins: ['<all_urls>'] }).catch(() => false);
    refreshStatus();
  }
});

toggleBtn.addEventListener('click', () => {
  const type = currentState.isRecording ? 'SSW_STOP_TELEMETRY' : 'SSW_START_TELEMETRY';
  chrome.runtime.sendMessage({ type }, (res) => {
    if (type === 'SSW_STOP_TELEMETRY' && res?.telemetry) {
      lastSessionDownload = res.telemetry;
    }
    refreshStatus();
  });
});

downloadBtn.addEventListener('click', () => {
  const payload = currentState.isRecording
    ? currentState.telemetry
    : lastSessionDownload || { source: 'extension', cursorEvents: [], keyEvents: [] };
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `framely-${Date.now()}.telemetry.json`;
  a.click();
  URL.revokeObjectURL(url);
});

refreshStatus();
setInterval(refreshStatus, 500);
