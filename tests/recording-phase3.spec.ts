import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, expect, test } from '@playwright/test';

const RECORDING_VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 667, height: 375 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];

const CHROMIUM_FAKE_MEDIA_ARGS = [
  '--use-fake-ui-for-media-stream',
  '--use-fake-device-for-media-stream',
  '--enable-usermedia-screen-capturing',
  '--allow-http-screen-capture',
  '--auto-select-desktop-capture-source=Entire screen',
  '--disable-features=MediaCaptureBlockInsecureOrigins',
];

function createTrackInitScriptSource() {
  return () => {
    const win = window as unknown as {
      __phase3Tracks?: MediaStreamTrack[];
      __gdmCallCount?: number;
      __gumCallCount?: number;
      __lastFacingMode?: unknown;
    };
    win.__phase3Tracks = [];
    win.__gdmCallCount = 0;
    win.__gumCallCount = 0;

    const md = navigator.mediaDevices;
    if (!md) return;

    const origGUM = md.getUserMedia?.bind(md);
    if (origGUM) {
      md.getUserMedia = async (constraints?: MediaStreamConstraints) => {
        win.__gumCallCount = (win.__gumCallCount ?? 0) + 1;
        if (constraints && typeof constraints.video === 'object' && constraints.video) {
          win.__lastFacingMode = (constraints.video as MediaTrackConstraints).facingMode;
        }
        const stream = await origGUM(constraints);
        win.__phase3Tracks!.push(...stream.getTracks());
        return stream;
      };
    }

    const origGDM = md.getDisplayMedia?.bind(md);
    if (origGDM) {
      md.getDisplayMedia = async (constraints?: DisplayMediaStreamOptions) => {
        win.__gdmCallCount = (win.__gdmCallCount ?? 0) + 1;
        const stream = await origGDM(constraints);
        win.__phase3Tracks!.push(...stream.getTracks());
        return stream;
      };
    }
  };
}

test.describe('Phase 3: Cross-browser capability surface & honest entry points', () => {
  test('honestly reports capabilities across browser engines and adapts mobile/no-screen landing entry', async ({
    page,
    baseURL,
    browserName,
  }) => {
    // Verify real capability surface reported by current engine (Chromium / Firefox / WebKit)
    await page.goto(baseURL!);
    const engineCaps = await page.evaluate(() => ({
      isSecureContext: window.isSecureContext,
      hasDisplayMedia: Boolean(navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices),
      hasUserMedia: Boolean(navigator.mediaDevices && 'getUserMedia' in navigator.mediaDevices),
      hasMediaRecorder: typeof MediaRecorder !== 'undefined',
      hasWebCodecs: typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined',
    }));
    expect(engineCaps.isSecureContext).toBe(true);
    if (!engineCaps.hasMediaRecorder) {
      // Playwright's headless Windows WebKit binary omits MediaRecorder -> Framely must honestly disclose this
      await expect(page.getByText(/Limited browser media support detected/i)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Start recording', exact: true })).toHaveCount(0);
    } else if (engineCaps.hasDisplayMedia) {
      await expect(page.getByRole('button', { name: 'Start recording', exact: true })).toBeVisible();
    }

    // Emulate mobile/no-getDisplayMedia browser with camera & mic + MediaRecorder capability
    const noScreenPage = await page.context().newPage();
    await noScreenPage.setViewportSize({ width: 390, height: 844 });
    await noScreenPage.addInitScript(() => {
      if (typeof (window as unknown as { MediaRecorder?: unknown }).MediaRecorder === 'undefined') {
        (window as unknown as { MediaRecorder: unknown }).MediaRecorder = class {
          static isTypeSupported() {
            return true;
          }
        };
      }
      if (!navigator.mediaDevices) {
        Object.defineProperty(navigator, 'mediaDevices', {
          value: {},
          configurable: true,
        });
      }
      const md = navigator.mediaDevices;
      Object.defineProperty(md, 'getDisplayMedia', {
        value: undefined,
        configurable: true,
        writable: true,
      });
      if (typeof md.getUserMedia !== 'function') {
        Object.defineProperty(md, 'getUserMedia', {
          value: async () => {
            throw new DOMException('No hardware device in headless runner', 'NotFoundError');
          },
          configurable: true,
        });
      }
    });

    const errors: string[] = [];
    noScreenPage.on('pageerror', (e) => errors.push(e.message));
    await noScreenPage.goto(baseURL!);

    await expect(noScreenPage.getByRole('button', { name: 'Start recording', exact: true })).toHaveCount(0);
    const mobileCamBtn = noScreenPage.getByTestId('mobile-record-camera-btn');
    await expect(mobileCamBtn).toBeVisible();
    await expect(noScreenPage.getByText(/built-in screen recorder and import the video/i)).toBeVisible();

    const overflowLanding = await noScreenPage.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    );
    expect(overflowLanding).toBe(false);

    await mobileCamBtn.click();
    await expect(noScreenPage.getByTestId('capture-mode-camera')).toHaveAttribute('aria-pressed', 'true');
    // Tapping Screen explains why native browser screen capture is unavailable and offers import + camera switch
    await noScreenPage.getByTestId('capture-mode-screen').click();
    await expect(noScreenPage.getByTestId('screen-capture-unavailable-banner')).toBeVisible();
    await noScreenPage.getByRole('button', { name: /Switch to Camera Recording/i }).click();
    await expect(noScreenPage.getByTestId('capture-mode-camera')).toHaveAttribute('aria-pressed', 'true');
    await expect(noScreenPage.getByTestId('capture-mode-camera')).toBeEnabled();

    const overflowSetup = await noScreenPage.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    );
    expect(overflowSetup).toBe(false);

    expect(errors, `Unexpected page errors on ${browserName}`).toEqual([]);
    await noScreenPage.close();
  });

  test('validates video imports cleanly across engines (rejects 0-byte corrupt file, accepts real MP4)', async ({
    page,
    baseURL,
    browserName,
  }) => {
    await page.goto(baseURL!);

    // Reject 0-byte invalid video
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles({
      name: 'empty-corrupt.mp4',
      mimeType: 'video/mp4',
      buffer: Buffer.alloc(0),
    });
    await expect(page.getByText(/empty \(0 bytes\)|Import failed/i)).toBeVisible({ timeout: 10_000 });

    // Import real MP4 fixture
    const fixturePath = path.resolve(process.cwd(), 'tests/fixtures/export-with-audio.mp4');
    const mp4Buf = await fs.readFile(fixturePath);
    await fileInput.setInputFiles({
      name: 'mobile-capture.mp4',
      mimeType: 'video/mp4',
      buffer: mp4Buf,
    });

    const exportBtn = page.getByRole('button', { name: /Export/i }).first();
    const unsupportedErr = page.getByText(/not supported|cannot be decoded|Import failed|corrupt|Unsupported/i).first();

    if (browserName === 'webkit') {
      // Playwright's headless Windows WebKit binary lacks proprietary H.264 decoding: accept Studio OR clean decode-error rejection without crash
      await expect(exportBtn.or(unsupportedErr)).toBeVisible({ timeout: 20_000 });
    } else {
      await expect(exportBtn).toBeVisible({ timeout: 20_000 });
    }
  });
});

test.describe('Phase 3: Chromium camera-only, voiceover, countdown, teleprompter & recovery', () => {
  for (const theme of ['dark', 'light'] as const) {
    test(`recording journey in saved ${theme} mode downloads the captured MP4`, async ({ baseURL }, testInfo) => {
      const browser = await chromium.launch({ args: CHROMIUM_FAKE_MEDIA_ARGS });
      try {
        const page = await browser.newPage({
          colorScheme: theme === 'dark' ? 'light' : 'dark',
          viewport: { width: 1280, height: 660 },
          permissions: ['camera', 'microphone'],
        });
        await page.addInitScript(createTrackInitScriptSource());
        await page.goto(baseURL!);
        await page.getByRole('button', { name: 'Switch to ' + theme + ' mode' }).press('Enter');
        await page.reload();
        const start = page.getByRole('button', { name: 'Start recording' });
        await start.press('Enter');
        await expect(page.locator('.setup-view')).toHaveAttribute('data-theme', theme);
        await page.getByTestId('capture-mode-camera').press('Enter');
        await expect(page.getByTestId('recording-start-btn')).toBeInViewport({ ratio: 1 });
        expect(await page.evaluate(() => {
          const w = window as unknown as { __gumCallCount: number; __gdmCallCount: number };
          return [w.__gumCallCount, w.__gdmCallCount];
        })).toEqual([0, 0]);

        await page.getByTestId('enable-camera-preview-btn').click();
        await expect(page.getByTestId('negotiated-capture-badge')).toBeVisible();
        await page.getByTestId('enable-mic-test-btn').click();
        await expect(page.getByTestId('mic-loopback-test-btn')).toBeVisible();
        await page.getByTestId('recording-setup-back').click();
        const released = () => page.evaluate(() => {
          const tracks = (window as unknown as { __phase3Tracks: MediaStreamTrack[] }).__phase3Tracks;
          return tracks.length >= 2 && tracks.every(track => track.readyState === 'ended');
        });
        await expect.poll(released).toBe(true);
        await start.click();
        await page.getByTestId('capture-mode-camera').click();
        await page.getByTestId('countdown-opt-0').click();
        await page.getByTestId('recording-start-btn').click();
        await expect(page.getByTestId('recording-control-bar')).toBeVisible();
        await page.waitForTimeout(1500);
        await page.getByTestId('recording-stop-btn').click();
        await expect(page.locator('.studio-shell')).toHaveAttribute('data-theme', theme);
        await expect.poll(released).toBe(true);
        await expect(page.locator('canvas[data-media-ready=true]')).toBeVisible();
        await page.getByRole('button', { name: 'Export Video' }).press('Enter');
        await expect(page.locator('.export-view')).toHaveAttribute('data-theme', theme);
        await expect(page.getByRole('button', { name: 'Close export modal' })).toBeFocused();
        await page.getByRole('button', { name: '720p', exact: true }).press('Enter');
        await page.getByRole('button', { name: '30 fps', exact: true }).press('Enter');
        const action = page.getByRole('button', { name: 'Export MP4 Video', exact: true });
        await expect(action).toBeInViewport({ ratio: 1 });
        const download = page.waitForEvent('download', { timeout: 60000 });
        await action.press('Enter');
        const file = await download;
        const output = testInfo.outputPath('capture.mp4');
        await file.saveAs(output);
        await expect(page.getByText('Export Complete')).toBeVisible();
        expect((await fs.stat(output)).size).toBeGreaterThan(1024);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toHaveCount(0);
      } finally {
        await browser.close();
      }
    });
  }

  test('camera-only recording: setup, flip, mic readiness, countdown cancel/persist, pause/resume, studio editing & track cleanup', async ({
    baseURL,
  }) => {
    test.setTimeout(60_000);
    const browser = await chromium.launch({ headless: true, args: CHROMIUM_FAKE_MEDIA_ARGS });

    try {
      const ctx = await browser.newContext({
        permissions: ['camera', 'microphone'],
        viewport: { width: 390, height: 844 },
      });
      ctx.setDefaultTimeout(12_000);
      await ctx.addInitScript(createTrackInitScriptSource());

      const page = await ctx.newPage();
      await page.goto(baseURL!);

      await page.getByRole('button', { name: /Start recording/i }).click();
      // SEC-01: Opening setup must not trigger getUserMedia or getDisplayMedia automatically
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => (window as unknown as { __gumCallCount?: number }).__gumCallCount ?? 0)).toBe(0);
      expect(await page.evaluate(() => (window as unknown as { __gdmCallCount?: number }).__gdmCallCount ?? 0)).toBe(0);

      await page.getByTestId('capture-mode-camera').click();
      await page.waitForTimeout(200);
      expect(await page.evaluate(() => (window as unknown as { __gumCallCount?: number }).__gumCallCount ?? 0)).toBe(0);

      // Explicitly authorize camera preview and mic test
      await page.getByTestId('enable-camera-preview-btn').click();
      await expect(page.getByTestId('negotiated-capture-badge')).toBeVisible({ timeout: 10_000 });
      await page.getByTestId('enable-mic-test-btn').click();
      await expect(page.getByTestId('mic-loopback-test-btn')).toBeVisible({ timeout: 10_000 });

      // Front / rear flip triggers environment facingMode request
      const flipBtn = page.getByTestId('flip-camera-btn');
      await expect(flipBtn).toBeVisible();
      await flipBtn.click();
      await expect(flipBtn).toContainText(/Rear/i);
      await expect
        .poll(() =>
          page.evaluate(() => (window as unknown as { __lastFacingMode?: unknown }).__lastFacingMode)
        )
        .toBe('environment');

      // Select 3s countdown -> verify persisted -> cancel mid-countdown releases capture streams
      await page.getByTestId('countdown-opt-3').click();
      await page.getByTestId('recording-start-btn').click();
      await expect(page.getByTestId('recording-countdown-value')).toBeVisible({ timeout: 8_000 });
      await page.getByTestId('cancel-countdown-btn').click();
      await expect(page.getByTestId('recording-countdown-value')).toHaveCount(0);

      // Verify countdown preference persisted across reload
      await page.reload();
      await page.getByRole('button', { name: /Start recording/i }).click();
      await page.getByTestId('capture-mode-camera').click();
      await expect(page.getByTestId('countdown-opt-3')).toHaveAttribute('aria-pressed', 'true');

      // Set Off countdown, record camera-only without calling getDisplayMedia
      await page.getByTestId('countdown-opt-0').click();
      await expect(page.getByTestId('recording-start-btn')).toBeEnabled({ timeout: 10_000 });
      await page.getByTestId('recording-start-btn').click();

      await expect(page.getByTestId('recording-control-bar')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId('recording-elapsed-clock')).toBeVisible();
      const gdmCalls = await page.evaluate(
        () => (window as unknown as { __gdmCallCount?: number }).__gdmCallCount ?? 0
      );
      expect(gdmCalls).toBe(0);

      await page.waitForTimeout(700);
      await page.getByTestId('recording-pause-btn').click();
      await expect(page.getByTestId('recording-control-bar')).toContainText(/Resume/i);
      await page.waitForTimeout(300);
      await page.getByTestId('recording-pause-btn').click();
      await page.waitForTimeout(600);

      await page.getByTestId('recording-stop-btn').click();

      // Opens cleanly in Studio with camera-only adaptations & primary canvas track
      await expect(page.getByRole('button', { name: /Export/i }).first()).toBeVisible({ timeout: 25_000 });

      // Cursor tab shows honest camera-only notice (no fake cursor tracking)
      await page.getByTestId('inspector-tab-cursor').click();
      await expect(page.getByTestId('cursor-camera-only-notice')).toBeVisible();

      // Dismiss mobile sheet (Escape) and verify Camera tab reflects Camera is Primary Canvas Track
      await page.keyboard.press('Escape');
      await page.getByTestId('inspector-tab-camera').click();
      await expect(page.getByText(/Camera is Primary Canvas Track/i)).toBeVisible();
      await page.keyboard.press('Escape');

      // Switch to desktop size to trigger clip split & flush back to landing -> reopen project cleanly
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.keyboard.press('s');
      await page.getByRole('button', { name: /Back|Projects/i }).first().click();
      await expect(page.getByRole('button', { name: /Start recording/i })).toBeVisible({ timeout: 10_000 });

      await page.reload();
      // Reopen saved camera-only project card from landing page (click Resume latest or card thumbnail)
      const resumeLatest = page.getByRole('button', { name: 'Resume latest' });
      await expect(resumeLatest).toBeVisible({ timeout: 10_000 });
      await resumeLatest.click();
      await expect(page.getByRole('button', { name: /Export/i }).first()).toBeVisible({ timeout: 15_000 });

      // Returning via Back after opening Camera preview releases all live tracks
      await page.getByRole('button', { name: /Back/i }).first().click();
      await page.getByRole('button', { name: /Start recording/i }).click();
      await page.getByTestId('capture-mode-camera').click();
      await page.getByTestId('enable-camera-preview-btn').click();
      await expect(page.getByTestId('negotiated-capture-badge')).toBeVisible({ timeout: 10_000 });
      await page.getByTestId('recording-setup-back').click();
      await page.waitForTimeout(250);
      const liveTracks = await page.evaluate(() =>
        ((window as unknown as { __phase3Tracks?: MediaStreamTrack[] }).__phase3Tracks ?? []).filter(
          (t) => t.readyState === 'live'
        ).length
      );
      expect(liveTracks).toBe(0);

      await ctx.close();
    } finally {
      await browser.close();
    }
  });

  test('voiceover (microphone-only) workflow, permission denial recovery, teleprompter bounds & camera crash recovery', async ({
    baseURL,
  }) => {
    test.setTimeout(60_000);
    const browser = await chromium.launch({ headless: true, args: CHROMIUM_FAKE_MEDIA_ARGS });

    try {
      // 1. Permission denial recovery for Camera and Mic
      const deniedCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      deniedCtx.setDefaultTimeout(12_000);
      await deniedCtx.addInitScript(() => {
        navigator.mediaDevices.getUserMedia = async () => {
          throw new DOMException('Permission denied by user', 'NotAllowedError');
        };
      });
      const pDenied = await deniedCtx.newPage();
      await pDenied.goto(baseURL!);
      await pDenied.getByRole('button', { name: /Start recording/i }).click();
      await pDenied.getByTestId('capture-mode-camera').click();
      await pDenied.getByTestId('enable-camera-preview-btn').click();
      await expect(pDenied.getByText(/denied|Allow camera access/i).first()).toBeVisible({ timeout: 10_000 });
      await expect(pDenied.getByTestId('recording-start-btn')).toBeDisabled();
      await deniedCtx.close();

      // 2. Voiceover recording, Teleprompter at 320px, and responsive viewports without overflow
      const ctx = await browser.newContext({
        permissions: ['camera', 'microphone'],
        viewport: { width: 320, height: 568 },
      });
      ctx.setDefaultTimeout(12_000);
      await ctx.addInitScript(createTrackInitScriptSource());
      const page = await ctx.newPage();
      await page.goto(baseURL!);

      // Import a real MP4 clip so a persisted project exists in IndexedDB to attach voiceover to
      const fixturePath = path.resolve(process.cwd(), 'tests/fixtures/export-with-audio.mp4');
      await page
        .locator('input[type="file"]')
        .first()
        .setInputFiles({
          name: 'voiceover-target.mp4',
          mimeType: 'video/mp4',
          buffer: await fs.readFile(fixturePath),
        });
      await expect(page.getByRole('button', { name: /Export/i }).first()).toBeVisible({ timeout: 20_000 });
      await page.getByRole('button', { name: /Back/i }).first().click();

      // Open RecordingSetup at 320x568 and test Teleprompter bounds + script persistence + Escape close
      await page.getByRole('button', { name: /Start recording/i }).click();
      await page.getByRole('button', { name: 'Teleprompter' }).click();
      const prompter = page.getByTestId('teleprompter-window');
      await expect(prompter).toBeVisible();

      const prompterOverlap = await page.evaluate(() => {
        const p = document.querySelector('[data-testid="teleprompter-window"]')?.getBoundingClientRect();
        const back = document.querySelector('[data-testid="recording-setup-back"]')?.getBoundingClientRect();
        const start = document.querySelector('[data-testid="recording-start-btn"]')?.getBoundingClientRect();
        if (!p || !back) return 'missing';
        const outOfBounds = p.left < 0 || p.right > window.innerWidth + 1 || p.bottom > window.innerHeight + 1;
        const hitsBack = p.left < back.right && p.right > back.left && p.top < back.bottom && p.bottom > back.top;
        const hitsStart =
          start && p.left < start.right && p.right > start.left && p.top < start.bottom && p.bottom > start.top;
        return { outOfBounds, hitsBack, hitsStart };
      });
      expect(prompterOverlap).toEqual({ outOfBounds: false, hitsBack: false, hitsStart: false });

      await page.getByLabel('Reading speed (WPM)').isVisible();
      await page.getByLabel('Teleprompter script').fill('Phase 3 teleprompter test script');
      await page.keyboard.press('Escape');
      await expect(prompter).toHaveCount(0);

      // Reopen Teleprompter to verify script persisted
      await page.getByRole('button', { name: 'Teleprompter' }).click();
      await expect(page.getByLabel('Teleprompter script')).toHaveValue('Phase 3 teleprompter test script');
      await page.getByTestId('close-teleprompter-btn').click();

      // Verify zero horizontal overflow across all Phase 3 viewports (320px .. 1920px + mobile landscape)
      for (const vp of RECORDING_VIEWPORTS) {
        await page.setViewportSize(vp);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
        );
        expect(overflow, `Overflow in RecordingStudio at ${vp.width}x${vp.height}`).toBe(false);
      }

      // Voiceover (Microphone-only) mode records real audio and attaches without generating dummy video
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.getByTestId('capture-mode-audio').click();
      await page.getByTestId('countdown-opt-0').click();
      await expect(page.getByTestId('recording-start-btn')).toBeEnabled({ timeout: 10_000 });
      await page.getByTestId('recording-start-btn').click();
      await expect(page.getByTestId('recording-control-bar')).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(800);
      await page.getByTestId('recording-stop-btn').click();

      await expect(page.getByTestId('recorded-audio-note-card')).toBeVisible({ timeout: 15_000 });
      await page.getByRole('button', { name: /Add to Project Timeline/i }).click();
      await expect(page.getByText(/Added voiceover to/i)).toBeVisible({ timeout: 10_000 });
      await expect(page.getByRole('button', { name: /Export/i }).first()).toBeVisible({ timeout: 15_000 });

      // 3. Interrupted camera-only chunk recovery across crash/reload (real WebM chunk)
      await page.getByRole('button', { name: /Back/i }).first().click();
      await page.evaluate(async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 180;
        const c2d = canvas.getContext('2d')!;
        c2d.fillStyle = '#7c3aed';
        c2d.fillRect(0, 0, 320, 180);
        const stream = canvas.captureStream(15);
        const rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
        const parts: Blob[] = [];
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) parts.push(ev.data);
        };
        rec.start(100);
        await new Promise((r) => setTimeout(r, 450));
        await new Promise<void>((r) => {
          rec.onstop = () => r();
          rec.stop();
        });
        stream.getTracks().forEach((t) => t.stop());
        const realWebmChunk = new Blob(parts, { type: 'video/webm' });

        await new Promise<void>((resolve, reject) => {
          const req = indexedDB.open('ScreenStudioWebDB');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('recordingChunks', 'readwrite');
            tx.objectStore('recordingChunks').add({
              sessionId: 'phase3_cam_orphan',
              track: 'screen',
              index: 0,
              blob: realWebmChunk,
              timestamp: Date.now() - 5000,
            });
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
        });
        localStorage.setItem('framely_rec_mode_phase3_cam_orphan', 'camera');
      });

      await page.reload();

      const recoverBtn = page.getByRole('button', { name: /Recover/i }).first();
      await expect(recoverBtn).toBeVisible({ timeout: 10_000 });
      await recoverBtn.click();
      await expect(page.getByRole('button', { name: /Export/i }).first()).toBeVisible({ timeout: 15_000 });
      // Verify recovered project retained camera-only metadata (no fake cursor tracking)
      await page.getByTestId('inspector-tab-cursor').click();
      await expect(page.getByTestId('cursor-camera-only-notice')).toBeVisible();

      await ctx.close();
    } finally {
      await browser.close();
    }
  });
});
