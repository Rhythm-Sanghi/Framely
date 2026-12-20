import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, expect, test, type Page } from '@playwright/test';

function attachRuntimeGuards(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  return {
    assertClean: () => {
      expect(pageErrors, `Uncaught page errors: ${pageErrors.join(' | ')}`).toEqual([]);
      expect(consoleErrors, `Console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
    },
  };
}

async function openDemoInEditor(page: Page, check?: 'controls' | 'decoded frames') {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the demo/i }).first().click();
  await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 30_000 });
  if (check && page.context().browser()?.browserType().name() === 'webkit') {
    const unavailable = page.getByTestId('preview-error-overlay')
      .filter({ hasText: /cannot decode this video format or local object-URL stream/i });
    await expect(page.locator('canvas[data-media-ready="true"]').first().or(unavailable)).toBeVisible();
    if (await unavailable.isVisible()) {
      // A disclosure alone cannot establish the cause. Decode a known-good MP4
      // outside the app before classifying a local media limitation.
      const localDecode = await page.evaluate(async () => {
        const response = await fetch('/media/showcase/campaign/feature-manual-zoom-cursor.mp4');
        if (!response.ok) throw new Error('Missing control video');
        const url = URL.createObjectURL(await response.blob());
        const video = document.createElement('video');
        try {
          return await new Promise<boolean>((resolve) => {
            video.onloadeddata = () => resolve(true);
            video.onerror = () => resolve(false);
            video.src = url;
          });
        } finally {
          video.removeAttribute('src');
          video.load();
          URL.revokeObjectURL(url);
        }
      });
      expect(localDecode, 'local MP4 control should also fail when reporting a codec limitation').toBe(false);
      test.skip(check === 'decoded frames', 'This engine cannot decode local MP4 object URLs');
      return;
    }
  }
  await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 25_000 });
}

async function openAudioFixtureInEditor(page: Page) {
  await page.goto('/');
  const fixture = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
  await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
  await expect(page.getByRole('button', { name: 'Export Video' })).toBeVisible();
  await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible();
}

test.describe('Framely V4.0 Real-Browser E2E & Stress Suite', () => {
  test('Test 1: Landing page renders cleanly with zero console errors or horizontal overflow', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');

    await expect(page.locator('header').getByRole('img', { name: 'Framely' })).toBeVisible();
    const recordAction = page.getByRole('button', { name: 'Start recording', exact: true });
    if (
      await page.evaluate(
        () =>
          typeof navigator.mediaDevices?.getDisplayMedia === 'function' &&
          typeof MediaRecorder !== 'undefined' &&
          window.isSecureContext
      )
    ) {
      await expect(recordAction).toBeVisible();
    } else {
      await expect(recordAction).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Import video', exact: true }).first()).toBeVisible();
    }
    await expect(page.getByRole('button', { name: /Try the demo/i }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'From capture to creation.' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Features' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Your footage\. Your device\./i })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflow).toBe(false);

    guards.assertClean();
  });

  test('Test 2: Interactive demo launches Editor, renders non-blank canvas, plays and scrubs cleanly', async ({
    page,
    browserName,
  }) => {
    const guards = attachRuntimeGuards(page);
    if (browserName === 'webkit') {
      await page.goto('/');
      await page.getByRole('button', { name: 'Try the demo', exact: true }).click();
      const playable = page.locator('canvas[data-media-ready="true"]').first();
      const unsupportedCodec = page.getByTestId('preview-error-overlay')
        .filter({ hasText: 'This browser cannot decode this video format or local object-URL stream.' });
      await expect(playable.or(unsupportedCodec)).toBeVisible({ timeout: 30_000 });
      if (await unsupportedCodec.isVisible()) {
        await page.getByRole('button', { name: 'Back to Projects', exact: true }).click();
        await expect(page.getByRole('button', { name: 'Try the demo', exact: true })).toBeVisible();
        guards.assertClean();
        return;
      }
    } else {
      await openDemoInEditor(page);
    }

    const canvas = page.locator('canvas').first();
    await expect(canvas).toBeVisible();

    const canvasCheck = await page.evaluate(() => {
      const el = document.querySelector('canvas');
      if (!el) return { ok: false, reason: 'missing canvas' };
      const ctx = el.getContext('2d');
      if (!ctx || el.width === 0 || el.height === 0) {
        return { ok: false, reason: `invalid dims ${el.width}x${el.height}` };
      }
      const data = ctx.getImageData(0, 0, Math.min(200, el.width), Math.min(200, el.height)).data;
      const firstR = data[0];
      const firstG = data[1];
      const firstB = data[2];
      let distinct = false;
      for (let i = 0; i < data.length; i += 16) {
        if (data[i] !== firstR || data[i + 1] !== firstG || data[i + 2] !== firstB) {
          distinct = true;
          break;
        }
      }
      return { ok: distinct, width: el.width, height: el.height, distinct };
    });

    expect(canvasCheck.ok, JSON.stringify(canvasCheck)).toBe(true);

    // Scrubbing a paused preview must decode a different source frame.
    await expect(canvas).toHaveAttribute('aria-busy', 'false');
    const frameBeforeSeek = await canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL());
    await page.getByTestId('timeline-ruler').click();
    await expect(canvas).toHaveAttribute('aria-busy', 'false');
    await expect.poll(() => canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL()))
      .not.toBe(frameBeforeSeek);

    // Play briefly & pause via Space shortcut
    await page.keyboard.press('Space');
    await page.waitForTimeout(350);
    await page.keyboard.press('Space');

    // Toggle collapsible Inspector panel
    const splitBtn = page.getByRole('button', { name: /Split/i });
    await expect(splitBtn).toBeVisible();
    await page.getByRole('button', { name: 'Collapse Inspector Panel' }).click();
    await expect(page.getByRole('button', { name: 'Expand Inspector Panel' })).toBeVisible();
    await page.getByRole('button', { name: 'Expand Inspector Panel' }).click();

    const zoom = page.getByRole('button', { name: /^Zoom at/ }).first();
    await zoom.press('Enter');
    await expect(page.getByTestId('zoom-target-reticle')).toBeVisible();
    const magnification = page.getByRole('slider', { name: 'Magnification' });
    const previousScale = Number(await magnification.inputValue());
    await magnification.press('ArrowLeft');
    const nextScale = Number(await magnification.inputValue());
    expect(nextScale).toBeLessThan(previousScale);
    expect(nextScale).toBeGreaterThanOrEqual(previousScale - 0.11);

    guards.assertClean();
  });

  test('Test 3: Magic Polish, split (S), chapter (M), retention progress bar toggle, and Undo', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await openDemoInEditor(page);

    // Trigger Magic Polish
    await page.getByRole('button', { name: /Magic Polish/i }).click();
    await expect(page.getByText(/Magic Polish:/i)).toBeVisible({ timeout: 25_000 });

    // Scrub to ~1.5s on the ruler so Split has valid interior position
    const ruler = page.getByTestId('timeline-ruler');
    const box = await ruler.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      await page.mouse.click(box.x + Math.min(180, box.width * 0.3), box.y + box.height / 2);
    }

    // Split clip with S and add Chapter with M
    await page.keyboard.press('s');
    await page.keyboard.press('m');
    await expect(page.getByText('Clip 2', { exact: true })).toBeVisible();

    // Toggle Retention Progress Bar inside Mask -> Retention & Chapters
    await page.getByRole('button', { name: 'Overlays', exact: true }).click();
    await page.getByRole('button', { name: 'Retention & Chapters' }).click();
    const progressCheckbox = page.getByLabel('Show Progress Bar');
    await progressCheckbox.check();
    await expect(progressCheckbox).toBeChecked();

    // Undo (Control+z)
    await page.keyboard.press('Control+z');
    await expect(progressCheckbox).not.toBeChecked();

    guards.assertClean();
  });

  test('Test 4: PNG Frame, Animated GIF, and Video export download valid non-empty files', async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const guards = attachRuntimeGuards(page);
    await openDemoInEditor(page);

    await page.getByRole('button', { name: /Export Video/i }).click();
    await expect(page.getByRole('heading', { name: 'Export Video' })).toBeVisible();

    // 1. PNG Frame Capture
    const pngDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /PNG Frame/i }).click();
    const pngDownload = await pngDownloadPromise;
    expect(pngDownload.suggestedFilename()).toMatch(/\.png$/i);
    const pngPath = await pngDownload.path();
    expect(pngPath).toBeTruthy();
    const pngStat = await fs.stat(pngPath!);
    expect(pngStat.size).toBeGreaterThan(2000);

    // 2. GIF Export (480px width for snappy E2E turnaround)
    await page.getByRole('button', { name: 'GIF', exact: true }).click();
    await page.getByRole('button', { name: '480px', exact: true }).click();
    const gifDownloadPromise = page.waitForEvent('download', { timeout: 120_000 });
    await page.getByRole('button', { name: /Export Animated GIF/i }).click();
    const gifDownload = await gifDownloadPromise;
    expect(gifDownload.suggestedFilename()).toMatch(/\.gif$/i);
    const gifPath = await gifDownload.path();
    expect(gifPath).toBeTruthy();
    const gifStat = await fs.stat(gifPath!);
    expect(gifStat.size).toBeGreaterThan(2000);

    // Return to chooser
    await page.getByRole('button', { name: 'New Export' }).click();

    // 3. Video Export (720p 30fps MP4 or WebM fallback)
    await page.getByRole('button', { name: 'MP4 Video' }).click();
    await page.getByRole('button', { name: '720p', exact: true }).click();
    await page.getByRole('button', { name: '30 fps', exact: true }).click();
    const videoDownloadPromise = page.waitForEvent('download', { timeout: 140_000 });
    await page.getByRole('button', { name: /Export MP4 Video/i }).click();
    const videoDownload = await videoDownloadPromise;
    expect(videoDownload.suggestedFilename()).toMatch(/\.(mp4|webm)$/i);
    const videoPath = await videoDownload.path();
    expect(videoPath).toBeTruthy();
    const videoStat = await fs.stat(videoPath!);
    expect(videoStat.size).toBeGreaterThan(4000);

    guards.assertClean();
  });

  test('Test 5: Static release assets (extension ZIP, PWA manifest, offline SW) return HTTP 200', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);

    const zipRes = await page.request.get('/downloads/cursor-companion-extension.zip');
    expect(zipRes.status()).toBe(200);
    const zipBytes = await zipRes.body();
    expect(zipBytes.byteLength).toBeGreaterThan(1000);
    expect(zipBytes.subarray(0, 2).toString('utf8')).toBe('PK');

    const manifestRes = await page.request.get('/manifest.webmanifest');
    expect(manifestRes.status()).toBe(200);
    const manifestJson = await manifestRes.json();
    expect(manifestJson.name).toContain('Framely');

    const swRes = await page.request.get('/sw.js');
    expect(swRes.status()).toBe(200);
    const swText = await swRes.text();
    expect(swText).toContain('framely-shell-');

    guards.assertClean();
  });

  test('Test 6: Pitch-safe WSOLA speed ramp (1.5x) & multi-cut MP4 export complete cleanly', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await openAudioFixtureInEditor(page);

    const ruler = page.getByTestId('timeline-ruler');
    const box = await ruler.boundingBox();
    expect(box).not.toBeNull();

    // Split demo clip into 3 pieces (at ~2s and ~5s)
    await page.mouse.click(box!.x + box!.width * 0.25, box!.y + box!.height / 2);
    await page.keyboard.press('s');
    await expect(page.getByText('Clip 2', { exact: true })).toBeVisible();

    await page.mouse.click(box!.x + box!.width * 0.65, box!.y + box!.height / 2);
    await page.keyboard.press('s');
    await expect(page.getByText('Clip 3', { exact: true })).toBeVisible();

    // Set Clip 2 to 1.5x speed (responsive More menu below 1320px, inline control at >= 1320px)
    await page.getByText('Clip 2', { exact: true }).click();
    await page.getByTestId('timeline-more-btn').click();
    await page.getByRole('menuitem', { name: /Clip speed 1\.5/i }).click();

    // Verify inline speed selector reflects 1.5x at wider desktop layout (>= 1320px toolbar threshold)
    await page.setViewportSize({ width: 1440, height: 900 });
    const speedSelect = page.getByTitle('Playback speed for selected clip');
    await expect(speedSelect).toBeVisible();
    await expect(speedSelect).toHaveValue('1.5');
    await page.setViewportSize({ width: 1280, height: 720 });

    // Delete Clip 3 slice cleanly
    await page.getByText('Clip 3', { exact: true }).click();
    await page.getByTestId('delete-selected-btn').click();
    await expect(page.getByText('Clip 3', { exact: true })).toBeHidden();

    // Export 720p 30fps Standard video (verifying WSOLA audio + cut fades + audio-aware VBR size estimate)
    await page.getByRole('button', { name: /Export Video/i }).click();
    await page.getByRole('button', { name: '720p', exact: true }).click();
    await page.getByRole('button', { name: '30 fps', exact: true }).click();
    await page.getByRole('button', { name: 'Standard', exact: true }).click();

    await expect(page.getByText(/Approximate size range \(MP4 VBR\)/i)).toBeVisible();
    await expect(page.getByText(/Depends on scene motion and encoder rate control/i)).toBeVisible();
    const estimateEl = page.getByTestId('export-size-estimate');
    await expect(estimateEl).toBeVisible();

    const parseRangeBytes = (text: string): [number, number] => {
      const m = text.match(/~([\d.]+)\s*(B|KB|MB|GB)\s*[–-]\s*([\d.]+)\s*(B|KB|MB|GB)/i);
      if (!m) throw new Error(`Unexpected size estimate format: ${text}`);
      const mult = (u: string) =>
        u.toUpperCase() === 'GB' ? 1024 ** 3 : u.toUpperCase() === 'MB' ? 1024 ** 2 : u.toUpperCase() === 'KB' ? 1024 : 1;
      return [Number(m[1]) * mult(m[2]), Number(m[3]) * mult(m[4])];
    };

    const [stdLow, stdHigh] = parseRangeBytes(await estimateEl.innerText());
    expect(Number.isFinite(stdLow) && stdLow > 0).toBe(true);
    expect(Number.isFinite(stdHigh) && stdHigh >= stdLow).toBe(true);

    // Changing export settings must update the estimate range meaningfully
    await page.getByRole('button', { name: 'Maximum', exact: true }).click();
    const [maxLow, maxHigh] = parseRangeBytes(await estimateEl.innerText());
    expect(Number.isFinite(maxLow) && maxLow > 0 && maxHigh >= maxLow).toBe(true);
    expect(maxHigh).toBeGreaterThan(stdHigh);

    await page.getByRole('button', { name: 'Standard', exact: true }).click();
    const [restoredLow, restoredHigh] = parseRangeBytes(await estimateEl.innerText());
    expect(restoredLow).toBe(stdLow);
    expect(restoredHigh).toBe(stdHigh);

    const downloadPromise = page.waitForEvent('download', { timeout: 90_000 });
    await page.getByRole('button', { name: /Export MP4 Video/i }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.(mp4|webm)$/i);
    const outPath = await download.path();
    expect(outPath).toBeTruthy();
    const stat = await fs.stat(outPath!);
    expect(stat.size).toBeGreaterThan(4000);

    guards.assertClean();
  });

  test('Test 7: Direct on-canvas Privacy Blur drag & 1-step Ctrl+Z Undo integrity', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await openDemoInEditor(page);

    // Add a Privacy Blur overlay at current playhead (t=0)
    await page.getByRole('button', { name: 'Overlays', exact: true }).click();
    await page.getByRole('button', { name: /Privacy Blur/i }).click();

    const overlayHandle = page.locator('[data-testid^="canvas-annotation-"]').first();
    await expect(overlayHandle).toBeVisible();

    const boxBefore = await overlayHandle.boundingBox();
    expect(boxBefore).not.toBeNull();

    // Drag overlay directly on the Preview Canvas by (+90px, +55px)
    const startX = boxBefore!.x + boxBefore!.width / 2;
    const startY = boxBefore!.y + boxBefore!.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 90, startY + 55, { steps: 8 });
    await page.mouse.up();

    const boxAfterDrag = await overlayHandle.boundingBox();
    expect(boxAfterDrag).not.toBeNull();
    expect(Math.abs(boxAfterDrag!.x - boxBefore!.x)).toBeGreaterThan(35);
    expect(Math.abs(boxAfterDrag!.y - boxBefore!.y)).toBeGreaterThan(20);

    // Hit Ctrl+Z once and verify entire drag reverts cleanly
    await page.keyboard.press('Control+z');
    const boxReverted = await overlayHandle.boundingBox();
    expect(boxReverted).not.toBeNull();
    expect(Math.abs(boxReverted!.x - boxBefore!.x)).toBeLessThan(4);
    expect(Math.abs(boxReverted!.y - boxBefore!.y)).toBeLessThan(4);

    guards.assertClean();
  });

  test('Test 8: Crash recovery banner, Diagnostics modal, and .framely archive round-trip', async ({
    page,
  }, testInfo) => {
    const guards = attachRuntimeGuards(page);
    await openDemoInEditor(page);

    // Add chapter marker & export .framely portable archive
    await page.keyboard.press('m');
    const archivePromise = page.waitForEvent('download', { timeout: 30_000 });
    await page.getByRole('button', { name: '.framely', exact: true }).click();
    const archiveDownload = await archivePromise;
    expect(archiveDownload.suggestedFilename()).toMatch(/\.framely$/i);
    const archivePath = path.join(testInfo.outputDir, archiveDownload.suggestedFilename());
    await archiveDownload.saveAs(archivePath);
    const archiveStat = await fs.stat(archivePath);
    expect(archiveStat.size).toBeGreaterThan(10_000);

    // Return to LandingPage & verify Engine Diagnostics modal works cleanly
    await page.getByTitle('Back to Projects').click();
    await page.getByRole('button', { name: 'Resources', exact: true }).click();
    await expect(page.getByRole('button', { name: /Engine Status/i })).toBeVisible();
    await page.getByRole('button', { name: /Engine Status/i }).click();
    await expect(page.getByText('Local Engine Diagnostics')).toBeVisible();
    await expect(page.getByText('WebCodecs H.264 (1080p60 MP4)')).toBeVisible();
    await page.getByLabel('Close diagnostics').click();

    // Seed an orphaned chunk in Dexie IndexedDB and reload to verify Crash Recovery banner
    await page.evaluate(async () => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('recordingChunks', 'readwrite');
          tx.objectStore('recordingChunks').add({
            sessionId: 'rec_crash_test',
            track: 'screen',
            index: 0,
            blob: new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], { type: 'video/webm' }),
            timestamp: Date.now(),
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
    await expect(page.getByText('Recover Unsaved Recording')).toBeVisible();
    await page.getByRole('button', { name: 'Discard', exact: true }).click();
    await page.getByRole('button', { name: 'Discard recording', exact: true }).click();
    await expect(page.getByText('Recover Unsaved Recording')).toBeHidden();

    // Re-import the .framely archive via hidden file input & confirm chapters + canvas restore
    await page.locator('input[type="file"]').setInputFiles(archivePath);
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Overlays', exact: true }).click();
    await page.getByRole('button', { name: 'Retention & Chapters' }).click();
    await expect(page.locator('input[value="Section 1"]')).toBeVisible();

    guards.assertClean();
  });

  test('Test 9: Landing feature navigation & Studio Looks with 1-step Undo', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await page.goto('/');

    await page.getByRole('link', { name: 'Features', exact: true }).press('Enter');
    await expect(page).toHaveURL(/#features$/);
    const gallery = page.getByRole('region', { name: 'Features' });
    await expect(gallery.locator('article')).toHaveCount(4);
    const zoom = gallery.getByRole('button', { name: /Play Zoomed cursor/ });
    await zoom.focus();
    await page.keyboard.press('Tab');
    await expect(gallery.getByRole('button', { name: /Play Correcting/ })).toBeFocused();

    await openDemoInEditor(page);
    for (const lookId of ['product-demo', 'tutorial', 'minimal', 'original']) {
      await expect(page.getByTestId(`look-card-${lookId}`)).toBeVisible();
    }
    await page.getByText('Classic Looks', { exact: true }).click();
    for (const lookId of [
      'original',
      'porcelain',
      'obsidian',
      'periwinkle',
      'graphite',
      'sandstone',
      'glacier',
      'midnight',
      'aurora',
      'espresso',
    ]) {
      await expect(page.getByTestId(`look-card-${lookId}`)).toBeVisible();
    }

    // Applying a framing Look preserves the output ratio.
    await page.getByTestId('look-card-product-demo').click();
    await expect(page.getByTestId('applied-look-badge')).toHaveText('Applied');
    const stillHorizontalAfterLook = await page.evaluate(() => {
      const c = document.querySelector('canvas');
      return Boolean(c && c.width > c.height);
    });
    expect(stillHorizontalAfterLook).toBe(true);

    // Switch output format explicitly to 9:16 via EditorToolbar, then Ctrl+Z reverts in 1 step
    await page.getByRole('group', { name: 'Output aspect ratio' }).getByRole('button', { name: '9:16', exact: true }).click();
    const isVerticalAfterFormat = await page.evaluate(() => {
      const c = document.querySelector('canvas');
      return Boolean(c && c.height > c.width);
    });
    expect(isVerticalAfterFormat).toBe(true);

    await page.keyboard.press('Control+z');
    const revertedToHorizontal = await page.evaluate(() => {
      const c = document.querySelector('canvas');
      return Boolean(c && c.width > c.height);
    });
    expect(revertedToHorizontal).toBe(true);

    guards.assertClean();
  });

  test('Test 10: URL-hash preset share round-trip & pre-filled GitHub issue link', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await openDemoInEditor(page, 'controls');

    // Apply Periwinkle look & generate shareable #preset=v1 link inside Brand tab
    await page.getByText('Classic Looks', { exact: true }).click();
    await page.getByTestId('look-card-periwinkle').click();
    await page.getByRole('button', { name: 'Brand' }).click();
    await page.getByRole('button', { name: /Copy Shareable Preset Link/i }).click();

    const shareInput = page.getByLabel('Shareable preset URL');
    await expect(shareInput).toBeVisible();
    const shareUrl = await shareInput.inputValue();
    expect(shareUrl).toContain('#preset=v1.');

    // Cold-open the shared hash URL in a fresh page navigation and verify automatic preset staging
    await page.goto('about:blank');
    await page.goto(shareUrl);
    await expect(page.getByText(/Shared Look staged:/i)).toBeVisible({ timeout: 15_000 });

    // Open Engine Status modal & verify pre-filled GitHub Bug Report URL inside modal
    await page.getByRole('button', { name: 'Resources', exact: true }).click();
    await page.getByRole('button', { name: /Engine Status/i }).click();
    const diagnostics = page.getByRole('dialog', { name: 'Local Engine Diagnostics' });
    await expect(diagnostics.getByText('WebCodecs H.264 (1080p60 MP4)', { exact: true })).toBeVisible();
    const bugLink = diagnostics.getByRole('link', { name: /Report Bug/i });
    await expect(bugLink).toBeVisible();
    const href = await bugLink.getAttribute('href');
    expect(href).toContain('/issues/new');
    expect(href).toContain('Framely');
    expect(href).toContain('WebCodecs');
    await page.getByLabel('Close diagnostics').click();

    guards.assertClean();
  });

  test('Test 11: Desktop Cursor Bridge WebSocket pairing, rejection, telemetry guard, cleanup & companion ZIPs HTTP 200', async ({
    page,
    baseURL,
  }) => {
    const guards = attachRuntimeGuards(page);

    // Verify both companion ZIPs return HTTP 200 with PK header
    for (const zipUrl of ['/downloads/framely-desktop-bridge.zip', '/downloads/cursor-companion-extension.zip']) {
      const zipRes = await page.request.get(zipUrl);
      expect(zipRes.status()).toBe(200);
      const zipBuf = await zipRes.body();
      expect(zipBuf.byteLength).toBeGreaterThan(1000);
      expect(zipBuf.subarray(0, 2).toString('utf8')).toBe('PK');
    }

    const browser = await chromium.launch({
      headless: true,
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        '--enable-usermedia-screen-capturing',
        '--allow-http-screen-capture',
        '--auto-select-desktop-capture-source=Entire screen',
        '--disable-features=MediaCaptureBlockInsecureOrigins',
      ],
    });

    try {
      const ctx = await browser.newContext({
        permissions: ['camera', 'microphone'],
        viewport: { width: 1366, height: 768 },
      });
      const bPage = await ctx.newPage();
      const bGuards = attachRuntimeGuards(bPage);

      const VALID_TOKEN = 'ABCD-1234';
      const receivedPairRequests: Array<{ token?: string; keyboardOptIn?: boolean }> = [];
      const receivedCaptureCommands: Array<{ type?: string; keyboardOptIn?: boolean }> = [];
      let activeWs: { send: (data: string) => void; close: () => void } | null = null;
      let isPaired = false;

      // Mock localhost ws://127.0.0.1:48123 following the real v2.1.1 framely_bridge.py protocol
      await bPage.routeWebSocket('ws://127.0.0.1:48123', (ws) => {
        activeWs = ws;
        isPaired = false;
        ws.onMessage((msg) => {
          try {
            const parsed = JSON.parse(String(msg)) as {
              type?: string;
              token?: string;
              keyboardOptIn?: boolean;
            };
            if (parsed.type === 'PING') {
              ws.send(
                JSON.stringify({
                  type: 'HELLO',
                  version: '2.1.1',
                  platform: 'Windows',
                  authRequired: true,
                  paired: isPaired,
                  shortcutsCliEnabled: true,
                })
              );
              // Unsolicited pre-pairing telemetry must never be accepted
              ws.send(
                JSON.stringify({
                  type: 'TELEMETRY',
                  cursorEvents: [{ t: 10, x: 0.11, y: 0.11, type: 'click', cursorStyle: 'pointer' }],
                  keyEvents: [{ t: 15, keys: ['Ctrl', 'X'], durationMs: 400 }],
                })
              );
            } else if (parsed.type === 'PAIR') {
              receivedPairRequests.push({ token: parsed.token, keyboardOptIn: parsed.keyboardOptIn });
              if (parsed.token === VALID_TOKEN) {
                isPaired = true;
                ws.send(
                  JSON.stringify({
                    type: 'PAIRED',
                    version: '2.1.1',
                    screenWidth: 2560,
                    screenHeight: 1440,
                    platform: 'Windows',
                    cursorOnly: !parsed.keyboardOptIn,
                    leaseExpiresInSec: 1800,
                  })
                );
              } else {
                isPaired = false;
                ws.send(
                  JSON.stringify({
                    type: 'AUTH_ERROR',
                    code: 'INVALID_OR_EXPIRED_TOKEN',
                    error: 'Invalid pairing code.',
                  })
                );
                // Telemetry emitted after rejected pairing must also be ignored
                ws.send(
                  JSON.stringify({
                    type: 'TELEMETRY',
                    cursorEvents: [{ t: 25, x: 0.22, y: 0.22, type: 'click', cursorStyle: 'pointer' }],
                    keyEvents: [{ t: 30, keys: ['Ctrl', 'Y'], durationMs: 400 }],
                  })
                );
              }
            } else if (parsed.type === 'START_CAPTURE') {
              receivedCaptureCommands.push({ type: 'START_CAPTURE', keyboardOptIn: parsed.keyboardOptIn });
              if (!isPaired) {
                ws.send(
                  JSON.stringify({
                    type: 'AUTH_ERROR',
                    code: 'PAIRING_REQUIRED',
                    error: 'Session not paired.',
                  })
                );
                return;
              }
              ws.send(
                JSON.stringify({
                  type: 'TELEMETRY',
                  cursorEvents: [{ t: 120, x: 0.42, y: 0.56, type: 'click', cursorStyle: 'pointer' }],
                  keyEvents: parsed.keyboardOptIn ? [{ t: 240, keys: ['Ctrl', 'K'], durationMs: 1200 }] : [],
                })
              );
            } else if (parsed.type === 'STOP_CAPTURE') {
              receivedCaptureCommands.push({ type: 'STOP_CAPTURE' });
              if (!isPaired) {
                ws.send(
                  JSON.stringify({
                    type: 'AUTH_ERROR',
                    code: 'PAIRING_REQUIRED',
                    error: 'Session not paired.',
                  })
                );
                return;
              }
              isPaired = false;
              ws.send(
                JSON.stringify({
                  type: 'TELEMETRY',
                  cursorEvents: [{ t: 320, x: 0.61, y: 0.48, type: 'move', cursorStyle: 'default' }],
                  keyEvents: [],
                })
              );
              ws.send(
                JSON.stringify({
                  type: 'AUTHORIZATION_REVOKED',
                  reason: 'Capture stopped; pairing rotated for next session.',
                })
              );
            }
          } catch {
            // Ignore
          }
        });
      });

      await bPage.goto(baseURL!);
      await bPage.getByRole('button', { name: 'Studio tools and companion options' }).click();
      await bPage.getByRole('menuitem', { name: 'Cursor tracking extension' }).click();
      await bPage.getByRole('button', { name: 'Desktop Cursor Bridge', exact: true }).click();

      // 1. Invalid pairing code must not establish an authorized session
      const codeInput = bPage.locator('#bridge-pairing-code');
      await codeInput.fill('BAD0-0000');
      await bPage.getByRole('button', { name: 'Pair & Connect', exact: true }).click();
      await expect(bPage.getByRole('dialog').getByText('Invalid pairing code.')).toBeVisible();
      await expect(bPage.getByRole('button', { name: 'Pair & Connect', exact: true })).toBeVisible();
      await expect(bPage.getByRole('button', { name: /Paired ·/i })).toHaveCount(0);
      expect(receivedPairRequests[0]?.token).toBe('BAD0-0000');

      // 2. Recording while unpaired must NOT accept unsolicited TELEMETRY from the socket
      await bPage.getByLabel('Close cursor companions').click();
      await bPage.getByRole('button', { name: /Start Recording/i }).first().click();
      await expect(bPage.getByText('Desktop Bridge Paired', { exact: true })).toHaveCount(0);

      await bPage.getByRole('button', { name: /Select Screen & Record/i }).click();
      await bPage.getByRole('button', { name: /Stop & Edit/i }).waitFor({ state: 'visible', timeout: 25_000 });
      // Inject unsolicited telemetry while unpaired during an active recording
      activeWs?.send(
        JSON.stringify({
          type: 'TELEMETRY',
          cursorEvents: [{ t: 99, x: 0.99, y: 0.99, type: 'click', cursorStyle: 'pointer' }],
          keyEvents: [{ t: 105, keys: ['Ctrl', 'Z'], durationMs: 300 }],
        })
      );
      await bPage.waitForTimeout(400);
      await bPage.getByRole('button', { name: /Stop & Edit/i }).click();
      await expect(bPage.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });

      const unpairedTelemetry = await bPage.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const req = indexedDB.open('ScreenStudioWebDB');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => resolve(req.result);
        });
        const all = await new Promise<{ telemetry?: { source?: string; cursorEvents?: unknown[]; keyEvents?: unknown[] } }[]>((resolve) => {
          const req = db.transaction('projects', 'readonly').objectStore('projects').getAll();
          req.onsuccess = () => resolve(req.result);
        });
        db.close();
        return all[all.length - 1]?.telemetry ?? null;
      });
      expect(unpairedTelemetry?.source).not.toBe('desktop-bridge');
      expect(unpairedTelemetry?.cursorEvents ?? []).toEqual([]);
      expect(unpairedTelemetry?.keyEvents ?? []).toEqual([]);

      // 3. Cursor-only pairing rejects spoofed keyboard telemetry while preserving cursor events
      await bPage.getByRole('button', { name: 'Back to Projects' }).click();
      await bPage.getByRole('button', { name: 'Studio tools and companion options' }).click();
      await bPage.getByRole('menuitem', { name: 'Cursor tracking extension' }).click();
      await bPage.getByRole('button', { name: 'Desktop Cursor Bridge', exact: true }).click();
      await bPage.locator('#bridge-pairing-code').fill('abcd-1234');
      await bPage.getByRole('button', { name: 'Pair & Connect', exact: true }).click();
      await expect(bPage.getByRole('button', { name: /Paired · 2560x1440/i })).toBeVisible();
      await bPage.getByLabel('Close cursor companions').click();

      await bPage.getByRole('button', { name: /Start Recording/i }).first().click();
      await expect(bPage.getByText('Desktop Bridge Paired', { exact: true })).toBeVisible();
      await bPage.getByRole('button', { name: /Select Screen & Record/i }).click();
      await bPage.getByRole('button', { name: /Stop & Edit/i }).waitFor({ state: 'visible', timeout: 25_000 });
      // Emit keyboard events over socket even though session is cursor-only
      activeWs?.send(
        JSON.stringify({
          type: 'TELEMETRY',
          cursorEvents: [{ t: 150, x: 0.5, y: 0.5, type: 'click', cursorStyle: 'pointer' }],
          keyEvents: [{ t: 160, keys: ['Ctrl', 'A'], durationMs: 500 }],
        })
      );
      await bPage.waitForTimeout(400);
      await bPage.getByRole('button', { name: /Stop & Edit/i }).click();
      await expect(bPage.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });

      const cursorOnlyTelemetry = await bPage.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const req = indexedDB.open('ScreenStudioWebDB');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => resolve(req.result);
        });
        const all = await new Promise<{ telemetry?: { source?: string; cursorEvents?: { x: number }[]; keyEvents?: { keys: string[] }[] } }[]>((resolve) => {
          const req = db.transaction('projects', 'readonly').objectStore('projects').getAll();
          req.onsuccess = () => resolve(req.result);
        });
        db.close();
        return all[all.length - 1]?.telemetry ?? null;
      });
      expect(cursorOnlyTelemetry?.source).toBe('desktop-bridge');
      expect((cursorOnlyTelemetry?.cursorEvents ?? []).length).toBeGreaterThanOrEqual(2);
      expect(cursorOnlyTelemetry?.keyEvents ?? []).toEqual([]);

      // 4. Valid pairing code + explicit shortcut opt-in establishes authorized session & receives telemetry
      await bPage.getByRole('button', { name: 'Back to Projects' }).click();
      await bPage.getByRole('button', { name: 'Studio tools and companion options' }).click();
      await bPage.getByRole('menuitem', { name: 'Cursor tracking extension' }).click();
      await bPage.getByRole('button', { name: 'Desktop Cursor Bridge', exact: true }).click();
      const shortcutToggle = bPage.getByLabel(/Enable allowlisted shortcut overlays/i);
      await shortcutToggle.check();
      await bPage.locator('#bridge-pairing-code').fill('abcd-1234');
      await bPage.getByRole('button', { name: 'Pair & Connect', exact: true }).click();
      await expect(bPage.getByRole('button', { name: /Paired · 2560x1440/i })).toBeVisible();
      expect(receivedPairRequests.some((r) => r.token === 'ABCD-1234' && r.keyboardOptIn === true)).toBe(true);
      await bPage.getByLabel('Close cursor companions').click();

      await bPage.getByRole('button', { name: /Start Recording/i }).first().click();
      await expect(bPage.getByText('Desktop Bridge Paired', { exact: true })).toBeVisible();

      await bPage.getByRole('button', { name: /Select Screen & Record/i }).click();
      await bPage.getByRole('button', { name: /Stop & Edit/i }).waitFor({ state: 'visible', timeout: 25_000 });
      await bPage.waitForTimeout(500);
      await bPage.getByRole('button', { name: /Stop & Edit/i }).click();
      await expect(bPage.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });

      const pairedTelemetry = await bPage.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const req = indexedDB.open('ScreenStudioWebDB');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => resolve(req.result);
        });
        const all = await new Promise<{ telemetry?: { source?: string; cursorEvents?: { x: number }[]; keyEvents?: { keys: string[] }[] } }[]>((resolve) => {
          const req = db.transaction('projects', 'readonly').objectStore('projects').getAll();
          req.onsuccess = () => resolve(req.result);
        });
        db.close();
        return all[all.length - 1]?.telemetry ?? null;
      });
      expect(pairedTelemetry?.source).toBe('desktop-bridge');
      expect((pairedTelemetry?.cursorEvents ?? []).length).toBeGreaterThanOrEqual(2);
      expect(pairedTelemetry?.keyEvents).toEqual([{ t: 240, keys: ['Ctrl', 'K'], durationMs: 1200 }]);
      expect(receivedCaptureCommands.some((c) => c.type === 'START_CAPTURE' && c.keyboardOptIn === true)).toBe(true);
      expect(receivedCaptureCommands.some((c) => c.type === 'STOP_CAPTURE')).toBe(true);

      // 5. Stopping capture revokes authorization; socket disconnect clears session state cleanly
      await bPage.getByRole('button', { name: 'Back to Projects' }).click();
      await bPage.getByRole('button', { name: /Start Recording/i }).first().click();
      await expect(bPage.getByText('Desktop Bridge Paired', { exact: true })).toHaveCount(0);

      // Pair again and verify server-side WebSocket disconnect cleans up paired status
      await bPage.getByRole('button', { name: /Cursor Companions/i }).click();
      await bPage.getByRole('button', { name: 'Desktop Cursor Bridge', exact: true }).click();
      await bPage.locator('#bridge-pairing-code').fill('ABCD-1234');
      await bPage.getByRole('button', { name: 'Pair & Connect', exact: true }).click();
      await expect(bPage.getByRole('button', { name: /Paired · 2560x1440/i })).toBeVisible();
      activeWs?.close();
      await expect(bPage.getByRole('button', { name: 'Pair & Connect', exact: true })).toBeVisible();
      await bPage.getByLabel('Close cursor companions').click();
      await expect(bPage.getByText('Desktop Bridge Paired', { exact: true })).toHaveCount(0);

      bGuards.assertClean();
      await ctx.close();
    } finally {
      await browser.close();
    }

    guards.assertClean();
  });

  test('Test 12: Source Crop preset, Animated Background frame delta, and 1-step Undo', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await openDemoInEditor(page);

    const sampleCanvasChecksum = async () => {
      return page.evaluate(() => {
        const el = document.querySelector('canvas');
        if (!el) return -1;
        const ctx = el.getContext('2d');
        if (!ctx) return -1;
        const data = ctx.getImageData(0, 0, Math.min(180, el.width), Math.min(180, el.height)).data;
        let sum = 0;
        for (let i = 0; i < data.length; i += 16) sum += data[i] + data[i + 1] + data[i + 2];
        return sum;
      });
    };

    // Frame tab -> Source Crop ("Hide Windows Taskbar") & interactive crop handles
    await page.getByRole('button', { name: 'Frame', exact: true }).click();
    await page.getByRole('button', { name: 'Hide Windows Taskbar', exact: true }).click();
    await page.getByRole('button', { name: 'Crop on Canvas', exact: true }).click();
    await expect(page.getByTestId('crop-handle-top')).toBeVisible();
    await expect(page.getByTestId('crop-handle-bottom')).toBeVisible();
    await page.getByRole('button', { name: 'Done Cropping', exact: true }).first().click();

    // Bg tab -> Enable Animate Background and confirm canvas renders cleanly across timestamps
    await page.getByRole('button', { name: 'Style', exact: true }).click();
    await page.getByLabel('Gradient motion').click();
    await page.waitForTimeout(120);
    const frame0 = await sampleCanvasChecksum();
    expect(frame0).toBeGreaterThan(0);

    // Scrub forward so animated mesh background shifts orbital glow phase
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(120);
    const frameLater = await sampleCanvasChecksum();
    expect(frameLater).toBeGreaterThan(0);

    // Undo cleanly (reverts Animate Background without runtime errors)
    await page.keyboard.press('Control+z');
    guards.assertClean();
  });

  test('Test 13: Command Palette (Ctrl+K) inserts 2s Freeze Frame & Undo cleanly', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await openDemoInEditor(page);

    const totalClock = page.getByTestId('transport-total-time');
    const initialDuration = (await totalClock.textContent())?.trim() ?? '';

    // Open Command Palette via Control+K, search "Freeze", press Enter
    await page.keyboard.press('Control+k');
    const input = page.getByTestId('command-palette-input');
    await expect(input).toBeVisible();
    await input.fill('Freeze');
    await page.keyboard.press('Enter');

    await expect(page.getByText(/Inserted 2s Freeze Frame/i)).toBeVisible();
    const nextDuration = (await totalClock.textContent())?.trim() ?? '';
    expect(nextDuration).not.toBe(initialDuration);

    // Undo via Control+Z restores exact original timeline duration
    await page.keyboard.press('Control+z');
    await expect(totalClock).toHaveText(initialDuration);

    guards.assertClean();
  });

  test('Test 14: SRT subtitle import renders captions & Cover Thumbnail Studio downloads 1280x720 PNG', async ({
    page,
  }, testInfo) => {
    const guards = attachRuntimeGuards(page);
    await openDemoInEditor(page);

    // Switch to Script tab and import synthetic .srt captions
    await page.getByRole('button', { name: 'Captions', exact: true }).click();
    const srtPath = testInfo.outputPath('sample-captions.srt');
    await fs.writeFile(
      srtPath,
      [
        '1',
        '00:00:00,000 --> 00:00:03,500',
        'Framely V5 Studio Local Captions Work',
        '',
      ].join('\n'),
      'utf8'
    );
    await page.getByTestId('srt-file-input').setInputFiles(srtPath);
    await expect(page.getByText(/Imported \d+ words from sample-captions\.srt/i)).toBeVisible();

    // Switch to Caption Font mono & verify clean render
    await page.getByRole('button', { name: 'Mono', exact: true }).click();

    // Open Export Modal -> Cover Thumbnail Studio -> download PNG
    await page.getByRole('button', { name: /Export Video/i }).click();
    await page.getByTestId('open-thumbnail-studio-btn').click();
    await expect(page.getByTestId('thumbnail-studio-modal')).toBeVisible();

    await page.getByTestId('thumbnail-headline-input').fill('Launch Day Demo V5');
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('download-thumbnail-png').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/-cover\.png$/);

    const outPath = testInfo.outputPath('cover-thumb.png');
    await download.saveAs(outPath);
    const pngBytes = await fs.readFile(outPath);
    // PNG magic bytes + IHDR 1280x720 check (bytes 16..23 big-endian width/height)
    expect(pngBytes.subarray(1, 4).toString('ascii')).toBe('PNG');
    expect(pngBytes.readUInt32BE(16)).toBe(1280);
    expect(pngBytes.readUInt32BE(20)).toBe(720);

    guards.assertClean();
  });

  test('Test 15: Desktop Bridge ZIP includes 1-click launchers & PWA offline assets return HTTP 200', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);

    const bridgeZip = await page.request.get('/downloads/framely-desktop-bridge.zip');
    expect(bridgeZip.status()).toBe(200);
    const zipText = (await bridgeZip.body()).toString('latin1');
    expect(zipText).toContain('framely_bridge.py');
    expect(zipText).toContain('start-windows.bat');
    expect(zipText).toContain('start-mac-linux.sh');

    const manifestRes = await page.request.get('/manifest.webmanifest');
    expect(manifestRes.status()).toBe(200);

    const swRes = await page.request.get('/sw.js');
    expect(swRes.status()).toBe(200);

    // Check Editor Draft quality tier selects 720p fast preview cleanly
    await openDemoInEditor(page, 'controls');
    await page.getByRole('button', { name: /Export Video/i }).click();
    await page.getByRole('button', { name: /Draft/i }).first().click();
    await expect(page.getByRole('button', { name: '720p', exact: true })).toHaveClass(/border-\[var\(--action-primary\)\]/);

    guards.assertClean();
  });

  test('Test 16: Transactional Slider Undo (1 Ctrl+Z) & Canvas Arrow-Key Nudging + Delete', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await openDemoInEditor(page);

    await page.getByRole('button', { name: 'Frame', exact: true }).click();
    const cornerSlider = page.locator('input[type="range"]').nth(1);
    await expect(cornerSlider).toBeVisible();
    const initialVal = await cornerSlider.inputValue();

    const sliderBox = await cornerSlider.boundingBox();
    expect(sliderBox).not.toBeNull();
    const startX = sliderBox!.x + sliderBox!.width * 0.25;
    const endX = sliderBox!.x + sliderBox!.width * 0.9;
    const midY = sliderBox!.y + sliderBox!.height / 2;

    await page.mouse.move(startX, midY);
    await page.mouse.down();
    await page.mouse.move(startX + (endX - startX) * 0.5, midY, { steps: 5 });
    await page.mouse.move(endX, midY, { steps: 5 });
    await page.mouse.up();

    const afterDragVal = await cornerSlider.inputValue();
    expect(afterDragVal).not.toBe(initialVal);

    // One single Ctrl+Z must revert the entire slider drag back to pre-drag value
    await page.keyboard.press('Control+z');
    await expect(cornerSlider).toHaveValue(initialVal);

    // Select a Privacy Blur overlay on canvas, Shift+ArrowRight nudge it, then Delete it
    await page.getByRole('button', { name: 'Overlays', exact: true }).click();
    await page.getByRole('button', { name: /Privacy Blur/i }).click();
    const overlayHandle = page.locator('[data-testid^="canvas-annotation-"]').first();
    await expect(overlayHandle).toBeVisible();

    const boxBefore = await overlayHandle.boundingBox();
    expect(boxBefore).not.toBeNull();

    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    const boxAfterNudge = await overlayHandle.boundingBox();
    expect(boxAfterNudge).not.toBeNull();
    expect(boxAfterNudge!.x).toBeGreaterThan(boxBefore!.x + 4);

    await page.keyboard.press('Delete');
    await expect(overlayHandle).toHaveCount(0);

    guards.assertClean();
  });

  test('Test 17: Filmstrip Timeline thumbnails, Freeze Frame + 1.5x Micro-Clip WSOLA MP4 Export', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await openDemoInEditor(page);

    // Confirm async 120x68 JPEG filmstrip thumbnails populate behind clip bars
    const firstThumb = page.getByTestId('timeline-filmstrip-thumb').first();
    await expect(firstThumb).toBeAttached({ timeout: 20_000 });
    await expect(firstThumb).toHaveAttribute('src', /^data:image\/jpeg/);

    // Scrub near ~220ms (~18px @ 80px/s zoom) and split to create a micro-clip, then speed up to 1.5x (~145ms)
    const ruler = page.getByTestId('timeline-ruler');
    const rulerBox = await ruler.boundingBox();
    expect(rulerBox).not.toBeNull();
    await page.mouse.click(rulerBox!.x + 18, rulerBox!.y + rulerBox!.height / 2);
    await page.keyboard.press('s');

    await page.getByTestId('timeline-clip-0').click();
    await page.getByRole('button', { name: 'More timeline actions' }).click();
    await page.getByRole('menuitem', { name: /Clip speed 1\.5/ }).click();
    await page.getByTestId('timeline-more-btn').click();
    await expect(page.getByRole('menuitem', { name: /Clip speed 1\.5.*current/ })).toBeVisible();
    await page.keyboard.press('Escape');

    // Insert a 2s Freeze Frame at ~1.5s
    await page.mouse.click(rulerBox!.x + 120, rulerBox!.y + rulerBox!.height / 2);
    await page.getByTestId('insert-freeze-frame-btn').click();
    await expect(page.getByText(/Freeze 2\.0s/i)).toBeVisible();

    // Trim trailing tail after ~4.2s so Draft MP4 export completes quickly (~40s) while keeping Freeze + micro-clip
    await page.mouse.click(rulerBox!.x + 340, rulerBox!.y + rulerBox!.height / 2);
    await page.keyboard.press('s');
    const lastClip = page.getByTestId('timeline-clip-4');
    if ((await lastClip.count()) > 0) {
      await lastClip.click();
      await page.keyboard.press('Delete');
      await expect(lastClip).toHaveCount(0);
    }

    // Fast Draft MP4 export testing Freeze optimization + micro-clip WSOLA
    await page.getByRole('button', { name: /Export Video/i }).click();
    await page.getByRole('button', { name: /Draft/i }).first().click();

    const dlPromise = page.waitForEvent('download', { timeout: 110_000 });
    await page.getByRole('button', { name: /Export MP4 Video/i }).click();
    const download = await dlPromise;
    expect(download.suggestedFilename()).toMatch(/\.(mp4|webm)$/);

    const filePath = await download.path();
    expect(filePath).not.toBeNull();
    const stat = await fs.stat(filePath!);
    expect(stat.size).toBeGreaterThan(5_000);

    guards.assertClean();
  });

  test('Test 18: Mobile showcase viewport, OG/PWA/ZIP distribution assets & OS-safe filename sanitization', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);

    // 1. Mobile conversion layout at 390x844
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(mobileOverflow).toBe(false);
    await expect(page.getByRole('heading', { name: 'From capture to creation.' })).toBeVisible();
    await expect(page.getByTestId('mobile-showcase-cta')).toBeVisible();
    const desktopLink = page.getByTestId('mobile-copy-link-btn');
    if (await page.evaluate(() => Boolean(navigator.mediaDevices?.getDisplayMedia))) {
      await expect(page.getByTestId('mobile-showcase-cta').getByRole('button', { name: 'Start recording' })).toHaveText('Start recording');
      await expect(desktopLink).toHaveCount(0);
    } else {
      await expect(desktopLink).toBeVisible();
      await expect(desktopLink).toHaveText('Copy desktop link');
    }
    await expect(page.getByRole('region', { name: 'Features' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Your footage\. Your device\./i })).toBeVisible();

    // 2. Social OG image (1200x630), PWA PNG icons, companion ZIPs, and Cloudflare _headers
    const ogRes = await page.request.get('/og-image.png');
    expect(ogRes.status()).toBe(200);
    const ogBuf = await ogRes.body();
    expect(ogBuf.subarray(1, 4).toString('ascii')).toBe('PNG');
    expect(ogBuf.readUInt32BE(16)).toBe(1200);
    expect(ogBuf.readUInt32BE(20)).toBe(630);

    for (const assetPath of [
      '/icon-192.png',
      '/icon-512.png',
      '/downloads/cursor-companion-extension.zip',
      '/downloads/framely-desktop-bridge.zip',
    ]) {
      const res = await page.request.get(assetPath);
      expect(res.status(), assetPath).toBe(200);
      expect((await res.body()).byteLength).toBeGreaterThan(1000);
    }

    const headersText = await fs.readFile(path.resolve('dist', '_headers'), 'utf8');
    expect(headersText).toContain('Cache-Control: public, max-age=31536000, immutable');
    expect(headersText).toContain('X-Content-Type-Options: nosniff');

    // 3. Cross-OS filename sanitization (strips : / ? * cleanly)
    await page.setViewportSize({ width: 1366, height: 768 });
    await openDemoInEditor(page, 'decoded frames');

    await page.getByTestId('editor-project-title').click();
    const titleInput = page.locator('header input').first();
    await expect(titleInput).toBeVisible();
    await titleInput.fill('My Launch: v1/2?* Demo');
    await titleInput.press('Enter');

    await page.getByRole('button', { name: /Export Video/i }).click();
    const dlPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /PNG Frame/i }).click();
    const dl = await dlPromise;
    expect(dl.suggestedFilename()).toBe('My-Launch-v1-2-Demo-thumbnail.png');

    guards.assertClean();
  });

  test('Test 19: Cache cleanup & project delete preserve recording chunks; two-tab active recording lock + crash recovery', async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const guards = attachRuntimeGuards(page);

    // 1. Create a saved project, seed orphaned recording chunks, run Clean Cache & Delete Project -> chunks must remain intact
    await openDemoInEditor(page);
    await page.getByRole('button', { name: 'Keep a copy' }).click();
    await expect(page.getByRole('button', { name: 'Keep a copy' })).toHaveCount(0);
    await page.getByTitle('Back to Projects').click();
    await expect(page.locator('[data-testid^="project-card-"]').filter({ hasText: 'Publish a Framely release clip' })).toBeVisible();

    await page.evaluate(async () => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('recordingChunks', 'readwrite');
          tx.objectStore('recordingChunks').add({
            sessionId: 'rec_keep_safe',
            track: 'screen',
            index: 0,
            blob: new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], { type: 'video/webm' }),
            timestamp: Date.now(),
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
    await expect(page.getByText('Recover Unsaved Recording')).toBeVisible();

    const cacheToggle = page.getByRole('button', { name: /Manage local cache/i });
    if (await cacheToggle.isVisible()) {
      await cacheToggle.click();
    }
    await page.getByRole('button', { name: 'Clean Cache' }).click();
    await expect(page.getByText(/Local IndexedDB & OPFS temporary storage is already clean|Cleaned \d+ orphaned/i)).toBeVisible();
    await expect(page.getByText('Recover Unsaved Recording')).toBeVisible();

    await page.getByRole('button', { name: /^More actions for / }).first().click();
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await page.getByTestId('confirm-delete-project-btn').click();
    await expect(page.getByText(/Deleted project/i)).toBeVisible();
    await expect(page.getByText('Recover Unsaved Recording')).toBeVisible();

    const remainingSafeChunks = await page.evaluate(async () => {
      return await new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('recordingChunks', 'readonly');
          const countReq = tx.objectStore('recordingChunks').count();
          countReq.onsuccess = () => {
            db.close();
            resolve(countReq.result);
          };
          countReq.onerror = () => reject(countReq.error);
        };
      });
    });
    expect(remainingSafeChunks).toBeGreaterThan(0);

    // Discard test seed before live 2-tab capture check
    await page.getByRole('button', { name: 'Discard', exact: true }).click();
    await page.getByRole('button', { name: 'Discard recording', exact: true }).click();
    await expect(page.getByText('Recover Unsaved Recording')).toBeHidden();
    guards.assertClean();

    // 2. Two-tab active recording lock + crash recovery with real MediaRecorder chunks
    // Use a normal disk-backed Chrome profile for persistence across renderer
    // crashes. Browser.newContext() creates an off-the-record storage partition.
    const ctx = await chromium.launchPersistentContext('', {
      headless: true,
      permissions: ['camera', 'microphone'],
      viewport: { width: 1366, height: 768 },
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        '--enable-usermedia-screen-capturing',
        '--allow-http-screen-capture',
        '--auto-select-desktop-capture-source=Entire screen',
        '--disable-features=MediaCaptureBlockInsecureOrigins',
      ],
    });
    try {
      const tab1 = ctx.pages()[0];
      const tab2 = await ctx.newPage();
      const storageEvents: string[] = [];
      for (const tab of [tab1, tab2]) {
        tab.on('console', (message) => {
          if (message.text().startsWith('Recovery storage:')) storageEvents.push(message.text());
        });
        await tab.addInitScript(() => {
          for (const method of ['delete', 'clear'] as const) {
            const original = IDBObjectStore.prototype[method] as (...values: unknown[]) => IDBRequest;
            IDBObjectStore.prototype[method] = function (this: IDBObjectStore, ...values: unknown[]) {
              if (this.name === 'recordingChunks') {
                console.log('Recovery storage:', method, new Error().stack);
              }
              return original.apply(this, values);
            };
          }
          const deleteCursor = IDBCursor.prototype.delete;
          IDBCursor.prototype.delete = function (this: IDBCursor) {
            const store = this.source instanceof IDBObjectStore ? this.source : this.source.objectStore;
            if (store.name === 'recordingChunks') {
              console.log('Recovery storage: cursor.delete', this.primaryKey, new Error().stack);
            }
            return deleteCursor.call(this);
          };
        });
      }
      const readChunkCount = () => tab2.evaluate(() => new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('recordingChunks', 'readonly');
          const count = tx.objectStore('recordingChunks').count();
          tx.oncomplete = () => {
            db.close();
            resolve(count.result);
          };
          tx.onerror = () => reject(tx.error);
        };
      }));
      const readSessionChunkState = (sessionId: string) => tab2.evaluate((id) =>
        new Promise<{ count: number; bytes: number; indexes: number[] }>((resolve, reject) => {
          const req = indexedDB.open('ScreenStudioWebDB');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('recordingChunks', 'readonly');
            const chunks = tx.objectStore('recordingChunks')
              .index('[sessionId+track]')
              .getAll([id, 'screen']);
            tx.oncomplete = () => {
              db.close();
              const nonemptyChunks = chunks.result.filter(
                ({ blob }) => blob instanceof Blob && blob.size > 0
              );
              resolve({
                count: nonemptyChunks.length,
                bytes: nonemptyChunks.reduce((total, chunk) => total + chunk.blob.size, 0),
                indexes: nonemptyChunks.map(({ index }) => index).sort((a, b) => a - b),
              });
            };
            tx.onerror = () => {
              db.close();
              reject(tx.error);
            };
          };
        }), sessionId);

      await tab1.goto(baseURL!);
      await tab1.getByRole('button', { name: /Start Recording/i }).click();
      await tab1.getByRole('button', { name: /Select Screen & Record/i }).click();
      await tab1.getByRole('button', { name: /Stop & Edit/i }).waitFor({ state: 'visible', timeout: 25_000 });

      // Wait until at least one chunk is flushed to IndexedDB (timeslice = 1000ms)
      await tab1.waitForFunction(async () => {
        return await new Promise<boolean>((resolve) => {
          const req = indexedDB.open('ScreenStudioWebDB');
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('recordingChunks', 'readonly');
            const c = tx.objectStore('recordingChunks').count();
            c.onsuccess = () => {
              db.close();
              resolve(c.result > 0);
            };
          };
        });
      }, undefined, { timeout: 15_000 });

      // Tab 2 opens LandingPage while Tab 1 is actively recording: must NOT treat active chunks as orphaned
      await tab2.goto(baseURL!);
      await tab2.waitForTimeout(500);
      await expect(tab2.getByText('Recover Unsaved Recording')).toBeHidden();

      // A normal tab close can end screen sharing and let the recorder save a
      // finished project. Crash the renderer to exercise persisted recovery.
      const captureLock = await tab1.evaluate(async () =>
        (await navigator.locks.query()).held?.find(({ name }) => name?.startsWith('framely_recording_'))?.name
      );
      expect(captureLock).toBeTruthy();
      const sessionId = captureLock!.slice('framely_recording_'.length);
      let sessionChunksBeforeCrash = await readSessionChunkState(sessionId);
      // A live heartbeat proves only that the session is active. Crash only
      // after multiple nonempty chunks are visible to another tab.
      await expect.poll(async () => {
        sessionChunksBeforeCrash = await readSessionChunkState(sessionId);
        return sessionChunksBeforeCrash.count;
      }, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
      expect(
        sessionChunksBeforeCrash.count,
        `Expected multiple persisted screen chunks before renderer crash: ${JSON.stringify({
          sessionChunksBeforeCrash,
          storageEvents,
          heartbeat: await tab2.evaluate(() => localStorage.getItem('framely_active_recording_sessions_v1')),
        })}`
      ).toBeGreaterThanOrEqual(2);
      const crash = tab1.waitForEvent('crash');
      const recorderTarget = await ctx.newCDPSession(tab1);
      void recorderTarget.send('Page.crash').catch(() => {});
      await crash;
      await tab1.close({ runBeforeUnload: false });
      await tab2.waitForFunction(async (name) =>
        !(await navigator.locks.query()).held?.some((lock) => lock.name === name), captureLock
      );
      const sessionChunksBeforeReload = await readSessionChunkState(sessionId);
      const countBeforeReload = await readChunkCount();
      expect(
        sessionChunksBeforeReload.count,
        `Screen chunks disappeared after renderer crash: ${JSON.stringify(sessionChunksBeforeReload)}`
      ).toBeGreaterThanOrEqual(sessionChunksBeforeCrash.count);
      expect(sessionChunksBeforeReload.bytes).toBeGreaterThanOrEqual(sessionChunksBeforeCrash.bytes);
      await tab2.reload();
      const recoveryBanner = tab2.getByText('Recover Unsaved Recording');
      try {
        await expect(recoveryBanner).toBeVisible({ timeout: 12_000 });
      } catch (error) {
        const recoveryState = await tab2.evaluate(async () => {
          const locks = await navigator.locks.query();
          const counts = await new Promise<{ chunks: number; projects: number }>((resolve, reject) => {
            const req = indexedDB.open('ScreenStudioWebDB');
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
              const db = req.result;
              const tx = db.transaction(['recordingChunks', 'projects'], 'readonly');
              const chunks = tx.objectStore('recordingChunks').count();
              const projects = tx.objectStore('projects').count();
              tx.oncomplete = () => {
                db.close();
                resolve({ chunks: chunks.result, projects: projects.result });
              };
              tx.onerror = () => reject(tx.error);
            };
          });
          return { counts, locks, heartbeat: localStorage.getItem('framely_active_recording_sessions_v1') };
        });
        await test.info().attach('recording-recovery-state', {
          body: JSON.stringify({ ...recoveryState, sessionChunksBeforeCrash, sessionChunksBeforeReload, countBeforeReload, storageEvents }, null, 2),
          contentType: 'application/json',
        });
        throw new Error(`Recording recovery state: ${JSON.stringify({ ...recoveryState, sessionChunksBeforeCrash, sessionChunksBeforeReload, countBeforeReload, storageEvents })}`, { cause: error });
      }
      const sessionChunksAfterReload = await readSessionChunkState(sessionId);
      expect(
        sessionChunksAfterReload.count,
        `Recovery banner appeared without screen chunks: ${JSON.stringify(sessionChunksAfterReload)}`
      ).toBeGreaterThan(0);
      await tab2.getByRole('button', { name: 'Recover Project' }).click();
      try {
        await expect(tab2.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });
      } catch (error) {
        const recoveryState = await tab2.evaluate(async (id) => {
          const req = indexedDB.open('ScreenStudioWebDB');
          const state = await new Promise<{ chunks: number; projects: number }>((resolve, reject) => {
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
              const db = req.result;
              const tx = db.transaction(['recordingChunks', 'projects'], 'readonly');
              const chunks = tx.objectStore('recordingChunks').count();
              const projects = tx.objectStore('projects').count();
              tx.oncomplete = () => {
                db.close();
                resolve({ chunks: chunks.result, projects: projects.result });
              };
              tx.onerror = () => reject(tx.error);
            };
          });
          return {
            ...state,
            recoveryMessage: document.body.innerText.match(/No playable chunks found in session\.|Recovery failed[^\n]*|Recovered unsaved recording session\./)?.[0] ?? null,
            sessionId: id,
            heartbeat: localStorage.getItem('framely_active_recording_sessions_v1'),
          };
        }, sessionId);
        await test.info().attach('recording-recovery-after-click', {
          body: JSON.stringify({ ...recoveryState, sessionChunksBeforeCrash, sessionChunksBeforeReload, sessionChunksAfterReload, countBeforeReload, storageEvents }, null, 2),
          contentType: 'application/json',
        });
        throw new Error(`Recording recovery after click: ${JSON.stringify({ ...recoveryState, sessionChunksBeforeCrash, sessionChunksBeforeReload, sessionChunksAfterReload, countBeforeReload, storageEvents })}`, { cause: error });
      }
    } finally {
      await ctx.close();
    }
  });

  test('Test 20: Ctrl+S saves without splitting clip, Undo persists on reload, and Back flushes autosave', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await openDemoInEditor(page);
    await page.getByRole('button', { name: 'Keep a copy' }).click();
    await expect(page.getByRole('button', { name: 'Keep a copy' })).toHaveCount(0);

    // Move playhead to interior (~2s) then press Ctrl+S: must NOT split Clip 1 into Clip 2
    const ruler = page.getByTestId('timeline-ruler');
    const box = await ruler.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      await page.mouse.click(box.x + Math.min(180, box.width * 0.3), box.y + box.height / 2);
    }
    await page.keyboard.press('Control+s');
    await expect(page.getByText('Saved project locally')).toBeVisible();
    await expect(page.getByText('Clip 2', { exact: true })).toHaveCount(0);

    // Add a chapter ('m'), verify it is present, then Undo (Ctrl+Z) and confirm Back flushes IDB before reload
    await page.keyboard.press('m');
    await page.getByRole('button', { name: 'Overlays', exact: true }).click();
    await page.getByRole('button', { name: 'Retention & Chapters' }).click();
    await expect(page.locator('input[value="Section 1"]')).toBeVisible();

    await page.keyboard.press('Control+z');
    await expect(page.locator('input[value="Section 1"]')).toHaveCount(0);

    // Click Back to Projects (waits for IDB flush -> Landing transition), reload repeatedly & verify undone state
    await page.getByTitle('Back to Projects').click();
    await expect(page.getByRole('heading', { name: /Project library/i })).toBeVisible();
    await page.reload();
    await page.locator('[data-testid^="project-card-"]').filter({ hasText: 'Publish a Framely release clip' }).first().click();
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Overlays', exact: true }).click();
    await page.getByRole('button', { name: 'Retention & Chapters' }).click();
    await expect(page.locator('input[value="Section 1"]')).toHaveCount(0);

    // Multi-project & explicit Ctrl+S + repeated reload persistence check
    await page.keyboard.press('m');
    await expect(page.locator('input[value="Section 1"]')).toBeVisible();
    await page.keyboard.press('Control+s');
    await expect(page.getByText('Saved locally')).toBeVisible();

    await page.getByTitle('Back to Projects').click();
    await expect(page.getByRole('heading', { name: /Project library/i })).toBeVisible();
    await page.getByRole('button', { name: /Try the demo/i }).first().click();
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Keep a copy' }).click();
    await expect(page.getByRole('button', { name: 'Keep a copy' })).toHaveCount(0);
    await page.getByTitle('Back to Projects').click();
    await expect(page.getByRole('heading', { name: /Project library/i })).toBeVisible();
    const demoCards = page.locator('[data-testid^="project-card-"]').filter({ hasText: 'Publish a Framely release clip' });
    await expect(demoCards).toHaveCount(2);

    await page.reload();
    await page.reload();
    await expect(demoCards).toHaveCount(2);
    await demoCards.nth(1).click();
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Overlays', exact: true }).click();
    await page.getByRole('button', { name: 'Retention & Chapters' }).click();
    await expect(page.locator('input[value="Section 1"]')).toBeVisible();

    guards.assertClean();
  });

  test('Test 21: Corrupted .framely archive fails cleanly without leaking orphan media blobs', async ({
    page,
  }, testInfo) => {
    const guards = attachRuntimeGuards(page);
    await openDemoInEditor(page);
    await page.getByRole('button', { name: 'Keep a copy' }).click();
    await expect(page.getByRole('button', { name: 'Keep a copy' })).toHaveCount(0);

    const archivePromise = page.waitForEvent('download', { timeout: 30_000 });
    await page.getByRole('button', { name: '.framely', exact: true }).click();
    const dl = await archivePromise;
    const validPath = path.join(testInfo.outputDir, dl.suggestedFilename());
    await dl.saveAs(validPath);

    const raw = await fs.readFile(validPath);
    // Corrupt one byte inside the stored binary media payload (~midpoint of archive)
    const corrupted = Buffer.from(raw);
    const mid = Math.floor(corrupted.length / 2);
    corrupted[mid] = corrupted[mid] ^ 0xff;
    const corruptPath = path.join(testInfo.outputDir, 'corrupted.framely');
    await fs.writeFile(corruptPath, corrupted);

    await page.getByTitle('Back to Projects').click();
    const beforeCounts = await page.evaluate(async () => {
      return await new Promise<{ projects: number; blobs: number }>((resolve, reject) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['projects', 'mediaBlobs'], 'readonly');
          let projects = 0;
          let blobs = 0;
          tx.objectStore('projects').count().onsuccess = (e) => {
            projects = (e.target as IDBRequest<number>).result;
          };
          tx.objectStore('mediaBlobs').count().onsuccess = (e) => {
            blobs = (e.target as IDBRequest<number>).result;
          };
          tx.oncomplete = () => {
            db.close();
            resolve({ projects, blobs });
          };
        };
      });
    });

    await page.locator('input[type="file"]').setInputFiles(corruptPath);
    await expect(page.getByText(/Corrupted \.framely archive: CRC mismatch/i)).toBeVisible({
      timeout: 15_000,
    });

    const afterCounts = await page.evaluate(async () => {
      return await new Promise<{ projects: number; blobs: number }>((resolve, reject) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['projects', 'mediaBlobs'], 'readonly');
          let projects = 0;
          let blobs = 0;
          tx.objectStore('projects').count().onsuccess = (e) => {
            projects = (e.target as IDBRequest<number>).result;
          };
          tx.objectStore('mediaBlobs').count().onsuccess = (e) => {
            blobs = (e.target as IDBRequest<number>).result;
          };
          tx.oncomplete = () => {
            db.close();
            resolve({ projects, blobs });
          };
        };
      });
    });
    expect(afterCounts).toEqual(beforeCounts);

    guards.assertClean();
  });

  test('Test 22: Recording permission denial notice, fast-Back camera/mic release, and external Stop Sharing cleanup', async ({
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const browser = await chromium.launch({
      headless: true,
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        '--enable-usermedia-screen-capturing',
        '--allow-http-screen-capture',
        '--auto-select-desktop-capture-source=Entire screen',
        '--disable-features=MediaCaptureBlockInsecureOrigins',
      ],
    });

    try {
      // 1. Entering Recording Setup must NOT call getUserMedia/getDisplayMedia automatically;
      // explicit activation triggers permission denial notice while keeping setup usable
      const deniedCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
      await deniedCtx.addInitScript(() => {
        const win = window as unknown as { __gumCalls: number; __gdmCalls: number };
        win.__gumCalls = 0;
        win.__gdmCalls = 0;
        const md = navigator.mediaDevices;
        md.getUserMedia = async () => {
          win.__gumCalls += 1;
          throw new DOMException('Permission denied by user', 'NotAllowedError');
        };
        md.getDisplayMedia = async () => {
          win.__gdmCalls += 1;
          throw new DOMException('Permission denied by user', 'NotAllowedError');
        };
      });
      const pDenied = await deniedCtx.newPage();
      await pDenied.goto(baseURL!);
      await pDenied.getByRole('button', { name: /Start Recording/i }).click();
      await pDenied.getByTestId('capture-mode-screen').waitFor({ timeout: 10_000 });
      await pDenied.waitForTimeout(300);
      expect(await pDenied.evaluate(() => (window as unknown as { __gumCalls: number }).__gumCalls)).toBe(0);
      expect(await pDenied.evaluate(() => (window as unknown as { __gdmCalls: number }).__gdmCalls)).toBe(0);

      await pDenied.getByTestId('enable-camera-preview-btn').click();
      await expect(pDenied.getByText(/Permission denied|camera.*denied|mic.*denied/i).first()).toBeVisible({
        timeout: 10_000,
      });
      await expect(pDenied.getByTestId('retry-camera-preview-btn')).toBeVisible();
      await expect(pDenied.getByRole('button', { name: /Select Screen & Record/i })).toBeEnabled();
      await deniedCtx.close();

      // 2. Fast Back while explicit getUserMedia is pending must still stop delayed tracks (no LED/stream leak)
      const leakCtx = await browser.newContext({
        permissions: ['camera', 'microphone'],
        viewport: { width: 1366, height: 768 },
      });
      await leakCtx.addInitScript(() => {
        const win = window as unknown as {
          __trackedTracks?: MediaStreamTrack[];
          __screenTrack?: MediaStreamTrack;
          __gumCalls?: number;
        };
        win.__trackedTracks = [];
        win.__gumCalls = 0;
        const md = navigator.mediaDevices;
        const origGUM = md.getUserMedia.bind(md);
        const origGDM = md.getDisplayMedia.bind(md);

        md.getUserMedia = async (constraints) => {
          win.__gumCalls = (win.__gumCalls ?? 0) + 1;
          await new Promise((r) => setTimeout(r, 250));
          const stream = await origGUM(constraints);
          win.__trackedTracks!.push(...stream.getTracks());
          return stream;
        };
        md.getDisplayMedia = async (constraints) => {
          const stream = await origGDM(constraints);
          const tracks = stream.getTracks();
          win.__trackedTracks!.push(...tracks);
          win.__screenTrack = stream.getVideoTracks()[0];
          return stream;
        };
      });

      const page = await leakCtx.newPage();
      const guards = attachRuntimeGuards(page);
      await page.goto(baseURL!);
      await page.getByRole('button', { name: /Start Recording/i }).click();
      await page.getByTestId('capture-mode-screen').waitFor({ timeout: 10_000 });
      expect(await page.evaluate(() => (window as unknown as { __gumCalls?: number }).__gumCalls ?? 0)).toBe(0);

      // Explicitly enable camera preview, then click Back immediately before 250ms delayed getUserMedia resolves
      await page.getByTestId('enable-camera-preview-btn').click();
      await page.waitForTimeout(50);
      await page.getByRole('button', { name: 'Back', exact: true }).click();
      await page.waitForTimeout(450);

      const liveAfterFastBack = await page.evaluate(() => {
        const tracks = (window as unknown as { __trackedTracks?: MediaStreamTrack[] }).__trackedTracks ?? [];
        return tracks.filter((t) => t.readyState === 'live').length;
      });
      expect(liveAfterFastBack).toBe(0);

      // 3. A recorder can reject a MIME type even after reporting it as supported.
      // A total start failure should release capture and keep setup available.
      await page.evaluate(() => {
        const win = window as unknown as { __rejectedRecorderTracks: Set<MediaStreamTrack> };
        win.__rejectedRecorderTracks = new Set();
        const start = MediaRecorder.prototype.start;
        MediaRecorder.prototype.start = function (timeslice) {
          if (sessionStorage.getItem('test-reject-all-recorders') || this.mimeType.includes('vp9')) {
            this.stream.getTracks().forEach((track) => win.__rejectedRecorderTracks.add(track));
            throw new DOMException('Recorder could not start', 'NotSupportedError');
          }
          return start.call(this, timeslice);
        };
        sessionStorage.setItem('test-reject-all-recorders', '1');
      });
      await page.getByRole('button', { name: /Start Recording/i }).click();
      await page.getByRole('button', { name: /Select Screen & Record/i }).click();
      await expect(page.getByText(/Recording could not start/)).toBeVisible();
      await expect(page.getByRole('button', { name: /Select Screen & Record/i })).toBeEnabled();
      expect(await page.evaluate(() => {
        const win = window as unknown as {
          __screenTrack: MediaStreamTrack;
          __rejectedRecorderTracks: Set<MediaStreamTrack>;
        };
        return win.__screenTrack.readyState === 'ended' &&
          [...win.__rejectedRecorderTracks].every((track) => track.readyState === 'ended');
      })).toBe(true);
      await page.evaluate(() => sessionStorage.removeItem('test-reject-all-recorders'));

      // 4. Retrying after the failure uses VP8. External Stop Sharing saves & releases all tracks.
      await page.getByRole('button', { name: /Select Screen & Record/i }).click();
      await page.getByRole('button', { name: /Stop & Edit/i }).waitFor({ state: 'visible', timeout: 25_000 });
      await page.waitForTimeout(1600);

      // Simulate user clicking browser's "Stop sharing" button
      await page.evaluate(() => {
        const track = (window as unknown as { __screenTrack?: MediaStreamTrack }).__screenTrack;
        if (!track) throw new Error('No screen track captured');
        track.stop();
        track.dispatchEvent(new Event('ended'));
      });

      await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });
      const liveAfterStop = await page.evaluate(() => {
        const tracks = (window as unknown as { __trackedTracks?: MediaStreamTrack[] }).__trackedTracks ?? [];
        return tracks.filter((t) => t.readyState === 'live').length;
      });
      expect(liveAfterStop).toBe(0);
      guards.assertClean();
      await leakCtx.close();
    } finally {
      await browser.close();
    }
  });

  test('Test 23: Pause/Resume timing, A/V audio retention, and mid-recording device loss warning', async ({
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const browser = await chromium.launch({
      headless: true,
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        '--enable-usermedia-screen-capturing',
        '--allow-http-screen-capture',
        '--auto-select-desktop-capture-source=Entire screen',
        '--disable-features=MediaCaptureBlockInsecureOrigins',
      ],
    });

    try {
      const ctx = await browser.newContext({
        permissions: ['camera', 'microphone'],
        viewport: { width: 1366, height: 768 },
      });
      await ctx.addInitScript(() => {
        const win = window as unknown as {
          __camTrack?: MediaStreamTrack;
          __allTracks?: MediaStreamTrack[];
        };
        win.__allTracks = [];
        const md = navigator.mediaDevices;
        const origGUM = md.getUserMedia.bind(md);
        const origGDM = md.getDisplayMedia.bind(md);
        md.getUserMedia = async (constraints) => {
          const stream = await origGUM(constraints);
          win.__allTracks!.push(...stream.getTracks());
          if (constraints && typeof constraints === 'object' && 'video' in constraints && constraints.video) {
            win.__camTrack = stream.getVideoTracks()[0];
          }
          return stream;
        };
        md.getDisplayMedia = async (constraints) => {
          const stream = await origGDM(constraints);
          win.__allTracks!.push(...stream.getTracks());
          return stream;
        };
      });

      const page = await ctx.newPage();
      const guards = attachRuntimeGuards(page);
      await page.goto(baseURL!);

      await page.getByRole('button', { name: /Start Recording/i }).click();
      await page.getByTestId('capture-mode-screen').waitFor({ timeout: 10_000 });
      await page.waitForTimeout(250);
      // SEC-01: No camera track is acquired automatically before explicit activation
      expect(await page.evaluate(() => Boolean((window as unknown as { __camTrack?: MediaStreamTrack }).__camTrack))).toBe(false);

      // Explicitly enable camera preview & microphone through the UI
      await page.getByTestId('enable-camera-preview-btn').click();
      await expect(page.getByTestId('recording-setup-camera-preview')).toBeVisible({ timeout: 10_000 });
      await expect
        .poll(() => page.evaluate(() => (window as unknown as { __camTrack?: MediaStreamTrack }).__camTrack?.readyState))
        .toBe('live');

      // Hiding preview stops the preview camera track cleanly; re-enabling acquires a fresh track
      await page.getByTestId('disable-camera-preview-btn').click();
      await expect
        .poll(() => page.evaluate(() => (window as unknown as { __camTrack?: MediaStreamTrack }).__camTrack?.readyState))
        .toBe('ended');
      await page.getByTestId('enable-camera-preview-btn').click();
      await expect(page.getByTestId('recording-setup-camera-preview')).toBeVisible({ timeout: 10_000 });
      await page.getByRole('switch', { name: 'Microphone' }).click();

      await page.getByRole('button', { name: /Select Screen & Record/i }).click();
      await page.getByRole('button', { name: /Stop & Edit/i }).waitFor({ state: 'visible', timeout: 25_000 });

      // Record 1.2s, pause for 2.2s, simulate lost webcam, resume for 1.2s, then stop
      await page.waitForTimeout(1200);
      await page.getByRole('button', { name: 'Pause', exact: true }).click();
      const pausedClockText = await page.locator('header, div').getByText(/^\d{2}:\d{2}$/).first().innerText();
      await page.waitForTimeout(2200);
      const clockAfterWait = await page.locator('header, div').getByText(/^\d{2}:\d{2}$/).first().innerText();
      expect(clockAfterWait).toBe(pausedClockText);

      // Simulate unplugged webcam mid-recording -> non-fatal warning toast
      await page.evaluate(() => {
        const track = (window as unknown as { __camTrack?: MediaStreamTrack }).__camTrack;
        if (!track) throw new Error('No webcam track captured');
        track.stop();
        track.dispatchEvent(new Event('ended'));
      });
      await expect(page.getByText(/Webcam disconnected/i)).toBeVisible({ timeout: 8_000 });

      await page.getByRole('button', { name: 'Resume', exact: true }).click();
      await page.waitForTimeout(1200);
      await page.getByRole('button', { name: /Stop & Edit/i }).click();
      await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });

      const liveAfterStop = await page.evaluate(() => {
        const tracks = (window as unknown as { __allTracks?: MediaStreamTrack[] }).__allTracks ?? [];
        return tracks.filter((t) => t.readyState === 'live').length;
      });
      expect(liveAfterStop).toBe(0);

      // Saved project duration must reflect active recording (~2.4s), NOT include the 2.2s pause, and must have audio
      const savedStats = await page.evaluate(async () => {
        return await new Promise<{ durationMs: number; hasAudio: boolean }>((resolve, reject) => {
          const req = indexedDB.open('ScreenStudioWebDB');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('projects', 'readonly');
            const getAll = tx.objectStore('projects').getAll();
            getAll.onsuccess = () => {
              db.close();
              const latest = getAll.result[getAll.result.length - 1];
              resolve({ durationMs: latest.media.durationMs, hasAudio: latest.media.hasAudio });
            };
          };
        });
      });

      expect(savedStats.hasAudio).toBe(true);
      expect(savedStats.durationMs).toBeGreaterThan(1000);
      expect(savedStats.durationMs).toBeLessThan(4000);

      guards.assertClean();
      await ctx.close();
    } finally {
      await browser.close();
    }
  });

  test('Test 24: Exported GIF exact timing/FPS, MP4 container streams (video+audio), and PNG dimensions', async ({
    page,
  }, testInfo) => {
    test.setTimeout(180_000);
    const guards = attachRuntimeGuards(page);
    await openAudioFixtureInEditor(page);
    await page.getByRole('button', { name: /Export Video/i }).click();

    // 1. PNG Frame (1920x1080 IHDR check)
    const pngDlP = page.waitForEvent('download', { timeout: 30_000 });
    await page.getByRole('button', { name: /PNG Frame/i }).click();
    const pngDl = await pngDlP;
    const pngFile = path.join(testInfo.outputDir, pngDl.suggestedFilename());
    await pngDl.saveAs(pngFile);
    const pngBuf = await fs.readFile(pngFile);
    expect(pngBuf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(pngBuf.readUInt32BE(16)).toBe(1920);
    expect(pngBuf.readUInt32BE(20)).toBe(1080);

    // 2. GIF Export (480px 15fps over 8s Demo -> exact ~8.00s & ~15.00 fps, not 8.40s / 14.29 fps)
    await page.getByRole('button', { name: 'GIF', exact: true }).click();
    await page.getByRole('button', { name: '480px', exact: true }).click();
    await page.getByRole('button', { name: '15 fps', exact: true }).click();
    const gifDlP = page.waitForEvent('download', { timeout: 90_000 });
    await page.getByRole('button', { name: /Export Animated GIF/i }).click();
    const gifDl = await gifDlP;
    const gifFile = path.join(testInfo.outputDir, gifDl.suggestedFilename());
    await gifDl.saveAs(gifFile);
    const gifBuf = await fs.readFile(gifFile);
    expect(gifBuf.toString('ascii', 0, 6)).toBe('GIF89a');
    expect(gifBuf.readUInt16LE(6)).toBe(480);
    expect(gifBuf.readUInt16LE(8)).toBe(270);

    let gPos = 13;
    const gPacked = gifBuf[10];
    if (gPacked & 0x80) gPos += 3 * (1 << ((gPacked & 0x07) + 1));
    let gifFrames = 0;
    let totalCs = 0;
    let lastCs = 0;
    while (gPos < gifBuf.length) {
      const b = gifBuf[gPos++];
      if (b === 0x3b) break;
      if (b === 0x21) {
        const label = gifBuf[gPos++];
        if (label === 0xf9 && gPos + 5 <= gifBuf.length) lastCs = gifBuf.readUInt16LE(gPos + 2);
        while (gPos < gifBuf.length) {
          const len = gifBuf[gPos++];
          if (len === 0) break;
          gPos += len;
        }
      } else if (b === 0x2c && gPos + 9 <= gifBuf.length) {
        const lp = gifBuf[gPos + 8];
        gPos += 9;
        if (lp & 0x80) gPos += 3 * (1 << ((lp & 0x07) + 1));
        gPos++;
        while (gPos < gifBuf.length) {
          const len = gifBuf[gPos++];
          if (len === 0) break;
          gPos += len;
        }
        gifFrames++;
        totalCs += lastCs || 10;
        lastCs = 0;
      } else break;
    }
    const gifDurSec = totalCs / 100;
    expect(gifFrames).toBe(120);
    expect(gifDurSec).toBeGreaterThanOrEqual(7.95);
    expect(gifDurSec).toBeLessThanOrEqual(8.05);

    // 3. MP4 Export (720p 30fps -> ISO BMFF moov/trak inspection for avc1 1280x720@30fps + mp4a 48kHz audio)
    await page.getByRole('button', { name: 'New Export' }).click();
    await page.getByRole('button', { name: 'MP4 Video', exact: true }).click();
    await page.getByRole('button', { name: '720p', exact: true }).click();
    await page.getByRole('button', { name: '30 fps', exact: true }).click();
    const mp4DlP = page.waitForEvent('download', { timeout: 120_000 });
    await page.getByRole('button', { name: /Export MP4 Video/i }).click();
    const mp4Dl = await mp4DlP;
    const mp4File = path.join(testInfo.outputDir, mp4Dl.suggestedFilename());
    await mp4Dl.saveAs(mp4File);
    const mp4Buf = await fs.readFile(mp4File);

    const parseBoxes = (b: Buffer, s: number, e: number) => {
      const list: { type: string; dataStart: number; end: number }[] = [];
      let p = s;
      while (p + 8 <= e) {
        let sz = b.readUInt32BE(p);
        const type = b.toString('ascii', p + 4, p + 8);
        let h = 8;
        if (sz === 1) {
          sz = Number(b.readBigUInt64BE(p + 8));
          h = 16;
        } else if (sz === 0) {
          sz = e - p;
        }
        if (sz < h || p + sz > e) break;
        list.push({ type, dataStart: p + h, end: p + sz });
        p += sz;
      }
      return list;
    };
    const moov = parseBoxes(mp4Buf, 0, mp4Buf.length).find((x) => x.type === 'moov');
    expect(moov).toBeDefined();
    const moovKids = parseBoxes(mp4Buf, moov!.dataStart, moov!.end);
    const traks = moovKids.filter((x) => x.type === 'trak');
    expect(traks.length).toBe(2);

    const parsedTracks = traks.map((tk) => {
      const tkKids = parseBoxes(mp4Buf, tk.dataStart, tk.end);
      const tkhd = tkKids.find((x) => x.type === 'tkhd')!;
      const mdia = tkKids.find((x) => x.type === 'mdia')!;
      const tkV = mp4Buf[tkhd.dataStart];
      const off = tkV === 1 ? tkhd.dataStart + 88 : tkhd.dataStart + 76;
      const w = mp4Buf.readUInt32BE(off) >>> 16;
      const h = mp4Buf.readUInt32BE(off + 4) >>> 16;
      const mdKids = parseBoxes(mp4Buf, mdia.dataStart, mdia.end);
      const mdhd = mdKids.find((x) => x.type === 'mdhd')!;
      const hdlr = mdKids.find((x) => x.type === 'hdlr')!;
      const minf = mdKids.find((x) => x.type === 'minf')!;
      const mV = mp4Buf[mdhd.dataStart];
      const ts = mV === 1 ? mp4Buf.readUInt32BE(mdhd.dataStart + 20) : mp4Buf.readUInt32BE(mdhd.dataStart + 12);
      const du = mV === 1 ? Number(mp4Buf.readBigUInt64BE(mdhd.dataStart + 24)) : mp4Buf.readUInt32BE(mdhd.dataStart + 16);
      const handler = mp4Buf.toString('ascii', hdlr.dataStart + 8, hdlr.dataStart + 12);
      const stbl = parseBoxes(mp4Buf, minf.dataStart, minf.end).find((x) => x.type === 'stbl')!;
      const stKids = parseBoxes(mp4Buf, stbl.dataStart, stbl.end);
      const stsd = stKids.find((x) => x.type === 'stsd')!;
      const stts = stKids.find((x) => x.type === 'stts')!;
      const codec = mp4Buf.toString('ascii', stsd.dataStart + 12, stsd.dataStart + 16);
      let samples = 0;
      const sttsCount = mp4Buf.readUInt32BE(stts.dataStart + 4);
      for (let i = 0; i < sttsCount; i++) samples += mp4Buf.readUInt32BE(stts.dataStart + 8 + i * 8);
      return { handler, codec, w, h, ts, durSec: du / ts, samples };
    });

    const vide = parsedTracks.find((t) => t.handler === 'vide')!;
    const soun = parsedTracks.find((t) => t.handler === 'soun')!;
    expect(vide.codec).toBe('avc1');
    expect(vide.w).toBe(1280);
    expect(vide.h).toBe(720);
    expect(vide.durSec).toBeCloseTo(8.0, 1);
    expect(vide.samples / vide.durSec).toBeCloseTo(30, 0);
    expect(['mp4a', 'Opus']).toContain(soun.codec);
    expect(soun.ts).toBe(48000);
    expect(soun.durSec).toBeCloseTo(8.0, 1);

    guards.assertClean();
  });

  test('Test 25: Export cancel aborts cleanly (MP4 & GIF), and failure shows Retry Export recovery', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const guards = attachRuntimeGuards(page);
    await openDemoInEditor(page);
    await page.getByRole('button', { name: 'Keep a copy' }).click();
    await expect(page.getByRole('button', { name: 'Keep a copy' })).toHaveCount(0);
    await page.getByRole('button', { name: /Export Video/i }).click();

    // 1. Cancel MP4 export mid-flight & retry
    await page.getByRole('button', { name: 'MP4 Video', exact: true }).click();
    await page.getByRole('button', { name: '1080p', exact: true }).click();
    await page.getByRole('button', { name: '60 fps', exact: true }).click();
    await page.getByRole('button', { name: /Export MP4 Video/i }).click();
    await page.getByRole('button', { name: 'Cancel Export' }).waitFor({ state: 'visible', timeout: 15_000 });
    await page.getByRole('button', { name: 'Cancel Export' }).click();
    await expect(page.getByText('Export cancelled')).toBeVisible({ timeout: 8_000 });

    // Cancel GIF export mid-flight & retry successfully
    await page.getByRole('button', { name: 'GIF', exact: true }).click();
    await page.getByRole('button', { name: '480px', exact: true }).click();
    await page.getByRole('button', { name: /Export Animated GIF/i }).click();
    await page.getByRole('button', { name: 'Cancel Export' }).waitFor({ state: 'visible', timeout: 15_000 });
    await page.getByRole('button', { name: 'Cancel Export' }).click();
    await expect(page.getByText('Export cancelled')).toBeVisible({ timeout: 5_000 });

    const gifRetryDlP = page.waitForEvent('download', { timeout: 90_000 });
    await page.getByRole('button', { name: /Export Animated GIF/i }).click();
    const gifRetryDl = await gifRetryDlP;
    expect(gifRetryDl.suggestedFilename()).toMatch(/\.gif$/i);

    // 2. Failure state shows inline error + Retry Export button (e.g. missing media blob)
    await page.getByRole('button', { name: 'New Export' }).click();
    await page.getByRole('button', { name: 'MP4 Video', exact: true }).click();
    await page.getByRole('button', { name: '720p', exact: true }).click();
    await page.getByRole('button', { name: '30 fps', exact: true }).click();

    // Delete mediaBlobs to trigger genuine missing-media export failure
    await page.evaluate(async () => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('mediaBlobs', 'readwrite');
          tx.objectStore('mediaBlobs').clear();
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
        };
      });
    });

    await page.getByRole('button', { name: /Export MP4 Video/i }).click();
    await expect(page.getByRole('button', { name: /Retry Export/i })).toBeVisible({ timeout: 10_000 });

    guards.assertClean();
  });

  test('Test 26: Zero external network requests across Landing, Demo, Editor, PNG & MP4 export and verified upload meter', async ({
    page,
    baseURL,
  }, testInfo) => {
    test.setTimeout(120_000);
    const guards = attachRuntimeGuards(page);
    const origin = new URL(baseURL!).origin;
    const externalRequests: string[] = [];

    page.on('request', (req) => {
      const url = req.url();
      if (
        !url.startsWith(origin) &&
        !url.startsWith('blob:') &&
        !url.startsWith('data:')
      ) {
        externalRequests.push(`${req.method()} ${url}`);
      }
    });

    await openDemoInEditor(page);
    await page.getByRole('button', { name: /Magic Polish/i }).click();
    await expect(page.getByText(/Magic Polish:/i)).toBeVisible({ timeout: 25_000 });

    await page.getByRole('button', { name: /Export Video/i }).click();
    const pngP = page.waitForEvent('download', { timeout: 25_000 });
    await page.getByRole('button', { name: /PNG Frame/i }).click();
    await pngP;

    await page.getByRole('button', { name: 'MP4 Video', exact: true }).click();
    await page.getByRole('button', { name: '720p', exact: true }).click();
    await page.getByRole('button', { name: '30 fps', exact: true }).click();
    const mp4P = page.waitForEvent('download', { timeout: 90_000 });
    await page.getByRole('button', { name: /Export MP4 Video/i }).click();
    const mp4 = await mp4P;
    await mp4.saveAs(path.join(testInfo.outputDir, mp4.suggestedFilename()));

    expect(externalRequests).toEqual([]);

    // Close ExportModal cleanly and return to Landing in the same SPA session so live networkAudit counter persists
    await page.locator('div.fixed.inset-0.z-50 button:has(svg.lucide-x)').first().click();
    await page.getByTitle('Back to Projects').click();
    await page.getByRole('button', { name: 'Resources', exact: true }).click();
    await expect(page.getByTestId('upload-audit-badge')).toHaveAccessibleName(/No video uploads/i);
    await page.getByTestId('upload-audit-badge').click();
    await expect(page.getByText(/0 B uploaded via fetch\/XHR/i)).toBeVisible();
    await page.keyboard.press('Escape');

    guards.assertClean();
  });

  test('Test 27: Privacy Mosaic/Blur renders 100% opaque at mask edge (no spring fade leak) & respects Source Crop in PNG export', async ({
    page,
  }, testInfo) => {
    const guards = attachRuntimeGuards(page);
    await openDemoInEditor(page);

    // Move playhead to ~4.0s (bright Confirm Edge Deployment modal centered over 0.35..0.61), apply Source Crop, and capture Control PNG
    const ruler = page.getByTestId('timeline-ruler');
    const rBox = await ruler.boundingBox();
    expect(rBox).not.toBeNull();
    if (rBox) {
      await page.mouse.click(rBox.x + rBox.width * 0.5, rBox.y + rBox.height / 2);
    }

    await page.getByRole('button', { name: 'Frame', exact: true }).click();
    await page.getByRole('button', { name: 'Hide Windows Taskbar', exact: true }).click();

    // Capture unmasked control PNG at t ~ 4.0s
    await page.getByRole('button', { name: /Export Video/i }).click();
    const ctrlDlP = page.waitForEvent('download', { timeout: 25_000 });
    await page.getByRole('button', { name: /PNG Frame/i }).click();
    const ctrlDl = await ctrlDlP;
    const ctrlPath = path.join(testInfo.outputDir, 'ctrl.png');
    await ctrlDl.saveAs(ctrlPath);
    const ctrlB64 = (await fs.readFile(ctrlPath)).toString('base64');
    await page.locator('div.fixed.inset-0.z-50 button:has(svg.lucide-x)').first().click();

    // Add Mosaic Box starting right at current playhead (startTimeMs === currentTimeMs)
    await page.getByRole('button', { name: 'Overlays', exact: true }).click();
    await page.getByRole('button', { name: /Mosaic Box/i }).click();

    await page.getByRole('button', { name: /Export Video/i }).click();
    const pngDlP = page.waitForEvent('download', { timeout: 25_000 });
    await page.getByRole('button', { name: /PNG Frame/i }).click();
    const pngDl = await pngDlP;
    const pngPath = path.join(testInfo.outputDir, pngDl.suggestedFilename());
    await pngDl.saveAs(pngPath);
    const pngB64 = (await fs.readFile(pngPath)).toString('base64');

    // Measure diff across the Mosaic Box region (x:0.36..0.58, y:0.37..0.48) vs control frame:
    // Previously `anim <= 0.03` skipped drawing privacy masks at startTimeMs completely (zero redaction!).
    const maskEffect = await page.evaluate(
      async ({ ctrl, masked }) => {
        const load = async (b64: string) => {
          const img = new Image();
          img.src = `data:image/png;base64,${b64}`;
          await new Promise<void>((r) => {
            img.onload = () => r();
          });
          const c = document.createElement('canvas');
          c.width = img.width;
          c.height = img.height;
          const ctx = c.getContext('2d')!;
          ctx.drawImage(img, 0, 0);
          return ctx.getImageData(
            Math.floor(img.width * 0.36),
            Math.floor(img.height * 0.37),
            Math.floor(img.width * 0.22),
            Math.floor(img.height * 0.11)
          ).data;
        };
        const a = await load(ctrl);
        const b = await load(masked);
        let diffSum = 0;
        for (let i = 0; i < a.length; i += 4) {
          diffSum +=
            Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
        }
        return diffSum / (a.length / 4);
      },
      { ctrl: ctrlB64, masked: pngB64 }
    );

    expect(maskEffect).toBeGreaterThan(2.5);
    guards.assertClean();
  });

  test('Test 28: Security validation on .framely import, extension manifest, desktop bridge Origin guard, and CSP headers', async ({
    page,
  }, testInfo) => {
    const guards = attachRuntimeGuards(page);
    await page.goto('/');

    // 1. Craft malicious .framely ZIP with __proto__ pollution + negative media width + text/html MIME
    const encoder = new TextEncoder();
    const badJson = encoder.encode(
      '{"format":"framely-archive","version":1,"project":{"__proto__":{"polluted":true},"title":"Evil","media":{"screenBlobId":"s1","width":-100,"height":720,"durationMs":1000},"clips":[{"id":"c1","sourceStartMs":0,"sourceEndMs":1000,"speed":1}]}}'
    );
    const badMedia = encoder.encode('<script>alert(1)</script>');
    const badIdx = encoder.encode('{"s1":"text/html"}');

    // Minimal uncompressed store-mode ZIP builder
    const crcTable = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[i] = c >>> 0;
    }
    const crc32 = (b: Uint8Array) => {
      let c = 0xffffffff;
      for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 0xff] ^ (c >>> 8);
      return (c ^ 0xffffffff) >>> 0;
    };
    const entries = [
      { name: 'project.json', data: badJson },
      { name: 'media/s1', data: badMedia },
      { name: 'media-index.json', data: badIdx },
    ];
    const chunks: Buffer[] = [];
    const centrals: Buffer[] = [];
    let offset = 0;
    for (const ent of entries) {
      const nb = Buffer.from(ent.name, 'utf8');
      const db = Buffer.from(ent.data);
      const crc = crc32(db);
      const lh = Buffer.alloc(30 + nb.length);
      lh.writeUInt32LE(0x04034b50, 0);
      lh.writeUInt16LE(20, 4);
      lh.writeUInt16LE(0x0800, 6);
      lh.writeUInt16LE(0, 8);
      lh.writeUInt32LE(crc, 14);
      lh.writeUInt32LE(db.length, 18);
      lh.writeUInt32LE(db.length, 22);
      lh.writeUInt16LE(nb.length, 26);
      nb.copy(lh, 30);
      chunks.push(lh, db);

      const ch = Buffer.alloc(46 + nb.length);
      ch.writeUInt32LE(0x02014b50, 0);
      ch.writeUInt16LE(20, 4);
      ch.writeUInt16LE(20, 6);
      ch.writeUInt16LE(0x0800, 8);
      ch.writeUInt32LE(crc, 16);
      ch.writeUInt32LE(db.length, 20);
      ch.writeUInt32LE(db.length, 24);
      ch.writeUInt16LE(nb.length, 28);
      ch.writeUInt32LE(offset, 42);
      nb.copy(ch, 46);
      centrals.push(ch);
      offset += lh.length + db.length;
    }
    const cdSize = centrals.reduce((s, b) => s + b.length, 0);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(cdSize, 12);
    eocd.writeUInt32LE(offset, 16);

    await fs.mkdir(testInfo.outputDir, { recursive: true });
    const maliciousZipPath = path.join(testInfo.outputDir, 'malicious.framely');
    await fs.writeFile(maliciousZipPath, Buffer.concat([...chunks, ...centrals, eocd]));

    await page.locator('input[type="file"]').setInputFiles(maliciousZipPath);
    await expect(page.getByText(/Invalid|Unsafe|Unsupported|Corrupted/i).first()).toBeVisible({
      timeout: 10_000,
    });

    const dbEmpty = await page.evaluate(async () => {
      return await new Promise<boolean>((resolve, reject) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['projects', 'mediaBlobs'], 'readonly');
          let p = 0;
          let m = 0;
          tx.objectStore('projects').count().onsuccess = (e) => {
            p = (e.target as IDBRequest<number>).result;
          };
          tx.objectStore('mediaBlobs').count().onsuccess = (e) => {
            m = (e.target as IDBRequest<number>).result;
          };
          tx.oncomplete = () => {
            db.close();
            resolve(p === 0 && m === 0);
          };
        };
      });
    });
    expect(dbEmpty).toBe(true);

    // 2. Verify extension manifest excludes wildcard https://*/* and restricts to Framely origins
    const manifestJson = JSON.parse(await fs.readFile(path.resolve('extension', 'manifest.json'), 'utf8'));
    const extMatches: string[] = manifestJson.externally_connectable?.matches ?? [];
    expect(extMatches).toContain('https://framely.works/*');
    expect(extMatches).not.toContain('https://*/*');

    // 3. Verify Desktop Bridge validates Origin header against trusted hosts
    const bridgePy = await fs.readFile(path.resolve('desktop-bridge', 'framely_bridge.py'), 'utf8');
    expect(bridgePy).toContain('is_allowed_origin');
    expect(bridgePy).toContain('framely.works');

    // 4. Verify dist/_headers contains CSP & security headers
    const headersText = await fs.readFile(path.resolve('dist', '_headers'), 'utf8');
    expect(headersText).toContain('Content-Security-Policy:');
    expect(headersText).toContain('X-Content-Type-Options: nosniff');

    guards.assertClean();
  });

  test('Test 29: Keyboard navigation — project card Enter opens editor, Escape & ARIA close modals cleanly', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await openDemoInEditor(page);
    await page.getByRole('button', { name: 'Keep a copy' }).click();
    await expect(page.getByRole('button', { name: 'Keep a copy' })).toHaveCount(0);

    // 1. Export modal has role=dialog, accessible close button, and closes on Escape
    await page.getByRole('button', { name: /Export Video/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByLabel('Close export modal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    // 2. Shortcuts modal opens with ?, has role=dialog, lists Ctrl+S, and closes on Escape
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText(/Save project locally/i)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    // 3. Project card on LandingPage is keyboard-focusable and opens with Enter
    await page.getByTitle('Back to Projects').click();
    const projectCard = page.locator('[data-testid^="project-card-"]').first();
    await expect(projectCard).toBeVisible();
    await projectCard.getByRole('button', { name: /^Open project / }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 15_000 });

    // 4. Extension modal & Diagnostics modal both support role=dialog + Escape
    await page.getByTitle('Back to Projects').click();
    await page.getByRole('button', { name: 'Studio tools and companion options' }).click();
    await page.getByRole('menuitem', { name: 'Cursor tracking extension' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    await page.getByRole('button', { name: 'Resources', exact: true }).press('Enter');
    await page.getByRole('button', { name: /Engine Status/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    guards.assertClean();
  });

  test('Test 30: Actionable offline/OCR/import error messages & accurate desktop unsupported-capture banner', async ({
    page,
    baseURL,
  }, testInfo) => {
    test.setTimeout(90_000);
    const guards = attachRuntimeGuards(page);

    // 1. Desktop browser without getDisplayMedia must NOT display mobile "open on your laptop" copy
    const noCapCtx = await page.context().browser()!.newContext({ viewport: { width: 1366, height: 768 } });
    await noCapCtx.addInitScript(() => {
      if (navigator.mediaDevices) {
        Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
          value: undefined,
          configurable: true,
        });
      }
    });
    const noCapPage = await noCapCtx.newPage();
    await noCapPage.goto(baseURL!);
    await expect(noCapPage.getByText(/Limited Browser Media Support Detected/i)).toBeVisible();
    await expect(noCapPage.getByTestId('mobile-showcase-cta')).toHaveCount(0);

    // 1b. Mobile viewport without getDisplayMedia hides Start recording and offers genuine camera recording + screen-recorder import copy
    await noCapPage.setViewportSize({ width: 390, height: 844 });
    await expect(noCapPage.getByTestId('mobile-showcase-cta')).toBeVisible();
    await expect(noCapPage.getByTestId('mobile-showcase-cta').getByRole('button', { name: /Start recording/i })).toHaveCount(0);
    await expect(noCapPage.getByTestId('mobile-record-camera-btn')).toBeVisible();
    await expect(noCapPage.getByText(/Record your camera directly here|built-in screen recorder and import/i)).toBeVisible();
    await noCapPage.getByTestId('mobile-copy-link-btn').click();
    await noCapCtx.close();

    // 2. Non-video file drop gives clear supported-formats error message
    await page.goto('/');
    await fs.mkdir(testInfo.outputDir, { recursive: true });
    const txtPath = path.join(testInfo.outputDir, 'notes.txt');
    await fs.writeFile(txtPath, 'not a video');
    await page.locator('input[type="file"]').setInputFiles(txtPath);
    await expect(page.getByText(/MP4, WebM, MOV/i).first()).toBeVisible({ timeout: 8_000 });

    // 3. Offline OCR scan must surface OCR unavailable error cleanly (no worker crash or false "No sensitive text")
    await openDemoInEditor(page);
    await page.getByRole('button', { name: 'Overlays', exact: true }).click();
    await page.context().setOffline(true);
    try {
      await page.getByRole('button', { name: /Scan Frame for Emails/i }).click();
      await expect(page.getByText(/OCR.*unavailable|offline|manually/i).first()).toBeVisible({
        timeout: 15_000,
      });
    } finally {
      await page.context().setOffline(false);
    }

    guards.assertClean();
  });

  test('Test 31: Common screen sizes (1920x1080, 1366x768, 1280x720, 768x1024, 390x844) render without overflow or offscreen buttons', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);

    for (const vp of [
      { width: 1920, height: 1080 },
      { width: 1366, height: 768 },
      { width: 1280, height: 720 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/');
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(overflow, `Landing overflow at ${vp.width}x${vp.height}`).toBe(false);
    }

    // Check the editor with its default open inspector across desktop and narrow layouts.
    await page.setViewportSize({ width: 1366, height: 768 });
    await openDemoInEditor(page);

    for (const vp of [
      { width: 1920, height: 1080 },
      { width: 1280, height: 720 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      const exportBtn = page.getByRole('button', { name: /Export Video/i });
      await expect(exportBtn).toBeVisible();
      const box = await exportBtn.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width + 1);
      const preview = await page.getByTestId('preview-stage-frame').boundingBox();
      expect(preview?.height ?? 0).toBeGreaterThan(60);

      const editorOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(editorOverflow, `Editor overflow at ${vp.width}x${vp.height}`).toBe(false);
    }

    // Verify ExportModal fits vertically inside 1280x720 laptop screen
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByRole('button', { name: /Export Video/i }).click();
    const modalBox = await page.getByRole('dialog').boundingBox();
    expect(modalBox).not.toBeNull();
    expect(modalBox!.height).toBeLessThanOrEqual(720);

    guards.assertClean();
  });

  test('Test 32: Pre-rendered homepage HTML has readable content, aligned versions, docs, and CI workflow', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);

    // 1. Raw HTTP response contains semantic readable homepage content before JS executes
    const htmlRes = await page.request.get('/');
    expect(htmlRes.status()).toBe(200);
    const html = await htmlRes.text();
    expect(html).toContain('<h1');
    expect(html).toContain('Great recordings. Even better results.');
    expect(html).toContain('<noscript>');

    // 2. React mounts cleanly without errors on top of pre-rendered content
    await page.goto('/');
    await expect(page.getByRole('button', { name: /Try the demo/i }).first()).toBeVisible();

    // 3. Version & security architecture parity across package.json, extension sources, packaged ZIP, diagnostics, and error boundary
    const pkg = JSON.parse(await fs.readFile(path.resolve('package.json'), 'utf8'));
    const extManifestRaw = await fs.readFile(path.resolve('extension', 'manifest.json'), 'utf8');
    const extManifest = JSON.parse(extManifestRaw) as {
      version: string;
      permissions: string[];
      optional_host_permissions?: string[];
      externally_connectable?: { matches?: string[] };
      content_scripts?: Array<{ matches?: string[]; js?: string[] }>;
    };
    const extBridge = await fs.readFile(path.resolve('extension', 'studioBridge.js'), 'utf8');
    const extBackground = await fs.readFile(path.resolve('extension', 'background.js'), 'utf8');
    const extContent = await fs.readFile(path.resolve('extension', 'content.js'), 'utf8');
    const extZipBuf = await fs.readFile(path.resolve('public', 'downloads', 'cursor-companion-extension.zip'));
    const diagSrc = await fs.readFile(
      path.resolve('src', 'components', 'common', 'DiagnosticsModal.tsx'),
      'utf8'
    );
    const errSrc = await fs.readFile(
      path.resolve('src', 'components', 'common', 'StudioErrorBoundary.tsx'),
      'utf8'
    );

    // Companion releases are independent. Keep the verified security hotfix.
    expect(extManifest.version).toBe('2.1.1');
    expect(extBridge).toContain(`version: '${extManifest.version}'`);
    const appVersion = await fs.readFile('src/config/appVersion.ts', 'utf8');
    const lock = JSON.parse(await fs.readFile('package-lock.json', 'utf8'));
    expect(appVersion).toContain(`'${pkg.version}'`);
    expect(lock.version).toBe(pkg.version);
    expect(lock.packages[''].version).toBe(pkg.version);
    expect(extManifest.content_scripts).toEqual([
      {
        matches: ['https://framely.works/*'],
        js: ['studioBridge.js'],
        run_at: 'document_idle',
        all_frames: false,
      },
    ]);
    expect(extManifest.externally_connectable?.matches).toEqual(['https://framely.works/*']);
    expect(extManifest.permissions).not.toContain('<all_urls>');
    expect(extManifest.permissions).not.toContain('*://*/*');
    expect(extManifest.optional_host_permissions).toContain('<all_urls>');
    expect(extBackground).toContain('chrome.scripting.executeScript');
    expect(extBackground).toContain("files: ['content.js']");
    expect(extContent).toContain('teardown');

    for (const forbiddenOrigin of ['framely.pages.dev', 'framely-studio.workers.dev', 'www.framely.works']) {
      expect(extManifestRaw).not.toContain(forbiddenOrigin);
      expect(extBridge).not.toContain(forbiddenOrigin);
      expect(extBackground).not.toContain(forbiddenOrigin);
    }

    // Verify packaged extension ZIP entry payloads match current source files
    const { inflateRawSync } = await import('node:zlib');
    const readZipEntries = (buf: Buffer): Map<string, string> => {
      const entries = new Map<string, string>();
      let offset = 0;
      while (offset + 30 <= buf.length && buf.readUInt32LE(offset) === 0x04034b50) {
        const compLen = buf.readUInt32LE(offset + 18);
        const nameLen = buf.readUInt16LE(offset + 26);
        const extraLen = buf.readUInt16LE(offset + 28);
        const nameStart = offset + 30;
        const dataStart = nameStart + nameLen + extraLen;
        const name = buf.subarray(nameStart, nameStart + nameLen).toString('utf8');
        const method = buf.readUInt16LE(offset + 8);
        const raw = buf.subarray(dataStart, dataStart + compLen);
        const content = (method === 8 ? inflateRawSync(raw) : raw).toString('utf8');
        entries.set(name, content);
        offset = dataStart + compLen;
      }
      return entries;
    };
    const zipEntries = readZipEntries(extZipBuf);
    const normLf = (s: string) => s.replace(/\r\n/g, '\n');
    expect(zipEntries.get('manifest.json')).toBe(normLf(extManifestRaw));
    expect(zipEntries.get('studioBridge.js')).toBe(normLf(extBridge));
    expect(zipEntries.get('background.js')).toBe(normLf(extBackground));
    expect(zipEntries.get('content.js')).toBe(normLf(extContent));

    expect(diagSrc).not.toContain('Framely V4.0');
    expect(errSrc).not.toContain('Framely V5.0');

    // 4. README Known Limitations + CI workflow present
    const readme = await fs.readFile(path.resolve('README.md'), 'utf8');
    expect(readme).toContain('Known Limitations');
    const ciYml = await fs.readFile(path.resolve('.github', 'workflows', 'ci.yml'), 'utf8');
    expect(ciYml).toContain('npm run typecheck');
    expect(ciYml).toContain('npm run test:e2e');

    guards.assertClean();
  });

  test('Test 33: B03-R3.1 brand assets, SVG favicon, maskable PWA manifest, and responsive overflow', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);

    // 1. Canonical SVG icon uses B03-R3.1 Periwinkle without legacy linearGradient
    const iconSvgRes = await page.request.get('/icon.svg');
    expect(iconSvgRes.status()).toBe(200);
    const iconSvg = await iconSvgRes.text();
    expect(iconSvg).toContain('#596FC9');
    expect(iconSvg).not.toContain('linearGradient');

    // 2. Manifest defines #0C0C0E theme and split any/maskable icons
    const manifestRes = await page.request.get('/manifest.webmanifest');
    expect(manifestRes.status()).toBe(200);
    const manifest = await manifestRes.json();
    expect(manifest.theme_color).toBe('#0C0C0E');
    expect(manifest.background_color).toBe('#0C0C0E');
    expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === 'any')).toBe(true);
    expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true);

    // 3. ICO, Apple Touch Icon, and maskable PNGs return HTTP 200; extension ZIP contains icons
    for (const p of [
      '/favicon.ico',
      '/apple-touch-icon.png',
      '/icon-maskable-192.png',
      '/icon-maskable-512.png',
    ]) {
      const res = await page.request.get(p);
      expect(res.status(), p).toBe(200);
      expect((await res.body()).byteLength).toBeGreaterThan(500);
    }

    const extZip = await page.request.get('/downloads/cursor-companion-extension.zip');
    expect(extZip.status()).toBe(200);
    const extZipText = (await extZip.body()).toString('latin1');
    expect(extZipText).toContain('icons/icon-16.png');
    expect(extZipText).toContain('icons/icon-128.png');

    // 4. Responsive layout checks & zero broken images across desktop, tablet, and mobile viewports
    for (const vp of [
      { width: 1440, height: 900 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/');
      const home = page.getByRole('link', { name: 'Framely home', exact: true });
      await expect(home).toBeInViewport({ ratio: 1 });
      await expect(home.getByRole('img', { name: 'Framely', exact: true })).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow, `horizontal overflow at ${vp.width}x${vp.height}`).toBe(false);
      await page.evaluate(async () => {
        for (const img of Array.from(document.querySelectorAll('img'))) {
          img.scrollIntoView({ behavior: 'instant' });
          if (!img.complete) {
            await new Promise<void>((res) => {
              img.addEventListener('load', () => res(), { once: true });
              img.addEventListener('error', () => res(), { once: true });
              setTimeout(res, 4000);
            });
          }
        }
        window.scrollTo(0, 0);
      });
      const brokenImgs = await page.evaluate(() =>
        Array.from(document.querySelectorAll('img')).filter((img) => !img.complete || img.naturalWidth === 0).length
      );
      expect(brokenImgs).toBe(0);
    }

    guards.assertClean();
  });

  test('Test 34: Support Framely modal, verified UPI QR/URI, BMaC, and Help/Tour work across entry points', async ({
    page,
    context,
    browserName,
  }) => {
    const guards = attachRuntimeGuards(page);
    if (browserName === 'chromium') {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    } else {
      // These engines do not grant programmatic clipboard reads in Playwright.
      // Observe the actual write from the click without replacing its outcome.
      await page.addInitScript(() => {
        const write = navigator.clipboard.writeText.bind(navigator.clipboard);
        navigator.clipboard.writeText = async (text) => {
          await write(text);
          Object.assign(window, { lastClipboardWrite: text });
        };
      });
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');

    const headerSupport = page.getByTestId('nav-support-btn');
    const footerSupport = page.getByTestId('footer-support-btn');
    const supportDialog = page.getByRole('dialog', { name: 'Support Framely' });
    await headerSupport.press('Enter');
    await expect(supportDialog).toBeVisible();
    await expect(supportDialog.getByRole('button', { name: 'Close Support Framely' })).toBeFocused();
    await expect(supportDialog.getByText(/free, ad-free, and open source/i)).toBeVisible();
    await expect(supportDialog.getByTestId('support-bmac-link')).toHaveAttribute(
      'href',
      'https://buymeacoffee.com/framely'
    );
    await expect(supportDialog.getByTestId('support-upi-id')).toHaveText('rhythmsanghi06@pingpay');
    const upiHref = await supportDialog.getByTestId('open-upi-app-link').getAttribute('href');
    expect(upiHref).toContain('upi://pay?');
    expect(upiHref).toContain('pa=rhythmsanghi06%40pingpay');
    expect(upiHref).toContain('pn=RHYTHM+SANGHI');

    const qr = supportDialog.getByTestId('support-qr-img');
    await expect(qr).toHaveCount(0);
    await supportDialog.getByRole('button', { name: 'Show QR code' }).press('Enter');
    await expect(supportDialog.getByRole('button', { name: 'Hide QR code' })).toBeFocused();
    await qr.evaluate((image: HTMLImageElement) => image.decode());
    expect((await qr.boundingBox())!.width).toBeGreaterThanOrEqual(250);
    await page.keyboard.press('Escape');
    await expect(supportDialog).toHaveCount(0);
    await expect(headerSupport).toBeFocused();

    await page.setViewportSize({ width: 390, height: 480 });
    await expect(page.getByRole('button', { name: 'Open navigation menu' })).toBeInViewport();
    await footerSupport.click();
    const sheet = (await supportDialog.boundingBox())!;
    expect(sheet.y + sheet.height).toBeCloseTo(480, 0);
    await expect(qr).toHaveCount(0);
    await supportDialog.getByRole('button', { name: 'Show QR code' }).click();
    expect((await qr.boundingBox())!.width).toBeGreaterThanOrEqual(224);
    await qr.scrollIntoViewIfNeeded();
    await expect(qr).toBeInViewport();
    await supportDialog.getByRole('button', { name: 'Hide QR code' }).click();

    const copyButton = supportDialog.getByTestId('copy-upi-btn');
    await copyButton.click();
    await expect(copyButton).toHaveText('Copied');
    await expect(supportDialog.getByRole('status')).toHaveText('UPI ID copied to clipboard.');
    const copied = browserName === 'chromium'
      ? await page.evaluate(() => navigator.clipboard.readText())
      : await page.evaluate(() => (window as Window & { lastClipboardWrite?: string }).lastClipboardWrite);
    expect(copied).toBe('rhythmsanghi06@pingpay');
    await page.evaluate(() => {
      const writeText = navigator.clipboard.writeText.bind(navigator.clipboard);
      navigator.clipboard.writeText = () => {
        navigator.clipboard.writeText = writeText;
        return Promise.reject(new Error('Permission denied'));
      };
    });
    await copyButton.click();
    const manualId = supportDialog.getByRole('textbox', { name: 'UPI ID' });
    await expect(manualId).toBeFocused();
    await expect(manualId).toHaveValue('rhythmsanghi06@pingpay');
    const selection = await manualId.evaluate((input: HTMLInputElement) =>
      input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0));
    expect(selection).toBe('rhythmsanghi06@pingpay');

    await page.keyboard.press('Tab');
    await expect(supportDialog.getByTestId('copy-upi-btn')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(footerSupport).toBeFocused();
    await page.setViewportSize({ width: 1280, height: 800 });

    // 3. Editor Help menu -> Quick Studio Tour + Support Framely
    await openDemoInEditor(page, 'controls');
    await page.getByTestId('editor-help-menu-trigger').click();
    await page.getByRole('menuitem', { name: /Quick Studio Tour/i }).click();
    const tourDialog = page.getByRole('dialog', { name: /Quick Studio Tour/i });
    await expect(tourDialog).toBeVisible();
    await tourDialog.getByRole('button', { name: /Next step/i }).click();
    await expect(tourDialog.getByText(/2\. Target Spring Zooms/i)).toBeVisible();
    await tourDialog.getByRole('button', { name: /Open Zoom Controls/i }).click();
    await expect(tourDialog).toHaveCount(0);

    await page.getByTestId('editor-help-menu-trigger').click();
    await page.getByRole('menuitem', { name: /Support Framely/i }).click();
    await expect(supportDialog).toBeVisible();
    await page.keyboard.press('Escape');

    guards.assertClean();
  });

  test('Test 35: Storage breakdown, eviction caveat, preview quality toggle, AI cache clear, and legacy hydration', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    // Create demo project and inject a simulated cached Whisper model cache entry
    await openDemoInEditor(page);
    await page.getByRole('button', { name: 'Keep a copy' }).click();
    await expect(page.getByRole('button', { name: 'Keep a copy' })).toHaveCount(0);

    // Verify adaptive preview quality cycles cleanly while keeping canvas valid
    const canvas = page.locator('canvas').first();
    const autoDims = await canvas.evaluate((c) => ({
      w: (c as HTMLCanvasElement).width,
      h: (c as HTMLCanvasElement).height,
    }));
    await page.getByTestId('preview-quality-toggle').click();
    await expect(page.getByTestId('preview-quality-toggle')).toHaveText('720p');
    await page.getByTestId('preview-quality-toggle').click();
    await expect(page.getByTestId('preview-quality-toggle')).toHaveText('480p');
    const fastDims = await canvas.evaluate((c) => ({
      w: (c as HTMLCanvasElement).width,
      h: (c as HTMLCanvasElement).height,
    }));
    expect(fastDims.w).toBeLessThanOrEqual(autoDims.w);
    expect(fastDims.h).toBeLessThan(autoDims.h);
    await page.getByTestId('preview-quality-toggle').click();

    // Verify Inspector slider ARIA label accessibility (Frame tab exposes Padding slider)
    await page.getByRole('button', { name: 'Frame', exact: true }).click();
    const paddingSlider = page.getByRole('slider', { name: /Padding/i });
    await expect(paddingSlider).toBeVisible();

    // Verify AI Cache status and safe AI cache clear without touching user recordings
    await page.evaluate(async () => {
      const cache = await caches.open('transformers-cache');
      await cache.put(
        'https://huggingface.co/onnx-community/whisper-tiny.en/resolve/main/config.json',
        new Response('{"model_type":"whisper"}', {
          headers: { 'content-type': 'application/json', 'content-length': '24' },
        })
      );
    });
    await page.getByRole('button', { name: 'Captions', exact: true }).click();
    await expect(page.getByTestId('whisper-cache-status')).toContainText(/Ready offline/i);
    await page.getByTestId('clear-ai-cache-btn').click();
    await expect(page.getByTestId('whisper-cache-status')).not.toContainText(/Ready offline/i);

    // Seed a legacy pre-redesign project stripped of V2 optional fields and open it cleanly
    await page.evaluate(async () => {
      const dbReq = indexedDB.open('ScreenStudioWebDB');
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        dbReq.onsuccess = () => resolve(dbReq.result);
        dbReq.onerror = () => reject(dbReq.error);
      });
      const tx = db.transaction(['projects'], 'readwrite');
      const store = tx.objectStore('projects');
      const all = await new Promise<Array<Record<string, unknown>>>((resolve) => {
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result as Array<Record<string, unknown>>);
      });
      const base = all[0];
      const legacyProject: Record<string, unknown> = {
        id: 'proj_legacy_v1_fixture',
        title: 'Legacy Pre-Redesign Project',
        createdAt: Date.now() - 86400000,
        updatedAt: Date.now() - 3600000,
        media: base.media,
        clips: base.clips,
        zoomSegments: base.zoomSegments,
        canvasStyle: {
          aspectRatio: '16:9',
          backgroundType: 'gradient',
          gradientId: 'obsidian-night',
          solidColor: '#0C0C0E',
          customImageBlur: 0,
          noiseEnabled: false,
          paddingPercent: 8,
          borderRadius: 16,
          shadowIntensity: 0.7,
          insetBorder: false,
          macWindowChrome: true,
        },
        webcamConfig: { enabled: false },
        audioConfig: { muted: false, volume: 1 },
      };
      store.put(legacyProject);
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    });

    await page.goto('/');
    await expect(page.getByTestId('project-card-proj_legacy_v1_fixture')).toBeVisible({
      timeout: 15_000,
    });

    // Verify Storage Breakdown panel & honest eviction warning
    await page.getByRole('button', { name: /Manage local cache/i }).click();
    const storagePanel = page.getByTestId('storage-management-panel');
    await expect(storagePanel).toBeVisible();
    await expect(storagePanel).toContainText('Legacy Pre-Redesign Project');
    await expect(storagePanel).toContainText(/long-term backups|browser-wide estimate/i);

    // Reopen legacy fixture into Editor without hydration errors
    await page.getByTestId('project-card-proj_legacy_v1_fixture').click();
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({
      timeout: 20_000,
    });

    guards.assertClean();
  });

  test('Test 36: Public SEO endpoints (robots.txt, sitemap.xml, canonical) & focused export completion', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    const robotsRes = await page.request.get('/robots.txt');
    expect(robotsRes.status()).toBe(200);
    expect(await robotsRes.text()).toContain('Sitemap: https://framely.works/sitemap.xml');

    const sitemapRes = await page.request.get('/sitemap.xml');
    expect(sitemapRes.status()).toBe(200);
    expect(await sitemapRes.text()).toContain('https://framely.works/');

    await openDemoInEditor(page, 'decoded frames');
    const canonicalHref = await page.locator('link[rel="canonical"]').getAttribute('href');
    expect(canonicalHref).toBe('https://framely.works/');

    await page.getByRole('button', { name: /Export Video/i }).click();
    await page.getByRole('button', { name: /^GIF$/i }).click();
    await page.getByRole('button', { name: /Export Animated GIF/i }).click();
    const result = page.getByRole('dialog', { name: 'Export Complete' });
    await expect(result).toBeVisible({ timeout: 90_000 });
    await expect(result.getByRole('button', { name: 'Download Again' })).toBeVisible();
    await expect(result.getByRole('button', { name: 'New Export' })).toBeVisible();
    await expect(result.getByTestId('export-support-card')).toHaveCount(0);
    await page.keyboard.press('Escape');

    guards.assertClean();
  });

  test('Test 37: Phase 7 hardening — duplicate non-overwriting .framely import, truncated guard, missing media alert, no-encoder banner, bridge allowlist', async ({
    page,
    baseURL,
  }, testInfo) => {
    const guards = attachRuntimeGuards(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    // 1. Honest banner when BOTH VideoEncoder and MediaRecorder are unavailable
    const noEncCtx = await page.context().browser()!.newContext({ viewport: { width: 1280, height: 800 } });
    await noEncCtx.addInitScript(() => {
      Object.defineProperty(window, 'VideoEncoder', { value: undefined, configurable: true });
      Object.defineProperty(window, 'MediaRecorder', { value: undefined, configurable: true });
    });
    const noEncPage = await noEncCtx.newPage();
    await noEncPage.goto(baseURL!);
    await expect(
      noEncPage.getByText(/Video encoding \(WebCodecs and MediaRecorder\) is unavailable/i)
    ).toBeVisible();
    await noEncCtx.close();

    // 2. Truncated (<22B) .framely import fails cleanly without leaking DB records
    await page.goto('/');
    await fs.mkdir(testInfo.outputDir, { recursive: true });
    const tinyPath = path.join(testInfo.outputDir, 'tiny.framely');
    await fs.writeFile(tinyPath, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]));
    await page.locator('input[type="file"]').setInputFiles(tinyPath);
    await expect(page.getByText(/empty or truncated/i).first()).toBeVisible({ timeout: 8_000 });

    // 3. Export demo to .framely, import twice -> creates distinct non-overwriting copy (2 projects)
    await openDemoInEditor(page);
    await page.getByRole('button', { name: 'Keep a copy' }).click();
    await expect(page.getByRole('button', { name: 'Keep a copy' })).toHaveCount(0);
    const dlPromise = page.waitForEvent('download', { timeout: 25_000 });
    await page.getByRole('button', { name: /\.framely/i }).click();
    const archiveDl = await dlPromise;
    const archivePath = path.join(testInfo.outputDir, 'dup-test.framely');
    await archiveDl.saveAs(archivePath);

    await page.getByRole('button', { name: /Back to Projects/i }).click();
    await page.locator('input[type="file"]').setInputFiles(archivePath);
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });
    await page.getByRole('button', { name: /Back to Projects/i }).click();
    await expect(page.locator('[data-testid^="project-card-"]')).toHaveCount(2);

    // 4. Missing IndexedDB blob surfaces readable preview error alert instead of endless loading
    await page.evaluate(async () => {
      const req = indexedDB.open('ScreenStudioWebDB');
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction(['mediaBlobs'], 'readwrite');
      tx.objectStore('mediaBlobs').clear();
      await new Promise<void>((res, rej) => {
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
      db.close();
    });
    await page.locator('[data-testid^="project-card-"]').first().click();
    await expect(page.getByTestId('preview-error-overlay')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('preview-error-overlay')).toContainText(/could not be found/i);

    // 5. Desktop bridge origin allowlist trusts strictly https://framely.works and rejects third-party/obsolete domains
    const bridgePy = await fs.readFile(path.resolve('desktop-bridge', 'framely_bridge.py'), 'utf8');
    expect(bridgePy).not.toContain('host.endswith(".pages.dev")');
    expect(bridgePy).not.toContain('framely.pages.dev');
    expect(bridgePy).not.toContain('framely-studio.workers.dev');
    expect(bridgePy).toContain('https://framely.works');

    // 6. Real public GitHub repository URL wired in footer & unsupported MKV codec surfaces actionable message
    await page.goto('/');
    const ghHref = await page.getByRole('link', { name: 'GitHub repository', exact: true }).first().getAttribute('href');
    expect(ghHref).toBe('https://github.com/Rhythm-Sanghi/Framely');

    const badMkvPath = path.join(testInfo.outputDir, 'unsupported-codec.mkv');
    await fs.writeFile(badMkvPath, Buffer.from('not-a-valid-mkv-stream'));
    await page.locator('input[type="file"]').setInputFiles(badMkvPath);
    await expect(page.getByText(/could not decode/i).first()).toBeVisible({ timeout: 8_000 });

    guards.assertClean();
  });

  test('Test 38: Multi-feature project (Freeze Frame + SRT captions + Privacy Blur + Zoom) exports ~10s non-blank MP4', async ({
    page,
  }, testInfo) => {
    test.setTimeout(240_000);
    const guards = attachRuntimeGuards(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await openDemoInEditor(page);

    // The release sample is shorter than the previous fixture. Verify the freeze adds two seconds.
    const totalTime = page.getByTestId('transport-total-time');
    const seconds = async () => {
      const [minutes, remainder] = (await totalTime.innerText()).split(':').map(Number);
      return minutes * 60 + remainder;
    };
    const originalDuration = await seconds();
    await page.keyboard.press('f');
    await expect.poll(seconds).toBeCloseTo(originalDuration + 2, 1);

    // Import SRT captions
    await fs.mkdir(testInfo.outputDir, { recursive: true });
    const srtPath = path.join(testInfo.outputDir, 'phase7.srt');
    await fs.writeFile(
      srtPath,
      '1\n00:00:00,200 --> 00:00:04,500\nPhase Seven Verified Caption\n\n2\n00:00:05,000 --> 00:00:09,500\nNo Watermarks Local Export\n'
    );
    await page.getByRole('button', { name: 'Captions', exact: true }).click();
    await page.getByTestId('srt-file-input').setInputFiles(srtPath);

    // Add Privacy Blur overlay
    await page.getByRole('button', { name: 'Overlays', exact: true }).click();
    await page.getByRole('button', { name: /Privacy Blur/i }).click();

    // Export 720p30 Draft MP4
    await page.getByRole('button', { name: /Export Video/i }).click();
    await page.getByRole('button', { name: '720p', exact: true }).click();
    await page.getByRole('button', { name: '30 fps', exact: true }).click();
    await page.getByRole('button', { name: 'Draft', exact: true }).click();
    const mp4DlP = page.waitForEvent('download', { timeout: 120_000 });
    await page.getByRole('button', { name: /Export MP4 Video/i }).click();
    const mp4Dl = await mp4DlP;
    const mp4Path = path.join(testInfo.outputDir, 'phase7-multi-feature.mp4');
    await mp4Dl.saveAs(mp4Path);

    // Decode MP4 inside Chromium and check dimensions, ~10s duration, and first/mid/end non-blank frames
    const mp4B64 = (await fs.readFile(mp4Path)).toString('base64');
    const inspectRes = await page.evaluate(async (b64) => {
      const bin = atob(b64);
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([u8], { type: 'video/mp4' }));
      try {
        const v = document.createElement('video');
        v.muted = true;
        v.playsInline = true;
        v.preload = 'auto';
        v.src = url;
        await new Promise<void>((res, rej) => {
          v.onloadeddata = () => res();
          v.onerror = () => rej(new Error('Failed to decode Phase 7 MP4'));
        });
        const c = document.createElement('canvas');
        c.width = v.videoWidth;
        c.height = v.videoHeight;
        const ctx = c.getContext('2d')!;
        const countBright = async (sec: number) => {
          await new Promise<void>((r) => {
            v.onseeked = () => r();
            setTimeout(r, 400);
            v.currentTime = Math.min(sec, Math.max(0.1, v.duration - 0.1));
          });
          ctx.drawImage(v, 0, 0);
          const data = ctx.getImageData(0, 0, c.width, c.height).data;
          let bright = 0;
          for (let i = 0; i < data.length; i += 40) {
            if (data[i] + data[i + 1] + data[i + 2] > 140) bright += 1;
          }
          return bright;
        };
        const bStart = await countBright(0.15);
        const bMid = await countBright(4.5);
        const bEnd = await countBright(v.duration - 0.15);
        return {
          width: v.videoWidth,
          height: v.videoHeight,
          duration: v.duration,
          bStart,
          bMid,
          bEnd,
        };
      } finally {
        URL.revokeObjectURL(url);
      }
    }, mp4B64);

    expect(inspectRes.width).toBe(1280);
    expect(inspectRes.height).toBe(720);
    expect(inspectRes.duration).toBeGreaterThanOrEqual(9.5);
    expect(inspectRes.bStart).toBeGreaterThan(500);
    expect(inspectRes.bMid).toBeGreaterThan(500);
    expect(inspectRes.bEnd).toBeGreaterThan(500);

    guards.assertClean();
  });

  test('Test 39: Audio encoding fallback exports 2-track Opus MP4 when AAC is unsupported and warns cleanly when no audio encoder exists', async ({
    page,
  }, testInfo) => {
    test.setTimeout(240_000);
    const guards = attachRuntimeGuards(page);

    // 1. Force AudioEncoder.isConfigSupported to reject proprietary AAC while allowing Opus
    await page.addInitScript(() => {
      const AE = window.AudioEncoder;
      if (!AE || typeof AE.isConfigSupported !== 'function') return;
      const orig = AE.isConfigSupported.bind(AE);
      AE.isConfigSupported = async (cfg: AudioEncoderConfig) => {
        if (cfg.codec.startsWith('mp4a')) {
          return { supported: false, config: cfg };
        }
        return orig(cfg);
      };
    });

    await openAudioFixtureInEditor(page);
    await page.getByRole('button', { name: /Export Video/i }).click();
    await expect(page.getByTestId('export-opus-audio-notice')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'MP4 Video', exact: true }).click();
    await page.getByRole('button', { name: '720p', exact: true }).click();
    await page.getByRole('button', { name: '30 fps', exact: true }).click();

    const opusDlP = page.waitForEvent('download', { timeout: 90_000 });
    await page.getByRole('button', { name: /Export MP4 Video/i }).click();
    const opusDl = await opusDlP;
    const opusPath = path.join(testInfo.outputDir, `opus-fallback-${opusDl.suggestedFilename()}`);
    await opusDl.saveAs(opusPath);

    // Verify result card explicitly reports Opus audio track & MP4 container holds both vide + soun (Opus)
    await expect(page.getByText(/Measured output:.*Audio \(OPUS\)/i)).toBeVisible({ timeout: 10_000 });

    const mp4Buf = await fs.readFile(opusPath);
    const parseBoxes = (buf: Buffer, start: number, end: number) => {
      const list: { type: string; dataStart: number; end: number }[] = [];
      let p = start;
      while (p + 8 <= end) {
        let sz = buf.readUInt32BE(p);
        const type = buf.toString('ascii', p + 4, p + 8);
        let h = 8;
        if (sz === 1 && p + 16 <= end) {
          sz = Number(buf.readBigUInt64BE(p + 8));
          h = 16;
        } else if (sz === 0) {
          sz = end - p;
        }
        if (sz < h || p + sz > end) break;
        list.push({ type, dataStart: p + h, end: p + sz });
        p += sz;
      }
      return list;
    };
    const moov = parseBoxes(mp4Buf, 0, mp4Buf.length).find((x) => x.type === 'moov');
    expect(moov).toBeDefined();
    const traks = parseBoxes(mp4Buf, moov!.dataStart, moov!.end).filter((x) => x.type === 'trak');
    expect(traks.length).toBe(2);
    const codecs = traks.map((tk) => {
      const tkKids = parseBoxes(mp4Buf, tk.dataStart, tk.end);
      const mdia = tkKids.find((x) => x.type === 'mdia')!;
      const mdKids = parseBoxes(mp4Buf, mdia.dataStart, mdia.end);
      const hdlr = mdKids.find((x) => x.type === 'hdlr')!;
      const minf = mdKids.find((x) => x.type === 'minf')!;
      const handler = mp4Buf.toString('ascii', hdlr.dataStart + 8, hdlr.dataStart + 12);
      const stbl = parseBoxes(mp4Buf, minf.dataStart, minf.end).find((x) => x.type === 'stbl')!;
      const stsd = parseBoxes(mp4Buf, stbl.dataStart, stbl.end).find((x) => x.type === 'stsd')!;
      const codec = mp4Buf.toString('ascii', stsd.dataStart + 12, stsd.dataStart + 16);
      return { handler, codec };
    });
    expect(codecs.find((c) => c.handler === 'vide')?.codec).toBe('avc1');
    expect(codecs.find((c) => c.handler === 'soun')?.codec).toBe('Opus');

    // 2. Now verify when ALL AudioEncoder configs are unsupported, opening a project that has audio
    // warns loudly inside ExportModal and blocks silent export until the user opts in
    const silentPage = await page.context().newPage();
    await silentPage.addInitScript(() => {
      const AE = window.AudioEncoder;
      if (!AE || typeof AE.isConfigSupported !== 'function') return;
      AE.isConfigSupported = async (cfg: AudioEncoderConfig) => ({
        supported: false,
        config: cfg,
      });
    });
    await silentPage.goto('/');
    await silentPage
      .locator('[data-testid^="project-card-"]')
      .filter({ hasText: 'export-with-audio' })
      .first()
      .click();
    await silentPage.waitForSelector('button:has-text("Export Video")', { timeout: 20_000 });
    await silentPage.getByRole('button', { name: /Export Video/i }).click();
    await expect(silentPage.getByTestId('export-audio-warning')).toBeVisible({ timeout: 10_000 });
    await silentPage.getByRole('button', { name: '720p', exact: true }).click();
    await silentPage.getByRole('button', { name: '30 fps', exact: true }).click();
    await silentPage.getByRole('button', { name: /Export MP4 Video/i }).click();
    await expect(
      silentPage.getByTestId('webm-fallback-disclosure').filter({ hasText: /cannot encode MP4 audio/i })
    ).toBeVisible({ timeout: 10_000 });
    await silentPage.getByTestId('cancel-webm-fallback-btn').click();
    // Opting in allows explicit silent MP4 export without sneaking audio loss
    await silentPage.getByTestId('allow-silent-mp4-checkbox').check();
    const silentDlP = silentPage.waitForEvent('download', { timeout: 90_000 });
    await silentPage.getByRole('button', { name: /Export MP4 Video/i }).click();
    const silentDl = await silentDlP;
    expect(silentDl.suggestedFilename()).toMatch(/\.mp4$/i);
    await expect(silentPage.getByText(/Video only/i)).toBeVisible({ timeout: 10_000 });
    await silentPage.close();

    guards.assertClean();
  });

  test('Test 40: Overlay primitives (DropdownMenu Arrow/Home/End/Escape, Dialog focus & ThumbnailStudio Escape) and 8-viewport responsive acceptance', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const guards = attachRuntimeGuards(page);

    // 1. Reduced motion emulation
    await page.emulateMedia({ reducedMotion: 'reduce' });

    // 2. Responsive layout zero horizontal overflow across all 8 Stage 10 viewports
    const viewports = [
      { width: 1920, height: 1080 },
      { width: 1440, height: 900 },
      { width: 1366, height: 768 },
      { width: 1280, height: 720 },
      { width: 1024, height: 768 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
      { width: 360, height: 800 },
    ];
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      const metrics = await page.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
        h1Visible: Boolean(document.querySelector('h1')?.getBoundingClientRect().height),
      }));
      expect(metrics.scrollW, `Viewport ${vp.width}x${vp.height}`).toBeLessThanOrEqual(
        metrics.clientW + 1
      );
      expect(metrics.h1Visible).toBe(true);
    }

    // 3. Keyboard DropdownMenu navigation (ArrowDown, End, Home, Escape + focus restoration)
    await page.setViewportSize({ width: 1366, height: 768 });
    const toolsBtn = page.getByRole('button', { name: 'Studio tools and companion options' });
    await toolsBtn.focus();
    await toolsBtn.click();

    const menuItems = page.locator('[role="menu"] [role="menuitem"]:not([disabled])');
    const itemCount = await menuItems.count();
    expect(itemCount).toBeGreaterThanOrEqual(2);
    await expect(menuItems.first()).toBeFocused();

    await page.keyboard.press('ArrowDown');
    await expect(menuItems.nth(1)).toBeFocused();

    await page.keyboard.press('End');
    await expect(menuItems.nth(itemCount - 1)).toBeFocused();

    await page.keyboard.press('Home');
    await expect(menuItems.first()).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(page.locator('[role="menu"]')).toHaveCount(0);
    await expect(toolsBtn).toBeFocused();

    await toolsBtn.click();
    const tools = page.getByRole('menu', { name: 'Tools' });
    await expect(tools.getByText('Support', { exact: true })).toHaveCount(0);
    await page.mouse.click(8, 250);
    await expect(tools).toHaveCount(0);
    await expect(toolsBtn).toBeFocused();

    await page.evaluate(() => {
      const installEvent = new Event('beforeinstallprompt', { cancelable: true });
      Object.assign(installEvent, {
        prompt: async () => { document.body.dataset.installPrompted = 'true'; },
        userChoice: Promise.resolve({ outcome: 'accepted' }),
      });
      window.dispatchEvent(installEvent);
    });
    await toolsBtn.click();
    await tools.getByRole('menuitem', { name: 'Install desktop app' }).press('Enter');
    await expect(page.locator('body')).toHaveAttribute('data-install-prompted', 'true');
    await toolsBtn.click();
    await expect(tools.getByRole('menuitem', { name: 'Install desktop app' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 390, height: 280 });
    const mobileTrigger = page.getByRole('button', { name: 'Open navigation menu' });
    await mobileTrigger.press('Enter');
    const mobileNav = page.getByRole('navigation', { name: 'Mobile navigation' });
    await expect(mobileNav.getByRole('link', { name: 'Features' })).toBeFocused();
    await expect(mobileNav.getByRole('heading', { name: 'Tools' })).toBeVisible();
    await expect(mobileNav.getByRole('button', { name: 'Cursor tracking extension' })).toBeAttached();
    const menuSize = await mobileNav.evaluate((nav) => ({
      bottom: nav.getBoundingClientRect().bottom,
      viewport: window.innerHeight,
      scrollable: nav.scrollHeight > nav.clientHeight,
    }));
    expect(menuSize.bottom).toBeLessThanOrEqual(menuSize.viewport);
    expect(menuSize.scrollable).toBe(true);
    await page.keyboard.press('Escape');
    await expect(mobileTrigger).toBeFocused();
    await mobileTrigger.click();
    await mobileNav.getByRole('button', { name: 'Engine diagnostics' }).click();
    await expect(page.getByRole('dialog', { name: /engine diagnostics/i })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(mobileTrigger).toBeFocused();
    await page.setViewportSize({ width: 1366, height: 768 });

    // 4. Dialog focus placement, body scroll lock, aria-labelledby, and Escape focus restoration
    await page.getByRole('button', { name: 'Resources', exact: true }).click();
    const badgeBtn = page.getByTestId('upload-audit-badge');
    await badgeBtn.click();
    const diagDialog = page.getByRole('dialog');
    await expect(diagDialog).toBeVisible();
    await expect(diagDialog).toHaveAttribute('aria-modal', 'true');
    const labelledBy = await diagDialog.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');
    // Verify long Diagnostics row label is not clipped (full text rendered visibly)
    await expect(diagDialog.getByText('Zero-Upload Network Audit (HTTP)')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(diagDialog).toHaveCount(0);
    expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');

    // 5. ThumbnailStudioModal t=0 non-blank preview & Escape close
    await openDemoInEditor(page, 'decoded frames');
    await page.getByRole('button', { name: /Export Video/i }).click();
    await page.getByTestId('open-thumbnail-studio-btn').click();
    const thumbModal = page.getByTestId('thumbnail-studio-modal');
    await expect(thumbModal).toBeVisible();
    await page.waitForFunction(() => {
      const c = document.querySelector('[data-testid="thumbnail-studio-canvas"]') as HTMLCanvasElement | null;
      if (!c || c.width === 0 || c.height === 0) return false;
      const ctx = c.getContext('2d');
      if (!ctx) return false;
      const data = ctx.getImageData(0, 0, Math.min(c.width, 320), Math.min(c.height, 180)).data;
      let nonBlack = 0;
      for (let i = 0; i < data.length; i += 16) {
        if (data[i] + data[i + 1] + data[i + 2] > 60) nonBlack++;
      }
      return nonBlack > 100;
    });
    await page.keyboard.press('Escape');
    await expect(thumbModal).toHaveCount(0);

    guards.assertClean();
  });

  test('Test 41: Cross-browser capability matrix and honest unsupported-encoder disclosure', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const guards = attachRuntimeGuards(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    const caps = await page.evaluate(() => ({
      hasVideoEncoder: typeof VideoEncoder !== 'undefined',
      hasMediaRecorder: typeof MediaRecorder !== 'undefined',
      hasDisplayMedia: Boolean(navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices),
      hasIndexedDb: typeof indexedDB !== 'undefined',
    }));

    // Verify Diagnostics modal opens across all engines and reflects actual WebCodecs support accurately
    await page.getByRole('button', { name: 'Resources', exact: true }).click();
    await page.getByTestId('upload-audit-badge').click();
    const dlg = page.getByRole('dialog');
    await expect(dlg).toBeVisible();
    await expect(dlg.getByText('WebCodecs H.264 (1080p60 MP4)')).toBeVisible();
    if (!caps.hasVideoEncoder) {
      await expect(dlg.getByText(/Using WebM Fallback/i)).toBeVisible();
    }
    await page.keyboard.press('Escape');

    // The demo opens a prerecorded archive. Decoding it doesn't require an encoder.
    if (!caps.hasVideoEncoder && !caps.hasMediaRecorder) {
      await page.getByRole('button', { name: /Try the demo/i }).first().click();
      const playable = page.locator('canvas[data-media-ready="true"]').first();
      const unsupportedCodec = page.getByTestId('preview-error-overlay')
        .filter({ hasText: 'This browser cannot decode this video format or local object-URL stream.' });
      await expect(playable.or(unsupportedCodec)).toBeVisible({ timeout: 25_000 });
      await page.getByRole('button', { name: 'Back to Projects', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Try the demo', exact: true })).toBeVisible();
    }

    guards.assertClean();
  });

  test('Test 42: Camera layout isolation across 16:9 <-> 9:16 switching, hide/restore, and PNG/MP4 parity', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const guards = attachRuntimeGuards(page);
    await page.setViewportSize({ width: 1366, height: 860 });
    await page.goto('/');

    // Seed a real deterministic project with both screen + webcam video tracks in IndexedDB
    await page.evaluate(async () => {
      const makeClipBlob = async (color: string, label: string) => {
        const c = document.createElement('canvas');
        c.width = 640;
        c.height = 360;
        const ctx = c.getContext('2d')!;
        const stream = c.captureStream(15);
        const rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
        const chunks: Blob[] = [];
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunks.push(ev.data);
        };
        rec.start();
        for (let i = 0; i < 6; i++) {
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.fillStyle = '#FFFFFF';
          ctx.font = 'bold 28px sans-serif';
          ctx.fillText(`${label} ${i}`, 40, 80);
          await new Promise((r) => setTimeout(r, 45));
        }
        await new Promise<void>((res) => {
          rec.onstop = () => res();
          rec.stop();
        });
        return new Blob(chunks, { type: 'video/webm' });
      };

      const screenBlob = await makeClipBlob('#1D2432', 'SCREEN');
      const webcamBlob = await makeClipBlob('#596FC9', 'WEBCAM');
      const now = Date.now();
      const proj = {
        id: 'proj_cam_regression_test',
        title: 'Cam Regression Deterministic',
        createdAt: now,
        updatedAt: now,
        media: {
          screenBlobId: 'scr_cam_reg',
          webcamBlobId: 'cam_cam_reg',
          durationMs: 1200,
          width: 1280,
          height: 720,
          hasAudio: false,
        },
        clips: [
          {
            id: 'clip_1',
            sourceBlobId: 'scr_cam_reg',
            sourceStartMs: 0,
            sourceEndMs: 1200,
            speed: 1,
          },
        ],
        zoomSegments: [],
        annotations: [],
        keystrokes: [],
        transcript: [],
        captionConfig: {
          enabled: false,
          preset: 'editorial-clean',
          fontSize: 34,
          verticalPosition: 84,
          accentColor: '#596FC9',
          fontFamily: 'sans',
        },
        webcamConfig: {
          enabled: true,
          shape: 'circle',
          corner: 'bottom-right',
          sizePercent: 18,
          borderRadius: 18,
          borderColor: 'rgba(255,255,255,0.22)',
          borderWidth: 2,
          bgMode: 'original',
          backdropColor: '#0C0C0E',
          mirror: false,
        },
        canvasStyle: {
          aspectRatio: '16:9',
          backgroundType: 'gradient',
          gradientId: 'obsidian',
          solidColor: '#0C0C0E',
          paddingPercent: 8,
          borderRadius: 16,
          shadowIntensity: 0.55,
          insetBorder: true,
          deviceFrame: 'none',
          macWindowChrome: false,
          macWindowTitle: '',
        },
        cursorConfig: {
          enabled: true,
          size: 1.0,
          smoothness: 'smooth',
          highlightClicks: true,
          clickColor: '#596FC9',
          hideWhenIdle: false,
          motionBlur: false,
        },
        audioConfig: {
          gainDb: 0,
          noiseSuppression: false,
          duckingAmount: 0.45,
          muteScreenAudio: false,
          muteMicAudio: false,
        },
      };

      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['projects', 'mediaBlobs'], 'readwrite');
          tx.objectStore('mediaBlobs').put({
            id: 'scr_cam_reg',
            blob: screenBlob,
            mimeType: 'video/webm',
            createdAt: now,
          });
          tx.objectStore('mediaBlobs').put({
            id: 'cam_cam_reg',
            blob: webcamBlob,
            mimeType: 'video/webm',
            createdAt: now,
          });
          tx.objectStore('projects').put(proj);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      });
    });

    await page.reload();
    await page.locator('[data-testid="project-card-proj_cam_regression_test"], article').filter({
      hasText: 'Cam Regression Deterministic',
    }).first().click();

    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 15_000 });
    const camBox169Before = await page.locator('[title*="Drag Webcam PiP"]').boundingBox();
    expect(camBox169Before).not.toBeNull();

    // Open Camera tab, confirm 16:9 default floating placement, switch to 9:16 and customize
    await page.getByRole('button', { name: 'Camera', exact: true }).click();
    const arGroup = page.getByRole('group', { name: 'Output aspect ratio' });
    await arGroup.getByRole('button', { name: '9:16', exact: true }).click();

    // Change 9:16 composition independently to Vertical Stack, then back to Floating Top Left
    await page.getByTestId('composition-mode-vertical-stack').click();
    await page.getByTestId('composition-mode-floating').click();
    await page.getByRole('button', { name: 'Top Left', exact: true }).click();

    // Repeated aspect switching 6x must NOT accumulate camera scaling or lose 16:9 placement
    for (let i = 0; i < 3; i++) {
      await arGroup.getByRole('button', { name: '16:9', exact: true }).click();
      await arGroup.getByRole('button', { name: '9:16', exact: true }).click();
    }
    await arGroup.getByRole('button', { name: '16:9', exact: true }).click();

    const camBox169After = await page.locator('[title*="Drag Webcam PiP"]').boundingBox();
    expect(camBox169After).not.toBeNull();
    expect(Math.abs(camBox169After!.width - camBox169Before!.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(camBox169After!.x - camBox169Before!.x)).toBeLessThanOrEqual(2);

    // Hide camera -> handle disappears, camera source preserved -> restore brings it back
    await page.getByLabel(/Show Camera Layer/i).click();
    await expect(page.locator('[title*="Drag Webcam PiP"]')).toHaveCount(0);
    await page.getByLabel(/Show Camera Layer/i).click();
    await expect(page.locator('[title*="Drag Webcam PiP"]')).toBeVisible();

    const webcamBlobIdAfterHide = await page.evaluate(async () => {
      return await new Promise<string | undefined>((resolve, reject) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('projects', 'readonly').objectStore('projects').get('proj_cam_regression_test');
          get.onsuccess = () => {
            db.close();
            resolve(get.result?.media?.webcamBlobId);
          };
        };
      });
    });
    expect(webcamBlobIdAfterHide).toBe('cam_cam_reg');

    // A PiP keyframe overrides the aspect's split composition. Hiding a camera
    // during a split keyframe must bring the screen recording back to full width.
    const stagePixel = () => page.locator('canvas[data-media-ready="true"]').first().evaluate((canvas: HTMLCanvasElement) =>
      Array.from(canvas.getContext('2d')!.getImageData(canvas.width * 0.76, canvas.height * 0.5, 1, 1).data)
    );
    const screenPixel = await stagePixel();
    await page.getByTestId('composition-mode-split').click();
    await page.getByRole('button', { name: 'PiP Corner', exact: true }).click();
    await expect(page.locator('[title*="Drag Webcam PiP"]')).toBeVisible({ timeout: 3000 });
    await expect.poll(stagePixel).toEqual(screenPixel);
    await page.getByRole('button', { name: 'Clear All', exact: true }).click();
    await page.getByRole('button', { name: 'Split Screen', exact: true }).last().click();
    await page.getByLabel(/Show Camera Layer/i).click();
    await expect.poll(stagePixel).toEqual(screenPixel);
    await page.getByRole('button', { name: 'Clear All', exact: true }).click();
    await page.getByLabel(/Show Camera Layer/i).click();
    await page.getByTestId('composition-mode-floating').click();

    // PNG frame export + MP4 video export succeed cleanly
    await page.getByRole('button', { name: /Export Video/i }).click();
    const [pngDlPromise] = [page.waitForEvent('download')];
    await page.getByRole('button', { name: /PNG Frame/i }).click();
    const pngDl = await pngDlPromise;
    expect(pngDl.suggestedFilename()).toMatch(/\.png$/i);

    await page.getByRole('button', { name: /Export MP4 Video/i }).click();
    await expect(page.getByText(/Measured output:/i)).toBeVisible({ timeout: 45_000 });
    await page.keyboard.press('Escape');

    guards.assertClean();
  });

  test('Test 43: Legacy v2.0.1 Shorts layout recovery & Publishing Export Preset disclosure', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await openDemoInEditor(page);
    await page.getByRole('button', { name: 'Keep a copy' }).click();
    await expect(page.getByRole('button', { name: 'Keep a copy' })).toHaveCount(0);

    // Inject a legacy v2.0.1 Shorts split layout segment via IndexedDB reload
    await page.evaluate(async () => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('projects', 'readwrite');
          const store = tx.objectStore('projects');
          const allReq = store.getAll();
          allReq.onsuccess = () => {
            const latest = allReq.result.sort((a: { updatedAt: number }, b: { updatedAt: number }) => b.updatedAt - a.updatedAt)[0];
            latest.layoutSegments = [
              { id: 'lay_shorts_legacy_01', startTimeMs: 0, endTimeMs: latest.media.durationMs, layout: 'split' },
            ];
            store.put(latest);
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      });
    });

    await page.reload();
    await page.locator('[data-testid^="project-card-"]').first().click();
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 15_000 });

    // Recovery banner surfaces explicitly in Camera & Layout tab and restores cleanly
    await page.getByRole('button', { name: 'Camera', exact: true }).click();
    await expect(page.getByTestId('camera-layout-recovery-banner')).toBeVisible();
    await page.getByTestId('restore-floating-camera-btn').click();
    await expect(page.getByTestId('camera-layout-recovery-banner')).toHaveCount(0);

    // Publishing Presets disclose changes before modifying optional composition
    await page.getByRole('button', { name: /Export Video/i }).click();
    await page.getByTestId('export-preset-shorts-9x16').click();
    await expect(page.getByTestId('export-preset-disclosure')).toBeVisible();
    await expect(page.getByTestId('export-preset-disclosure')).toContainText('9:16');
    await page.keyboard.press('Escape');

    guards.assertClean();
  });

  test('Test 44: Studio Looks preview/cancel, atomic undo, Original vs Restore Previous vs Reset, and ProjectLibrary CRUD', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await openDemoInEditor(page);
    await page.getByRole('button', { name: 'Keep a copy' }).click();
    await expect(page.getByRole('button', { name: 'Keep a copy' })).toHaveCount(0);

    // 0. Customize framing to 3.5% Dense before applying any Studio Look
    await page.getByTestId('look-card-original').click();
    await page.getByRole('button', { name: 'Frame', exact: true }).click();
    await page.getByRole('button', { name: '3.5% Dense', exact: true }).click();
    await page.getByRole('button', { name: 'Style', exact: true }).click();

    // 1. Apply Product Demo look
    await page.getByTestId('look-card-product-demo').click();
    await expect(page.getByTestId('applied-look-badge')).toHaveText('Applied');

    // 2. Hover-preview Tutorial without committing, then Cancel Preview -> restores Product Demo & adds 0 undo steps
    await page.getByTestId('look-card-tutorial').hover();
    await expect(page.getByTestId('look-preview-banner')).toBeVisible();
    await page.getByTestId('cancel-look-preview-btn').click();
    await expect(page.getByTestId('look-preview-banner')).toHaveCount(0);
    await expect(page.getByTestId('applied-look-badge')).toHaveText('Applied');

    // 3. Apply Tutorial -> 1 undo step restores Product Demo; redo restores Tutorial
    await page.getByTestId('look-card-tutorial').click();
    await page.keyboard.press('Control+z');
    await expect(page.getByTestId('look-card-product-demo')).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Control+Shift+z');
    await expect(page.getByTestId('look-card-tutorial')).toHaveAttribute('aria-selected', 'true');

    // 4. Customizing a look property (e.g. padding in Frame tab) marks look as Customized
    await page.getByRole('button', { name: 'Frame', exact: true }).click();
    await page.getByRole('button', { name: '0% Bleed', exact: true }).click();
    await page.getByRole('button', { name: 'Style', exact: true }).click();
    await expect(page.getByTestId('applied-look-badge')).toHaveText('Customized');

    // 5. Restore Previous Appearance restores pre-look 3.5% Dense appearance (appliedLook cleared)
    await page.getByTestId('restore-previous-appearance-btn').click();
    await expect(page.getByTestId('applied-look-badge')).toHaveCount(0);
    await page.getByRole('button', { name: 'Frame', exact: true }).click();
    await expect(page.getByRole('button', { name: '3.5% Dense', exact: true })).toHaveClass(/bg-\[var\(--bg-selected\)\]/);
    await page.getByRole('button', { name: 'Style', exact: true }).click();

    // 6. Apply Minimal, then Remove Look strips look styling to Original (0% padding) cleanly
    await page.getByTestId('look-card-minimal').click();
    await page.getByTestId('look-card-original').click();
    await expect(page.getByTestId('applied-look-badge')).toHaveCount(0);
    await expect(page.getByTestId('look-card-original')).toHaveAttribute('aria-selected', 'true');

    // 7. Reset Visuals button & category Reset Backdrop button work
    await page.getByTestId('reset-backdrop-btn').click();
    await page.getByTestId('reset-visual-appearance-btn').click();

    // 8. Return to LandingPage -> ProjectLibrary displays project card with inline rename & Archive button
    await page.getByRole('button', { name: /Back to projects/i }).click();
    await expect(page.getByRole('heading', { name: /Project library/i })).toBeVisible();
    await page.getByRole('button', { name: /^More actions for / }).first().click();
    await page.getByRole('menuitem', { name: 'Rename', exact: true }).click();
    const renameInput = page.locator('[data-testid^="project-card-"] input').first();
    await renameInput.fill('Refined Studio Project');
    await renameInput.press('Enter');
    await expect(page.getByRole('heading', { name: 'Refined Studio Project' })).toBeVisible();

    await page.getByRole('button', { name: /^More actions for / }).first().click();
    const archiveBtn = page.getByRole('menuitem', { name: 'Export .framely' });
    await expect(archiveBtn).toBeVisible();

    guards.assertClean();
  });
});
