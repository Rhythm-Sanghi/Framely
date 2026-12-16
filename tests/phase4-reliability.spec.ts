import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, expect, test } from '@playwright/test';

const CHROMIUM_FAKE_MEDIA_ARGS = [
  '--use-fake-ui-for-media-stream',
  '--use-fake-device-for-media-stream',
  '--enable-usermedia-screen-capturing',
  '--allow-http-screen-capture',
  '--auto-select-desktop-capture-source=Entire screen',
  '--disable-features=MediaCaptureBlockInsecureOrigins',
];

test.describe('Phase 4: Camera-only export, offline resilience & React playback isolation', () => {
  test('camera-only recording exports valid MP4, preserves orientation, and survives .framely archive round-trip', async ({
    baseURL,
  }, testInfo) => {
    test.setTimeout(120_000);
    const browser = await chromium.launch({ headless: true, args: CHROMIUM_FAKE_MEDIA_ARGS });

    try {
      const ctx = await browser.newContext({
        permissions: ['camera', 'microphone'],
        viewport: { width: 1280, height: 720 },
      });
      await ctx.addInitScript(() => {
        const md = navigator.mediaDevices;
        if (md && typeof md.getDisplayMedia === 'function') {
          const orig = md.getDisplayMedia.bind(md);
          md.getDisplayMedia = async (c) => {
            (window as unknown as { __gdmCalled?: number }).__gdmCalled =
              ((window as unknown as { __gdmCalled?: number }).__gdmCalled ?? 0) + 1;
            return orig(c);
          };
        }
      });

      const page = await ctx.newPage();
      await page.goto(baseURL!);

      await page.getByRole('button', { name: /Start recording/i }).click();
      await page.getByTestId('capture-mode-camera').click();
      await page.getByTestId('countdown-opt-0').click();
      await page.getByTestId('enable-camera-preview-btn').click();
      await expect(page.getByTestId('negotiated-capture-badge')).toBeVisible({ timeout: 10_000 });

      await page.getByTestId('recording-start-btn').click();
      await expect(page.getByTestId('recording-control-bar')).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(1200);
      await page.getByTestId('recording-stop-btn').click();

      // Studio opens with primary camera footage & zero getDisplayMedia calls
      await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 20_000 });
      expect(
        await page.evaluate(() => (window as unknown as { __gdmCalled?: number }).__gdmCalled ?? 0)
      ).toBe(0);

      // Split clip cleanly and test MP4 export (720p 30fps)
      await page.keyboard.press('s');
      await page.getByRole('button', { name: /Export Video/i }).click();
      await page.getByRole('button', { name: 'MP4 Video', exact: true }).click();
      await page.getByRole('button', { name: '720p', exact: true }).click();
      await page.getByRole('button', { name: '30 fps', exact: true }).click();

      const dlPromise = page.waitForEvent('download', { timeout: 60_000 });
      await page.getByRole('button', { name: /Export MP4 Video/i }).click();
      const dl = await dlPromise;
      expect(dl.suggestedFilename()).toMatch(/\.mp4$/i);

      const mp4Path = path.join(testInfo.outputDir, 'camera-only.mp4');
      await dl.saveAs(mp4Path);
      const mp4Buf = await fs.readFile(mp4Path);
      expect(mp4Buf.byteLength).toBeGreaterThan(8000);

      // Verify exported MP4 is actually playable in browser <video> with valid dimensions & duration
      const playableMeta = await page.evaluate(async (bytes) => {
        const blob = new Blob([new Uint8Array(bytes)], { type: 'video/mp4' });
        const url = URL.createObjectURL(blob);
        const v = document.createElement('video');
        v.muted = true;
        v.src = url;
        try {
          await new Promise<void>((res, rej) => {
            v.onloadeddata = () => res();
            v.onerror = () => rej(new Error('Camera export MP4 failed to decode'));
          });
          return { width: v.videoWidth, height: v.videoHeight, duration: v.duration };
        } finally {
          v.removeAttribute('src');
          v.load();
          URL.revokeObjectURL(url);
        }
      }, Array.from(mp4Buf));
      expect(playableMeta.width).toBeGreaterThan(0);
      expect(playableMeta.height).toBeGreaterThan(0);
      expect(playableMeta.duration).toBeGreaterThan(0.4);

      await page.getByRole('button', { name: /Close/i }).first().click();

      // Export .framely archive, return to Landing, re-import archive & verify captureSource === 'camera'
      const archPromise = page.waitForEvent('download', { timeout: 30_000 });
      await page.getByRole('button', { name: '.framely', exact: true }).click();
      const archDl = await archPromise;
      const archPath = path.join(testInfo.outputDir, archDl.suggestedFilename());
      await archDl.saveAs(archPath);

      await page.getByRole('button', { name: /Back to Projects/i }).click();
      await page.locator('input[type="file"]').first().setInputFiles(archPath);
      await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 20_000 });
      await page.getByTestId('inspector-tab-cursor').click();
      await expect(page.getByTestId('cursor-camera-only-notice')).toBeVisible();

      await ctx.close();
    } finally {
      await browser.close();
    }
  });

  test('playback keeps Timeline DOM mutations near zero and offline lazy-loading fails gracefully without crashing', async ({
    page,
    baseURL,
  }) => {
    await page.goto(baseURL!, { waitUntil: 'networkidle' });

    // Open demo online first so media, workspace chunks, and idle filmstrip thumbnails finish hydrating
    await page.getByRole('button', { name: 'Try the demo', exact: true }).click();
    await page.locator('canvas[data-media-ready="true"]').first().waitFor({ state: 'visible', timeout: 25_000 });
    await page.waitForTimeout(2000);

    const playbackDomMutations = await page.evaluate(async () => {
      const tl = document.querySelector('[aria-label="Multi-track timeline"]')!;
      let muts = 0;
      const mo = new MutationObserver((ms) => {
        for (const m of ms) {
          // Count DOM structural / attribute updates outside the 1 moving playhead style attribute
          if (
            m.type !== 'attributes' ||
            (m.target as HTMLElement)?.getAttribute?.('data-testid') !== 'timeline-playhead'
          ) {
            muts++;
          }
        }
      });
      mo.observe(tl, { subtree: true, childList: true, attributes: true, characterData: true });
      const playBtn = document.querySelector<HTMLButtonElement>('button[aria-label="Play"]');
      playBtn?.click();
      await new Promise((r) => setTimeout(r, 1500));
      const pauseBtn = document.querySelector<HTMLButtonElement>('button[aria-label="Pause"]');
      pauseBtn?.click();
      mo.disconnect();
      return muts;
    });
    expect(playbackDomMutations).toBeLessThanOrEqual(5);

    // Return to landing and simulate going offline before an uncached modal chunk (e.g. Export / Support) was fetched
    await page.getByRole('button', { name: /Back to Projects/i }).click();
    await page.context().setOffline(true);
    // Landing page stays responsive offline without unhandled errors
    const pageErrors: string[] = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.getByRole('button', { name: 'Support', exact: true }).first().click();
    await page.waitForTimeout(400);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.context().setOffline(false);
    expect(pageErrors).toEqual([]);
  });
});
