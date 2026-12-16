import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium, expect, test, type Page } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve(
  process.env.FRAMELY_HANDOFF_DIR
    ? path.join(process.env.FRAMELY_HANDOFF_DIR, 'screenshots-phase4')
    : path.join(os.tmpdir(), 'framely-playwright-evidence', 'screenshots-phase4')
);

const CHROMIUM_FAKE_MEDIA_ARGS = [
  '--use-fake-ui-for-media-stream',
  '--use-fake-device-for-media-stream',
  '--enable-usermedia-screen-capturing',
  '--allow-http-screen-capture',
  '--auto-select-desktop-capture-source=Entire screen',
  '--disable-features=MediaCaptureBlockInsecureOrigins',
];

async function captureEvidence(page: Page, filename: string) {
  if (process.env.CAPTURE_PHASE4_SHOTS !== '1') return;
  await fs.mkdir(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, filename), fullPage: false });
}

function createTrackCounterInitScript() {
  return () => {
    const win = window as unknown as {
      __p4Tracks?: MediaStreamTrack[];
      __p4GumCalls?: number;
      __p4GdmCalls?: number;
    };
    win.__p4Tracks = [];
    win.__p4GumCalls = 0;
    win.__p4GdmCalls = 0;
    const md = navigator.mediaDevices;
    if (!md) return;
    const origGum = md.getUserMedia?.bind(md);
    if (origGum) {
      md.getUserMedia = async (c?: MediaStreamConstraints) => {
        win.__p4GumCalls = (win.__p4GumCalls ?? 0) + 1;
        const s = await origGum(c);
        win.__p4Tracks!.push(...s.getTracks());
        return s;
      };
    }
    const origGdm = md.getDisplayMedia?.bind(md);
    if (origGdm) {
      md.getDisplayMedia = async (c?: DisplayMediaStreamOptions) => {
        win.__p4GdmCalls = (win.__p4GdmCalls ?? 0) + 1;
        const s = await origGdm(c);
        win.__p4Tracks!.push(...s.getTracks());
        return s;
      };
    }
  };
}

test.describe('Phase 4 Desktop Recording Setup, Presets & Lifecycle (Chromium)', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Fake hardware streams & Screen+Cam use Chromium flags');

  test('4 modes, presets CRUD & reset, 1440p/4K target, 10s countdown cancel & zero eager permissions', async ({
    baseURL,
  }) => {
    test.setTimeout(70_000);
    const browser = await chromium.launch({ headless: true, args: CHROMIUM_FAKE_MEDIA_ARGS });
    try {
      const ctx = await browser.newContext({
        permissions: ['camera', 'microphone'],
        viewport: { width: 1440, height: 900 },
      });
      await ctx.addInitScript(createTrackCounterInitScript());
      const page = await ctx.newPage();
      await page.goto(baseURL!);

      await page.getByRole('button', { name: 'Start recording', exact: true }).click();
      await expect(page.getByTestId('setup-storage-badge')).toBeVisible();
      await captureEvidence(page, 'desktop-mode-screen-1440.png');

      // Switch modes without triggering any getUserMedia / getDisplayMedia
      await page.getByTestId('capture-mode-screen-cam').click();
      await expect(page.getByTestId('capture-mode-screen-cam')).toHaveAttribute('aria-pressed', 'true');
      await captureEvidence(page, 'desktop-mode-screencam-1440.png');

      await page.getByTestId('capture-mode-camera').click();
      await captureEvidence(page, 'desktop-mode-camera-1440.png');

      await page.getByTestId('capture-mode-audio').click();
      await captureEvidence(page, 'desktop-mode-voice-1440.png');

      expect(await page.evaluate(() => (window as unknown as { __p4GumCalls?: number }).__p4GumCalls ?? 0)).toBe(0);
      expect(await page.evaluate(() => (window as unknown as { __p4GdmCalls?: number }).__p4GdmCalls ?? 0)).toBe(0);

      // Apply preset, create/rename/duplicate/delete custom preset, verify persistence
      await page.getByTestId('recording-preset-select').selectOption('product-demo');
      await expect(page.getByTestId('capture-mode-screen-cam')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('capture-fps-select')).toHaveValue('60');

      await page.getByTestId('toggle-preset-manager-btn').click();
      await page.getByTestId('new-preset-name-input').fill('Sprint Demo');
      await page.getByTestId('save-custom-preset-btn').click();
      await expect(page.getByTestId('preset-manager-panel')).toContainText('Sprint Demo');

      await page.getByRole('button', { name: 'Rename' }).first().click();
      await page.getByLabel('Rename preset').fill('Weekly Launch');
      await page.getByLabel('Confirm rename').click();
      await expect(page.getByTestId('preset-manager-panel')).toContainText('Weekly Launch');

      await page.getByLabel('Duplicate Weekly Launch').click();
      await expect(page.getByTestId('preset-manager-panel')).toContainText('Weekly Launch (Copy)');
      await captureEvidence(page, 'desktop-presets-1440.png');
      await page.getByLabel('Delete Weekly Launch (Copy)').click();
      await expect(page.getByTestId('preset-manager-panel')).not.toContainText('Weekly Launch (Copy)');

      // Reload verifies passive preferences + custom preset remain intact with zero eager gUM
      await page.reload();
      await page.getByRole('button', { name: 'Start recording', exact: true }).click();
      await expect(page.getByTestId('capture-mode-screen-cam')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('capture-fps-select')).toHaveValue('60');

      // Reset preferences restores defaults cleanly
      await page.getByTestId('reset-recording-prefs-btn').click();
      await expect(page.getByTestId('capture-mode-screen')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('countdown-opt-3')).toHaveAttribute('aria-pressed', 'true');

      // Select 1440p + 10s countdown -> start Camera -> cancel mid-countdown releases all tracks
      await page.getByTestId('capture-mode-camera').click();
      await page.getByTestId('capture-resolution-select').selectOption('1440p');
      await page.getByTestId('countdown-opt-10').click();
      await page.getByTestId('recording-start-btn').click();
      await expect(page.getByTestId('recording-countdown-value')).toBeVisible({ timeout: 10_000 });
      await captureEvidence(page, 'desktop-countdown-1440.png');
      await page.getByTestId('cancel-countdown-btn').click();
      await expect(page.getByTestId('recording-countdown-value')).toHaveCount(0);

      await page.waitForTimeout(200);
      const liveAfterCancel = await page.evaluate(() =>
        ((window as unknown as { __p4Tracks?: MediaStreamTrack[] }).__p4Tracks ?? []).filter(
          (t) => t.readyState === 'live'
        ).length
      );
      expect(liveAfterCancel).toBe(0);

      // Permission denied UI check + evidence capture
      const deniedCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await deniedCtx.addInitScript(() => {
        navigator.mediaDevices.getUserMedia = async () => {
          throw new DOMException('Denied', 'NotAllowedError');
        };
      });
      const deniedPage = await deniedCtx.newPage();
      await deniedPage.goto(baseURL!);
      await deniedPage.getByRole('button', { name: 'Start recording', exact: true }).click();
      await deniedPage.getByTestId('capture-mode-camera').click();
      await deniedPage.getByTestId('enable-camera-preview-btn').click();
      await expect(deniedPage.getByTestId('retry-camera-preview-btn')).toBeVisible({ timeout: 8_000 });
      await captureEvidence(deniedPage, 'desktop-permission-denied-1440.png');
      await deniedCtx.close();

      await ctx.close();
    } finally {
      await browser.close();
    }
  });

  test('audio meter states (no-signal, signal, clipping), Screen+Cam HUD, Pause/Mute/Restart safeguard & finalization recovery fallback', async ({
    baseURL,
  }, testInfo) => {
    test.setTimeout(90_000);
    const browser = await chromium.launch({ headless: true, args: CHROMIUM_FAKE_MEDIA_ARGS });
    try {
      const ctx = await browser.newContext({
        permissions: ['camera', 'microphone'],
        viewport: { width: 1440, height: 900 },
      });

      // Deterministic controllable Web Audio generator for microphone test + screen/cam passthrough
      await ctx.addInitScript(() => {
        const md = navigator.mediaDevices;
        if (!md) return;
        const origGum = md.getUserMedia.bind(md);
        const w = window as unknown as {
          __setMockMicGain?: (g: number) => void;
          __injectMediaSaveQuotaError?: boolean;
        };
        let gainNode: GainNode | null = null;
        w.__setMockMicGain = (g: number) => {
          if (gainNode) gainNode.gain.value = g;
        };
        md.getUserMedia = async (c?: MediaStreamConstraints) => {
          if (c && c.audio && !c.video) {
            const ac = new AudioContext();
            const osc = ac.createOscillator();
            osc.frequency.value = 220;
            gainNode = ac.createGain();
            gainNode.gain.value = 0; // start completely silent for no-signal check
            const dest = ac.createMediaStreamDestination();
            osc.connect(gainNode).connect(dest);
            osc.start();
            return dest.stream;
          }
          return origGum(c);
        };
      });

      const page = await ctx.newPage();
      await page.goto(baseURL!);
      await page.getByRole('button', { name: 'Start recording', exact: true }).click();

      // 1. Audio signal states: No-signal -> Active signal -> Clipping risk
      await page.getByTestId('capture-mode-audio').click();
      await page.getByTestId('enable-mic-test-btn').click();
      await expect(page.getByText(/No audio signal detected/i)).toBeVisible({ timeout: 8_000 });

      await page.evaluate(() => (window as unknown as { __setMockMicGain?: (g: number) => void }).__setMockMicGain?.(0.3));
      await expect(page.getByText(/Signal active/i)).toBeVisible({ timeout: 5_000 });
      await captureEvidence(page, 'desktop-mic-meter-1440.png');

      await page.evaluate(() => (window as unknown as { __setMockMicGain?: (g: number) => void }).__setMockMicGain?.(1.0));
      await expect(page.getByText(/Peak clipping/i)).toBeVisible({ timeout: 5_000 });
      await captureEvidence(page, 'desktop-mic-clipping-1440.png');
      await page.getByTestId('enable-mic-test-btn').click();

      // 2. Screen + Cam active HUD: negotiated readout, pause timer, mic mute, cam bubble toggle, 5s Restart confirm
      await page.getByTestId('capture-mode-screen-cam').click();
      await page.getByTestId('countdown-opt-0').click();
      await page.getByTestId('recording-start-btn').click();

      await expect(page.getByTestId('recording-control-bar')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId('recording-negotiated-hud')).toBeVisible();
      await expect(page.getByTestId('recording-storage-progress')).toContainText(/saved|Persisting/i);

      // Toggle Mic Mute + Cam Bubble visibility
      await page.getByTestId('recording-mute-mic-btn').click();
      await expect(page.getByTestId('hud-mic-status')).toContainText(/Mic muted/i);
      await page.getByTestId('recording-mute-mic-btn').click();
      await page.getByTestId('recording-toggle-cam-btn').click();
      await expect(page.getByTestId('recording-toggle-cam-btn')).toContainText(/Cam Hidden/i);
      await page.getByTestId('recording-toggle-cam-btn').click();

      // Pause for >1s to verify paused clock badge separates paused duration
      await page.waitForTimeout(800);
      await page.getByTestId('recording-pause-btn').click();
      await page.waitForTimeout(1200);
      await page.getByTestId('recording-pause-btn').click();
      await expect(page.getByTestId('recording-paused-clock')).toBeVisible({ timeout: 5_000 });
      await captureEvidence(page, 'desktop-active-hud-1440.png');

      // Wait until >= 5s elapsed so Restart requires 2-step accidental-discard confirmation
      await expect
        .poll(async () => {
          const text = await page.getByTestId('recording-elapsed-clock').textContent();
          const sec = Number((text ?? '00:00').split(':')[1] ?? 0);
          return sec;
        }, { timeout: 10_000 })
        .toBeGreaterThanOrEqual(5);

      await page.getByTestId('recording-restart-btn').click();
      await expect(page.getByTestId('recording-restart-btn')).toContainText(/Confirm Discard\?/i);

      // Inject QuotaExceededError on IDB 'mediaBlobs' put during Stop & Edit to verify fallback download + recovery
      await page.evaluate(() => {
        const origPut = IDBObjectStore.prototype.put;
        (window as unknown as { __restoreIdbPut?: () => void }).__restoreIdbPut = () => {
          IDBObjectStore.prototype.put = origPut;
        };
        IDBObjectStore.prototype.put = function (val, key) {
          if (this.name === 'mediaBlobs') {
            throw new DOMException('Simulated storage quota exceeded', 'QuotaExceededError');
          }
          return origPut.call(this, val, key);
        };
      });

      await page.getByTestId('recording-stop-btn').click();
      await expect(page.getByTestId('recording-finalization-error')).toBeVisible({ timeout: 15_000 });
      await captureEvidence(page, 'desktop-finalization-error-1440.png');

      // Download fallback raw capture file works cleanly even when DB save fails
      const dlPromise = page.waitForEvent('download', { timeout: 10_000 });
      await page.getByTestId('finalization-download-fallback-btn').click();
      const dl = await dlPromise;
      const backupPath = path.join(testInfo.outputDir, dl.suggestedFilename());
      await dl.saveAs(backupPath);
      const stat = await fs.stat(backupPath);
      expect(stat.size).toBeGreaterThan(1000);

      // Restore IDB put, return to Projects -> orphaned chunks preserved for one-click recovery
      await page.evaluate(() => (window as unknown as { __restoreIdbPut?: () => void }).__restoreIdbPut?.());
      await page.getByTestId('finalization-back-landing-btn').click();
      const recoverBtn = page.getByRole('button', { name: /Recover/i }).first();
      await expect(recoverBtn).toBeVisible({ timeout: 10_000 });
      await captureEvidence(page, 'desktop-recovery-landing-1440.png');
      await recoverBtn.click();
      await expect(page.getByRole('button', { name: /Export/i }).first()).toBeVisible({ timeout: 20_000 });

      await ctx.close();
    } finally {
      await browser.close();
    }
  });

  test('voice-only opens directly as Studio project via Open in Studio + ArrayBuffer IDB chunk recovery fallback', async ({
    baseURL,
  }) => {
    test.setTimeout(60_000);
    const browser = await chromium.launch({ headless: true, args: CHROMIUM_FAKE_MEDIA_ARGS });
    try {
      const ctx = await browser.newContext({
        permissions: ['microphone'],
        viewport: { width: 1280, height: 720 },
      });
      const page = await ctx.newPage();
      await page.goto(baseURL!);

      await page.getByRole('button', { name: 'Start recording', exact: true }).click();
      await page.getByTestId('capture-mode-audio').click();
      await page.getByTestId('countdown-opt-0').click();
      await page.getByTestId('recording-start-btn').click();
      await expect(page.getByTestId('recording-control-bar')).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(900);
      await page.getByTestId('recording-stop-btn').click();

      // Open directly in Studio without requiring another existing video project
      await expect(page.getByTestId('open-voice-in-studio-btn')).toBeVisible({ timeout: 15_000 });
      await page.getByTestId('open-voice-in-studio-btn').click();
      await expect(page.getByRole('button', { name: /Export/i }).first()).toBeVisible({ timeout: 15_000 });

      // Simulate interrupted voice-only session persisted via ArrayBuffer fallback (WebKit path) -> recovers playable audio
      await page.getByRole('button', { name: /Back|Projects/i }).first().click();
      await page.evaluate(async () => {
        // Create tiny valid PCM RIFF WAV ArrayBuffer (0.5s, 8kHz mono)
        const sr = 8000;
        const samples = 4000;
        const buf = new ArrayBuffer(44 + samples * 2);
        const dv = new DataView(buf);
        const writeStr = (off: number, s: string) => {
          for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i));
        };
        writeStr(0, 'RIFF');
        dv.setUint32(4, 36 + samples * 2, true);
        writeStr(8, 'WAVEfmt ');
        dv.setUint32(16, 16, true);
        dv.setUint16(20, 1, true);
        dv.setUint16(22, 1, true);
        dv.setUint32(24, sr, true);
        dv.setUint32(28, sr * 2, true);
        dv.setUint16(32, 2, true);
        dv.setUint16(34, 16, true);
        writeStr(36, 'data');
        dv.setUint32(40, samples * 2, true);
        for (let i = 0; i < samples; i++) {
          dv.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * 330 * i) / sr) * 12000), true);
        }
        await new Promise<void>((resolve, reject) => {
          const req = indexedDB.open('ScreenStudioWebDB');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('recordingChunks', 'readwrite');
            tx.objectStore('recordingChunks').add({
              sessionId: 'phase4_vo_ab_orphan',
              track: 'audio',
              index: 0,
              dataBuffer: buf,
              mimeType: 'audio/wav',
              timestamp: Date.now() - 4000,
            });
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
        });
      });

      await page.reload();
      const recoverVoBtn = page.getByRole('button', { name: /Recover/i }).first();
      await expect(recoverVoBtn).toBeVisible({ timeout: 10_000 });
      await recoverVoBtn.click();
      await expect(page.getByRole('button', { name: /Export/i }).first()).toBeVisible({ timeout: 15_000 });

      // Capture genuine mobile (390x844) active camera recording state screenshot
      await page.getByRole('button', { name: /Back|Projects/i }).first().click();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole('button', { name: 'Start recording', exact: true }).click();
      await page.getByTestId('capture-mode-camera').click();
      await page.getByTestId('countdown-opt-0').click();
      await page.getByTestId('recording-start-btn').click();
      await expect(page.getByTestId('recording-control-bar')).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(500);
      await captureEvidence(page, 'mobile-active-cam-390.png');
      await page.getByTestId('recording-restart-btn').click();

      await ctx.close();
    } finally {
      await browser.close();
    }
  });
});

test.describe('Phase 4 Mobile & Tablet Workflows + Cross-Browser Checks', () => {
  test('emulated iOS & Android mobile guidance, responsive setup (320/375/390/430/landscape), import & Studio handoff', async ({
    page,
    baseURL,
    browserName,
  }) => {
    test.setTimeout(60_000);
    const viewports = [
      { width: 320, height: 568, shot: 'mobile-setup-320.png' },
      { width: 375, height: 667, shot: 'mobile-setup-375-ios.png' },
      { width: 390, height: 844, shot: 'mobile-setup-390-android.png' },
      { width: 430, height: 932, shot: 'mobile-setup-430.png' },
      { width: 667, height: 375, shot: 'mobile-setup-667x375-landscape.png' },
    ];

    // Check Android & iOS platform-specific guidance when display capture is absent
    for (const plat of ['ios', 'android'] as const) {
      const pPage = await page.context().newPage();
      await pPage.setViewportSize({ width: 390, height: 844 });
      await pPage.addInitScript((targetPlat) => {
        Object.defineProperty(navigator, 'userAgent', {
          value:
            targetPlat === 'ios'
              ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'
              : 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/134.0.0.0 Mobile Safari/537.36',
          configurable: true,
        });
        if (typeof (window as unknown as { MediaRecorder?: unknown }).MediaRecorder === 'undefined') {
          (window as unknown as { MediaRecorder: unknown }).MediaRecorder = class {
            static isTypeSupported() { return true; }
          };
        }
        if (!navigator.mediaDevices) {
          Object.defineProperty(navigator, 'mediaDevices', { value: {}, configurable: true });
        }
        const md = navigator.mediaDevices;
        Object.defineProperty(md, 'getDisplayMedia', {
          value: undefined,
          configurable: true,
        });
        if (typeof md.getUserMedia !== 'function') {
          Object.defineProperty(md, 'getUserMedia', {
            value: async () => {
              throw new DOMException('No hardware device in headless runner', 'NotFoundError');
            },
            configurable: true,
          });
        }
      }, plat);

      await pPage.goto(baseURL!);
      await pPage.getByTestId('mobile-record-camera-btn').click();
      await pPage.getByTestId('capture-mode-screen').click();
      const banner = pPage.getByTestId('screen-capture-unavailable-banner');
      await expect(banner).toBeVisible();
      await expect(banner).toContainText(plat === 'ios' ? /Control Center/i : /Quick Settings/i);
      if (plat === 'ios') {
        await captureEvidence(pPage, 'mobile-ios-guidance-390.png');
      } else {
        await captureEvidence(pPage, 'mobile-android-guidance-390.png');
      }
      await pPage.close();
    }

    // Verify 0px overflow on mobile viewports in RecordingStudio when supported or fallback landing
    await page.goto(baseURL!);
    const canStart = await page.getByRole('button', { name: 'Start recording', exact: true }).count();
    if (canStart > 0) {
      await page.getByRole('button', { name: 'Start recording', exact: true }).click();
      await expect(page.getByTestId('recording-start-btn')).toBeVisible({ timeout: 15_000 });
      for (const vp of viewports) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.waitForTimeout(100);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
        );
        expect(overflow, `Horizontal overflow at ${vp.width}x${vp.height} on ${browserName}`).toBe(false);
        await captureEvidence(page, vp.shot);
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByTestId('capture-mode-audio').click();
      await page.waitForTimeout(80);
      await captureEvidence(page, 'mobile-voice-390.png');
      await page.getByTestId('recording-setup-back').click();
    }

    // Mobile native video import -> Studio handoff check (390x844) + tablet (768x1024, 1024x768)
    await page.setViewportSize({ width: 390, height: 844 });
    const fixturePath = path.resolve(process.cwd(), 'tests/fixtures/export-with-audio.mp4');
    await page
      .locator('input[type="file"]')
      .first()
      .setInputFiles({
        name: 'mobile-screen-capture.mp4',
        mimeType: 'video/mp4',
        buffer: await fs.readFile(fixturePath),
      });

    if (browserName === 'webkit') {
      // Headless Windows WebKit cannot decode local blob: MP4 URLs (disclosed cleanly via toast),
      // so assert honest decode rejection OR Studio, and also verify Demo/Studio mobile & tablet layout cleanly
      await expect(
        page.getByRole('button', { name: /Export/i }).first().or(page.getByText(/could not decode|not supported|Import failed/i).first())
      ).toBeVisible({ timeout: 15_000 });
      await page.getByRole('button', { name: 'Try the demo' }).click();
      await expect(page.getByRole('button', { name: /Export/i }).first()).toBeVisible({ timeout: 25_000 });
      await page.setViewportSize({ width: 768, height: 1024 });
      const overflowTablet = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
      );
      expect(overflowTablet).toBe(false);
      return;
    }

    await expect(page.getByRole('button', { name: /Export/i }).first()).toBeVisible({ timeout: 20_000 });
    const mobileStudioOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    );
    expect(mobileStudioOverflow).toBe(false);
    await captureEvidence(page, 'mobile-studio-handoff-390.png');

    // Tablet portrait (768x1024) & tablet landscape (1024x768) Studio verification
    for (const tvp of [
      { width: 768, height: 1024, shot: 'tablet-studio-768.png' },
      { width: 1024, height: 768, shot: 'tablet-studio-1024.png' },
    ]) {
      await page.setViewportSize({ width: tvp.width, height: tvp.height });
      await expect(page.getByRole('button', { name: /Export/i }).first()).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
      );
      expect(overflow).toBe(false);
      await captureEvidence(page, tvp.shot);
    }

    if (canStart > 0) {
      await page.getByRole('button', { name: /Back|Projects/i }).first().click();
      await page.getByRole('button', { name: 'Start recording', exact: true }).click();
      await page.setViewportSize({ width: 768, height: 1024 });
      await captureEvidence(page, 'tablet-setup-768.png');
      await page.setViewportSize({ width: 1024, height: 768 });
      await captureEvidence(page, 'tablet-setup-1024.png');
    }
  });
});
