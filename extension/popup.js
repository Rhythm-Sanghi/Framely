const statusText = document.getElementById('statusText');
const countsText = document.getElementById('countsText');
const toggleBtn = document.getElementById('toggleBtn');
const downloadBtn = document.getElementById('downloadBtn');

let currentState = {
  isRecording: false,
  telemetry: { source: 'extension', cursorEvents: [], keyEvents: [] },
};

function refreshStatus() {
  chrome.runtime.sendMessage({ type: 'SSW_GET_STATUS' }, (res) => {
    if (!res) return;
    currentState = res;
    statusText.textContent = res.isRecording ? 'Recording (60Hz)' : 'Idle';
    countsText.textContent = `${res.cursorCount} moves • ${res.keyCount} keys`;
    toggleBtn.textContent = res.isRecording ? 'Stop Telemetry Capture' : 'Start Telemetry Capture';
    toggleBtn.className = res.isRecording ? 'danger' : 'primary';
  });
}

toggleBtn.addEventListener('click', () => {
  const type = currentState.isRecording ? 'SSW_STOP_TELEMETRY' : 'SSW_START_TELEMETRY';
  chrome.runtime.sendMessage({ type }, () => refreshStatus());
});

downloadBtn.addEventListener('click', () => {
  const json = JSON.stringify(currentState.telemetry, null, 2);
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
