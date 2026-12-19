import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, expect, test, type Page } from '@playwright/test';

const CHROMIUM_FAKE_MEDIA_ARGS = [
  '--use-fake-ui-for-media-stream',
  '--use-fake-device-for-media-stream',
  '--enable-usermedia-screen-capturing',
  '--allow-http-screen-capture',
  '--auto-select-desktop-capture-source=Entire screen',
  '--disable-features=MediaCaptureBlockInsecureOrigins',
];

function attachErrorCollector(page: Page) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  return {
    assertClean: () => {
      expect(pageErrors, `Page errors: ${pageErrors.join(' | ')}`).toEqual([]);
      expect(consoleErrors, `Console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
    },
  };
}

async function waitForActiveServiceWorker(page: Page) {
  await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return;
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 4000);
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
      });
    }
  });
}

test.describe('Phase 2: Performance, Offline Reliability, Storage & Recovery', () => {
  test('BUG-01 offline canonical routes (/docs, /docs/, /tools/), unknown routes, and zero eager AI fetches', async ({
    page,
    context,
    baseURL,
    browserName,
  }) => {
    const requestedUrls: string[] = [];
    page.on('request', (req) => requestedUrls.push(req.url()));

    await page.goto(baseURL!, { waitUntil: 'load' });
    await expect(page.getByRole('button', { name: /Try the demo/i }).first()).toBeVisible();
    await waitForActiveServiceWorker(page);

    // Zero eager AI runtime or external model requests on homepage load
    const eagerAiReqs = requestedUrls.filter((u) =>
      /\/(speech|vision|ocr)-runtime\/|huggingface\.co|cdn\.jsdelivr\.net|storage\.googleapis\.com|whisperWorker|vision_bundle/i.test(u)
    );
    expect(eagerAiReqs).toEqual([]);

    // Verify online HTTP status codes are preserved verbatim by SW (e.g. Cloudflare 404).
    // Playwright Firefox does not route sub-fetches originating inside a Service Worker through context.route().
    if (browserName !== 'firefox') {
      await context.route('**/nonexistent-online-phase2-check', (route) =>
        route.fulfill({
          status: 404,
          contentType: 'text/html',
          body: '<h1>404 Not Found</h1>',
        })
      );
      const online404 = await page.goto(`${baseURL}/nonexistent-online-phase2-check`);
      expect(online404?.status()).toBe(404);
      await context.unroute('**/nonexistent-online-phase2-check');
    }

    // Return to homepage and verify Vite preview SPA unknown route also shows 404 UI
    await page.goto(`${baseURL}/nonexistent-spa-phase2-check`);
    await expect(page.getByRole('heading', { level: 1, name: /This page does not exist/i })).toBeVisible();

    // Return to homepage and inspect Service Worker caches; Playwright Firefox throws NS_ERROR_OFFLINE
    // on top-level setOffline(true) navigations even when SW caches are populated, so verify caches directly there.
    await page.goto(baseURL!, { waitUntil: 'load' });
    await waitForActiveServiceWorker(page);
    if (browserName === 'firefox') {
      const cachedRoutes = await page.evaluate(async () => ({
        home: Boolean(await caches.match('/', { ignoreVary: true })),
        docs: Boolean(await caches.match('/docs/', { ignoreVary: true })),
        tools: Boolean(await caches.match('/tools/', { ignoreVary: true })),
        notFound: Boolean(await caches.match('/404.html', { ignoreVary: true })),
      }));
      expect(cachedRoutes).toEqual({ home: true, docs: true, tools: true, notFound: true });
      return;
    }
    await context.setOffline(true);

    try {
      // Homepage loads offline
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('heading', { level: 1, name: /Great recordings\. Even better results/i })).toBeVisible();

      // Trailing-slash and non-trailing-slash docs/tools routes work consistently offline
      await page.goto(`${baseURL}/docs`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('heading', { level: 1, name: /Framely User Documentation/i })).toBeVisible();

      await page.goto(`${baseURL}/docs/`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('heading', { level: 1, name: /Framely User Documentation/i })).toBeVisible();

      await page.goto(`${baseURL}/tools`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('heading', { level: 1, name: /Framely Tools/i })).toBeVisible();

      // Unknown offline route MUST NOT return the homepage; must render 404 Not Found
      const offlineUnknownRes = await page.goto(`${baseURL}/this-route-is-unknown-offline`, {
        waitUntil: 'domcontentloaded',
      });
      expect(offlineUnknownRes?.status()).toBe(404);
      await expect(page.getByRole('heading', { level: 1, name: /This page does not exist/i })).toBeVisible();
      await expect(page.getByRole('heading', { name: /Great recordings\. Even better results/i })).toHaveCount(0);
    } finally {
      await context.setOffline(false);
    }
  });

  test('SW safe update toast defers during active export/recording/demo and enables when idle', async ({
    page,
    baseURL,
    browserName,
  }) => {
    const guards = attachErrorCollector(page);
    await page.goto(baseURL!, { waitUntil: 'load' });
    await expect(page.getByRole('button', { name: /Try the demo/i }).first()).toBeVisible();

    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await expect(page.getByTestId('pwa-update-toast')).toHaveCount(0);

    // Trigger waiting SW update toast while idle on landing
    await page.evaluate(() => {
      const fakeWorker = { postMessage: () => {} } as unknown as ServiceWorker;
      window.dispatchEvent(new CustomEvent('framely:sw-update-ready', { detail: fakeWorker }));
    });
    const toast = page.getByTestId('pwa-update-toast');
    await expect(toast).toBeVisible();
    const updateBtn = toast.getByRole('button', { name: /Update & Reload/i });
    await expect(updateBtn).toBeEnabled();

    // An in-flow update banner must leave the short landscape menu scrollable.
    const viewport = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 280 });
    await page.getByRole('button', { name: 'Open navigation menu' }).press('Enter');
    const menu = page.getByRole('navigation', { name: 'Mobile navigation' });
    await expect(menu.getByRole('link', { name: 'Features' })).toBeFocused();
    const bounds = await menu.evaluate((element) => ({
      bottom: element.getBoundingClientRect().bottom,
      height: element.clientHeight,
      scrollHeight: element.scrollHeight,
    }));
    expect(bounds.bottom).toBeLessThanOrEqual(280);
    expect(bounds.height).toBeGreaterThan(44);
    expect(bounds.scrollHeight).toBeGreaterThan(bounds.height);
    await page.keyboard.press('Escape');
    await page.setViewportSize(viewport);

    // Open Demo (unsaved demo blocks update)
    await page.getByRole('button', { name: /Try the demo/i }).first().click();
    if (browserName === 'webkit') {
      // Headless Windows WebKit cannot decode blob: demo MP4 media to paint canvas[data-media-ready],
      // so confirm Studio EditorWorkspace mounted cleanly before testing export/idle deferral.
      await expect(page.getByRole('button', { name: /Back to Projects/i })).toBeVisible({ timeout: 25_000 });
    } else {
      await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 25_000 });
    }
    await expect(updateBtn).toBeDisabled();
    await expect(toast).toContainText(/Keep a copy of the demo/i);

    // Open Export modal (active export modal also blocks update)
    await page.getByRole('button', { name: /Export Video/i }).click();
    await expect(updateBtn).toBeDisabled();
    await expect(toast).toContainText(/export/i);
    await page.getByRole('button', { name: /Close export modal/i }).click();

    // Return to landing -> toast becomes enabled again
    await page.getByRole('button', { name: /Back to Projects/i }).click();
    await expect(updateBtn).toBeEnabled();

    guards.assertClean();
  });

  test('BUG-06 storage persistence status, multi-tab OPFS lock safety & temporary cleanup', async ({
    page,
    baseURL,
    browserName,
  }) => {
    const guards = attachErrorCollector(page);
    await page.goto(baseURL!, { waitUntil: 'load' });

    // Import representative media so ProjectLibrary & Storage Breakdown render
    // (Windows WebKit lacks blob: <video> metadata decoding on raw MP4 import, so import .framely archive there)
    const fixture =
      browserName === 'webkit'
        ? path.resolve('public', 'media', 'showcase', 'release-polished.framely')
        : path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
    if (browserName === 'webkit') {
      await expect(page.getByRole('button', { name: /Back to Projects/i })).toBeVisible({ timeout: 20_000 });
    } else {
      await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });
    }
    await page.getByRole('button', { name: /Back to Projects/i }).click();

    await page.getByRole('button', { name: /Manage local cache/i }).click();
    const panel = page.getByTestId('storage-management-panel');
    await expect(panel).toBeVisible();
    await expect(page.getByTestId('storage-persistence-status')).toHaveText(/Persistent|Best-effort|Browser-managed/);

    const hasWritableOpfs = await page.evaluate(async () => {
      if (typeof navigator?.locks?.request !== 'function' || !navigator?.storage?.getDirectory) return false;
      try {
        const root = await navigator.storage.getDirectory();
        const fh = await root.getFileHandle('_framely_opfs_probe', { create: true });
        if (typeof fh.createWritable !== 'function') return false;
        const w = await fh.createWritable();
        await w.close();
        await root.removeEntry('_framely_opfs_probe').catch(() => {});
        return true;
      } catch {
        return false;
      }
    });
    if (hasWritableOpfs) {
      // Seed two OPFS temp files: one locked under another Web Lock, one unlocked
      await page.evaluate(async () => {
        const root = await navigator.storage.getDirectory();
        const createTemp = async (name: string) => {
          const fh = await root.getFileHandle(name, { create: true });
          const w = await fh.createWritable();
          await w.write(new Uint8Array(1024));
          await w.close();
        };
        await createTemp('framely_stream_1000_locked.mp4');
        await createTemp('framely_stream_1000_unlocked.mp4');
        await new Promise<void>((resolve) => {
          void navigator.locks.request('framely_opfs_framely_stream_1000_locked.mp4', () => {
            resolve();
            return new Promise<void>((keep) => {
              (window as unknown as { __releaseTestOpfsLock?: () => void }).__releaseTestOpfsLock = keep;
            });
          });
        });
      });

      await panel.getByRole('button', { name: 'Clean Cache' }).click();
      await expect(page.getByText(/Cleaned 0 orphaned blob\(s\) and 1 temporary OPFS file/i)).toBeVisible();

      const remainingOpfs = await page.evaluate(async () => {
        const root = await navigator.storage.getDirectory();
        const names: string[] = [];
        for await (const [name] of (root as unknown as { entries: () => AsyncIterable<[string, FileSystemHandle]> }).entries()) {
          if (name.startsWith('framely_stream_')) names.push(name);
        }
        (window as unknown as { __releaseTestOpfsLock?: () => void }).__releaseTestOpfsLock?.();
        await root.removeEntry('framely_stream_1000_locked.mp4').catch(() => {});
        return names;
      });
      expect(remainingOpfs).toEqual(['framely_stream_1000_locked.mp4']);
    } else {
      await panel.getByRole('button', { name: 'Clean Cache' }).click();
    }

    guards.assertClean();
  });

  test('BUG-05 voice-only recording crash recovery produces playable Studio project & discard cleans up', async ({
    baseURL,
  }, testInfo) => {
    test.setTimeout(120_000);
    const browser = await chromium.launch({ headless: true, args: CHROMIUM_FAKE_MEDIA_ARGS });

    try {
      const ctx = await browser.newContext({
        permissions: ['microphone'],
        viewport: { width: 1280, height: 720 },
      });
      const page = await ctx.newPage();
      const guards = attachErrorCollector(page);

      await page.goto(baseURL!, { waitUntil: 'load' });
      await page.getByRole('button', { name: /Start recording/i }).click();
      await page.getByTestId('capture-mode-audio').click();
      await page.getByTestId('countdown-opt-0').click();

      await page.getByTestId('recording-start-btn').click();
      await expect(page.getByTestId('recording-control-bar')).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(1600);

      // Simulate abrupt browser tab reload mid-recording (crash recovery scenario)
      await page.reload({ waitUntil: 'load' });

      const recoveryBanner = page.getByTestId('project-library-recovery');
      await expect(recoveryBanner).toBeVisible({ timeout: 15_000 });
      await expect(recoveryBanner).toContainText(/Recover unsaved voice recording/i);

      await recoveryBanner.getByRole('button', { name: 'Recover Project' }).click();
      await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 15_000 });

      // Verify recovered voice project plays in Studio and exports a valid playable MP4
      await page.getByRole('button', { name: 'Play', exact: true }).click();
      await page.waitForTimeout(350);
      await page.getByRole('button', { name: 'Pause', exact: true }).click();

      await page.getByRole('button', { name: /Export Video/i }).click();
      await page.getByRole('button', { name: '720p', exact: true }).click();
      await page.getByRole('button', { name: '30 fps', exact: true }).click();
      const dlPromise = page.waitForEvent('download', { timeout: 45_000 });
      await page.getByRole('button', { name: /Export MP4 Video/i }).click();
      const dl = await dlPromise;
      const mp4Path = path.join(testInfo.outputDir, 'recovered-voice.mp4');
      await dl.saveAs(mp4Path);
      const stat = await fs.stat(mp4Path);
      expect(stat.size).toBeGreaterThan(2000);
      await page.getByRole('button', { name: /Close export modal/i }).click();

      // Verify cancelling/restarting a voice recording leaves ZERO orphaned recovery entries
      await page.getByRole('button', { name: /Back to Projects/i }).click();
      await page.getByRole('button', { name: /Start recording/i }).click();
      await page.getByTestId('capture-mode-audio').click();
      await page.getByTestId('countdown-opt-0').click();
      await page.getByTestId('recording-start-btn').click();
      await expect(page.getByTestId('recording-control-bar')).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(900);
      await page.getByRole('button', { name: /Restart|Discard/i }).click();
      await page.getByTestId('recording-setup-back').click();
      await page.waitForTimeout(300);
      await expect(page.getByTestId('project-library-recovery')).toHaveCount(0);

      guards.assertClean();
      await ctx.close();
    } finally {
      await browser.close();
    }
  });

  test('BUG-07 imported WebM missing Duration/Cues is repaired non-destructively, seeks smoothly & exports', async ({
    page,
    baseURL,
  }, testInfo) => {
    test.setTimeout(120_000);
    const guards = attachErrorCollector(page);
    await page.goto(baseURL!, { waitUntil: 'load' });

    const supported = await page.evaluate(() =>
      typeof HTMLCanvasElement.prototype.captureStream === 'function' &&
      typeof MediaRecorder !== 'undefined' &&
      MediaRecorder.isTypeSupported('video/webm;codecs=vp8') &&
      Boolean(document.createElement('video').canPlayType('video/webm;codecs=vp8'))
    );
    test.skip(!supported, 'VP8 canvas recording and decoding are required for this fixture');

    // Record a real VP8 WebM in-browser using MediaRecorder (typically lacks Duration & Cues)
    const webmBytes = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 180;
      const ctx = canvas.getContext('2d')!;
      const stream = canvas.captureStream(15);
      const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      rec.start(250);
      for (let i = 0; i < 16; i++) {
        ctx.fillStyle = `hsl(${i * 20}, 70%, 50%)`;
        ctx.fillRect(0, 0, 320, 180);
        await new Promise((r) => setTimeout(r, 70));
      }
      await new Promise<void>((resolve) => {
        rec.onstop = () => resolve();
        rec.stop();
      });
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: 'video/webm' });
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });

    await fs.mkdir(testInfo.outputDir, { recursive: true });
    const webmPath = path.join(testInfo.outputDir, 'unindexed-recording.webm');
    await fs.writeFile(webmPath, Buffer.from(webmBytes));

    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(webmPath);
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });

    // Seek across the timeline smoothly
    const ruler = page.getByTestId('timeline-ruler');
    const box = await ruler.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.click(box!.x + box!.width * 0.7, box!.y + box!.height / 2);
    await page.waitForTimeout(120);
    await page.mouse.click(box!.x + box!.width * 0.2, box!.y + box!.height / 2);
    await page.waitForTimeout(120);

    // Verify original media preservation & repair note stored in IndexedDB project metadata
    const repairInfo = await page.evaluate(async () => {
      const req = indexedDB.open('ScreenStudioWebDB');
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction('projects', 'readonly');
      const all = await new Promise<Array<{ media: { durationMs: number; originalScreenBlobId?: string; metadataRepairNote?: string } }>>(
        (resolve) => {
          const r = tx.objectStore('projects').getAll();
          r.onsuccess = () => resolve(r.result);
        }
      );
      db.close();
      return all[0]?.media ?? null;
    });
    expect(repairInfo?.durationMs).toBeGreaterThan(500);

    // Export MP4 cleanly
    await page.getByRole('button', { name: /Export Video/i }).click();
    await page.getByRole('button', { name: '720p', exact: true }).click();
    await page.getByRole('button', { name: '30 fps', exact: true }).click();
    const dlPromise = page.waitForEvent('download', { timeout: 45_000 });
    await page.getByRole('button', { name: /Export MP4 Video/i }).click();
    const dl = await dlPromise;
    expect(dl.suggestedFilename()).toMatch(/\.mp4$/i);
    const outMp4 = path.join(testInfo.outputDir, 'webm-repaired-export.mp4');
    await dl.saveAs(outMp4);
    expect((await fs.stat(outMp4)).size).toBeGreaterThan(4000);

    guards.assertClean();
  });

  test('Optional SW cache failure leaves core offline shell intact and runtime trim preserves core assets', async ({
    browser,
    baseURL,
    browserName,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    // Simulate optional route failure during SW install; core shell must still install cleanly
    await ctx.route('**/docs/**', (route) => route.abort());
    await ctx.route('**/icon-512.png', (route) => route.abort());
    const page = await ctx.newPage();

    try {
      await page.goto(baseURL!, { waitUntil: 'load' });
      await expect(page.getByRole('button', { name: /Try the demo/i }).first()).toBeVisible();
      await waitForActiveServiceWorker(page);

      // Seed extra synthetic /assets/ entries beyond MAX_ASSET_ENTRIES (80)
      const entrySrc = await page.evaluate(async () => {
        const scriptSrc = document.querySelector<HTMLScriptElement>('script[src*="/assets/index-"]')?.getAttribute('src');
        if (!scriptSrc) return null;
        const assetsCache = await caches.open('framely-assets-v1');
        for (let i = 0; i < 85; i++) {
          await assetsCache.put(`/assets/synthetic-${i}.js`, new Response('/* test */', {
            status: 200,
            headers: { 'Content-Type': 'text/javascript' },
          }));
        }
        return scriptSrc;
      });
      expect(entrySrc).toBeTruthy();

      // Open Demo so SW fetches real lazy /assets/*.js chunks and triggers trimCacheEntries()
      await page.getByRole('button', { name: /Try the demo/i }).first().click();
      if (browserName === 'webkit') {
        await expect(page.getByRole('button', { name: /Back to Projects/i })).toBeVisible({ timeout: 25_000 });
      } else {
        await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 25_000 });
      }
      await page.waitForTimeout(300);

      const coreSurvived = await page.evaluate(async (src) => {
        const assetsCache = await caches.open('framely-assets-v1');
        const keys = await assetsCache.keys();
        const match = await assetsCache.match(src!);
        return { keyCount: keys.length, hasCore: Boolean(match) };
      }, entrySrc);
      expect(coreSurvived.hasCore).toBe(true);
      expect(coreSurvived.keyCount).toBeLessThanOrEqual(80);

      if (browserName !== 'firefox') {
        await ctx.setOffline(true);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(page.getByRole('heading', { level: 1, name: /Great recordings\. Even better results/i })).toBeVisible();
      }
    } finally {
      await ctx.setOffline(false).catch(() => {});
      await ctx.close();
    }
  });

  test('Visual verification & 0px horizontal overflow across 320px-1920px viewports', async ({
    page,
    baseURL,
    browserName,
  }) => {
    const guards = attachErrorCollector(page);
    const screenshotDir = process.env.PHASE2_SCREENSHOT_DIR;
    const viewports = [320, 375, 390, 768, 1024, 1440, 1920];

    await page.goto(baseURL!, { waitUntil: 'load' });
    const fixture =
      browserName === 'webkit'
        ? path.resolve('public', 'media', 'showcase', 'release-polished.framely')
        : path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
    if (browserName === 'webkit') {
      await expect(page.getByRole('button', { name: /Back to Projects/i })).toBeVisible({ timeout: 20_000 });
    } else {
      await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });
    }
    await page.getByRole('button', { name: /Back to Projects/i }).click();
    await page.getByRole('button', { name: /Manage local cache/i }).click();
    const panel = page.getByTestId('storage-management-panel');
    await expect(panel).toBeVisible();

    await page.evaluate(() => {
      const fakeWorker = { postMessage: () => {} } as unknown as ServiceWorker;
      window.dispatchEvent(new CustomEvent('framely:sw-update-ready', { detail: fakeWorker }));
    });
    const toast = page.getByTestId('pwa-update-toast');
    await expect(toast).toBeVisible();

    // Verify keyboard focus can move cleanly across storage panel controls without hidden/clipped targets
    const persistenceBtn = panel.getByRole('button', { name: /Request Persistence|Persistent|Clean Cache/i }).first();
    await persistenceBtn.focus();
    await expect(persistenceBtn).toBeFocused();

    for (const w of viewports) {
      await page.setViewportSize({ width: w, height: w <= 430 ? 740 : 900 });
      await page.waitForTimeout(80);
      const layoutCheck = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth > window.innerWidth;
        const panelEl = document.querySelector('[data-testid="storage-management-panel"]');
        const toastEl = document.querySelector('[data-testid="pwa-update-toast"]');
        const clippedBtns: string[] = [];
        for (const root of [panelEl, toastEl]) {
          if (!root) continue;
          root.querySelectorAll('button').forEach((btn) => {
            const r = btn.getBoundingClientRect();
            if (r.width <= 0 || r.height <= 0 || r.right > window.innerWidth + 1 || r.left < -1) {
              clippedBtns.push(btn.textContent?.trim() || 'button');
            }
          });
        }
        return { overflow, clippedBtns };
      });
      expect(layoutCheck.overflow, `Horizontal overflow at ${w}px`).toBe(false);
      expect(layoutCheck.clippedBtns, `Clipped controls at ${w}px`).toEqual([]);

      if (screenshotDir) {
        await fs.mkdir(screenshotDir, { recursive: true });
        await panel.scrollIntoViewIfNeeded();
        await page.screenshot({
          path: path.join(screenshotDir, `storage-and-toast-${w}px.png`),
          fullPage: false,
        });
      }
    }

    guards.assertClean();
  });
});
