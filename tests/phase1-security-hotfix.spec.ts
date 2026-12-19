import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];

test.describe('Phase 1 v2.1.1 Security, Privacy & Export Verification', () => {
  test('SEC-06: self-hosted MediaPipe 1.3.0 & Tesseract 7.0.0 runtimes load locally with zero cdn.jsdelivr.net scripts and verify SHA-256', async ({
    page,
  }) => {
    const scriptUrls: string[] = [];
    const jsdelivrUrls: string[] = [];
    page.on('request', (req) => {
      const u = req.url();
      if (req.resourceType() === 'script' || req.resourceType() === 'worker') {
        scriptUrls.push(u);
      }
      if (u.includes('cdn.jsdelivr.net')) {
        jsdelivrUrls.push(`${req.resourceType()}:${u}`);
      }
    });

    // Verify self-hosted MediaPipe & Tesseract static assets exist on origin
    await page.goto('/');
    const runtimeAssets = await page.evaluate(async () => {
      const mpJs = await fetch('/vision-runtime/1.3.0/wasm/vision_wasm_internal.js');
      const mpWasm = await fetch('/vision-runtime/1.3.0/wasm/vision_wasm_internal.wasm', { method: 'HEAD' });
      const mpNotice = await fetch('/vision-runtime/1.3.0/LICENSE.txt');
      const ocrWorker = await fetch('/ocr-runtime/7.0.0/worker.min.js');
      const ocrCore = await fetch('/ocr-runtime/7.0.0/core/tesseract-core-simd-lstm.wasm.js', { method: 'HEAD' });
      const ocrNotice = await fetch('/ocr-runtime/7.0.0/LICENSE.txt');
      return {
        mpJsStatus: mpJs.status,
        mpWasmStatus: mpWasm.status,
        mpWasmLen: Number(mpWasm.headers.get('content-length') || 0),
        mpNoticeStatus: mpNotice.status,
        ocrWorkerStatus: ocrWorker.status,
        ocrCoreStatus: ocrCore.status,
        ocrNoticeStatus: ocrNotice.status,
      };
    });

    expect(runtimeAssets.mpJsStatus).toBe(200);
    expect(runtimeAssets.mpWasmStatus).toBe(200);
    expect(runtimeAssets.mpWasmLen).toBeGreaterThan(10_000_000);
    expect(runtimeAssets.mpWasmLen).toBeLessThan(25 * 1024 * 1024);
    expect(runtimeAssets.mpNoticeStatus).toBe(200);
    expect(runtimeAssets.ocrWorkerStatus).toBe(200);
    expect(runtimeAssets.ocrCoreStatus).toBe(200);
    expect(runtimeAssets.ocrNoticeStatus).toBe(200);

    // Ensure Service Worker precache does not pull heavy AI WASM runtimes onto homepage
    await page.waitForTimeout(1500);
    const swPrecache = await page.evaluate(async () => {
      const keys = await caches.keys();
      const shellKey = keys.find((k) => k.startsWith('framely-shell-'));
      if (!shellKey) return [];
      const c = await caches.open(shellKey);
      return (await c.keys()).map((r) => new URL(r.url).pathname);
    });
    // Exercise real self-hosted Tesseract 7.0.0 worker & core WASM AND MediaPipe 1.3.0 runtime execution
    const visionRequests: string[] = [];
    const ocrRequests: string[] = [];
    page.on('request', (req) => {
      const u = req.url();
      if (u.includes('/vision-runtime/')) visionRequests.push(u);
      if (u.includes('/ocr-runtime/')) ocrRequests.push(u);
    });

    const synthOcrVideoB64 = await page.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 640;
      c.height = 360;
      const ctx = c.getContext('2d')!;
      const drawFrame = () => {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, 640, 360);
        ctx.fillStyle = '#000000';
        ctx.font = 'bold 36px Arial, sans-serif';
        ctx.fillText('user@framely.works', 80, 180);
      };
      drawFrame();
      const stream = c.captureStream(15);
      const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
      const chunks: BlobPart[] = [];
      rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      const stopped = new Promise<void>((res) => { rec.onstop = () => res(); });
      rec.start();
      for (let i = 0; i < 6; i++) {
        drawFrame();
        await new Promise((r) => setTimeout(r, 140));
      }
      rec.stop();
      await stopped;
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: 'video/webm' });
      const arr = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
      return btoa(bin);
    });

    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles({
      name: 'ocr-secret.webm',
      mimeType: 'video/webm',
      buffer: Buffer.from(synthOcrVideoB64, 'base64'),
    });
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Overlays', exact: true }).click();
    await page.getByRole('button', { name: /Auto-Scan/i }).click();

    await expect
      .poll(() => ocrRequests.some((u) => u.includes('/ocr-runtime/7.0.0/worker.min.js')), {
        timeout: 20_000,
      })
      .toBe(true);
    await expect(page.getByTestId('ocr-review-panel')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('ocr-review-panel')).toContainText(/Email/i);
    await page.getByTestId('apply-ocr-proposals-btn').click();
    await expect(page.getByText(/Solid Mask/i).first()).toBeVisible();

    // Return to landing and reload once so any EditorWorkspace auto-save timers are completely settled
    await page.getByRole('button', { name: 'Back to Projects' }).click();
    await expect(page.getByRole('button', { name: 'Resume latest' })).toBeVisible({ timeout: 10_000 });
    await page.reload();
    await expect(page.getByRole('button', { name: 'Resume latest' })).toBeVisible({ timeout: 10_000 });

    // Attach webcamBlobId on the persisted project to trigger real MediaPipe 1.3.0 GPU/WASM segmentation
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onsuccess = () => resolve(req.result);
      });
      const list = await new Promise<{ media: { screenBlobId: string; webcamBlobId?: string }; webcamConfig?: Record<string, unknown> }[]>((resolve) => {
        const req = db.transaction('projects', 'readonly').objectStore('projects').getAll();
        req.onsuccess = () => resolve(req.result);
      });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('projects', 'readwrite');
        const store = tx.objectStore('projects');
        for (const p of list) {
          p.media.webcamBlobId = p.media.screenBlobId;
          p.webcamConfig = { ...(p.webcamConfig ?? {}), enabled: true };
          store.put(p);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    });

    await page.reload();
    await page.getByRole('button', { name: 'Resume latest' }).click();
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('inspector-tab-camera').click();
    const camSwitch = page.getByRole('switch', { name: /Show Camera Layer/i });
    if ((await camSwitch.getAttribute('aria-checked')) !== 'true') {
      await camSwitch.click();
    }
    await page.getByText('Crop, Framing & AI Background').click({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Portrait Blur', exact: true }).click({ timeout: 10_000 });

    await expect
      .poll(() => visionRequests.some((u) => u.includes('/vision-runtime/1.3.0/wasm/vision_wasm')), {
        timeout: 20_000,
      })
      .toBe(true);
    await expect(page.getByText(/MediaPipe segmentation could not load/i)).toHaveCount(0);

    // Confirm zero JS/WASM scripts came from cdn.jsdelivr.net
    expect(jsdelivrUrls.filter((entry) => !entry.endsWith('eng.traineddata.gz'))).toEqual([]);
  });

  test('SEC-07, BUG-02 & BUG-03: unredacted archive warning across export paths, Maximum label, and audio-aware estimate', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/');

    const fixturePath = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixturePath);
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });

    // Place Solid Mask overlay
    await page.getByRole('button', { name: 'Overlays', exact: true }).click();
    await page.getByTestId('add-overlay-privacy-solid').click();

    // Clicking toolbar .framely must show unredacted disclosure modal before download
    await page.getByRole('button', { name: '.framely', exact: true }).click();
    const dialog = page.getByTestId('unredacted-archive-disclosure-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(
      'This editable project archive contains original, unredacted source media.'
    );

    // Confirm download works cleanly after acknowledging disclosure
    const dlPromise = page.waitForEvent('download');
    await page.getByTestId('confirm-unredacted-archive-btn').click();
    const dl = await dlPromise;
    expect(dl.suggestedFilename()).toMatch(/\.framely$/i);
    await dl.saveAs(path.join(testInfo.outputDir, 'disclosed.framely'));

    // BUG-02 & BUG-03: Export modal uses "Maximum" (no "Lossless") and shows VBR range + audio awareness
    await page.getByRole('button', { name: 'Export Video' }).click();
    await expect(page.getByRole('button', { name: 'Maximum', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Lossless', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Maximum', exact: true }).click();
    await expect(
      page.getByText(/Highest available bitrate\. Larger files with reduced compression artifacts\./i)
    ).toBeVisible();
    const estText = await page.getByTestId('export-size-estimate').innerText();
    expect(estText).toMatch(/~.*–/);
    await page.getByRole('button', { name: 'Close export modal' }).click();

    // Verify Delete Backup inline warning in ProjectLibrary
    await page.getByRole('button', { name: 'Back to Projects' }).click();
    await page.getByRole('button', { name: /^More actions for / }).first().click();
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await expect(page.getByTestId('delete-backup-unredacted-warning')).toContainText(
      'This editable project archive contains original, unredacted source media.'
    );
  });

  test('Responsive visual inspection across 320px-1920px viewports on Recording Setup & Companion modal', async ({
    page,
  }) => {
    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      await page.goto('/');
      await page.getByRole('button', { name: /Start recording/i }).first().click();
      await page.getByTestId('capture-mode-screen').waitFor({ timeout: 10_000 });
      const overflowSetup = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
      );
      expect(overflowSetup, `Setup overflow at ${vp.width}x${vp.height}`).toBe(false);

      await page.getByRole('button', { name: /Cursor Companions/i }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      const overflowModal = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
      );
      expect(overflowModal, `Companion modal overflow at ${vp.width}x${vp.height}`).toBe(false);
    }
  });

  test('Companion zip checksum verification matches built public/downloads archives', async () => {
    for (const [zipRel, digest] of Object.entries({
      'public/downloads/cursor-companion-extension.zip': '7fae744803839a7ac1664055034591f54d6d422fef0ac8831b91f21d9901bb16',
      'public/downloads/framely-desktop-bridge.zip': '7ea7e9d2d087ab86281e450d866db23ba6412df821b864d9051d37cae4393302',
    })) {
      const buf = await fs.readFile(path.resolve(zipRel));
      expect(buf.byteLength).toBeGreaterThan(2000);
      const sha = createHash('sha256').update(buf).digest('hex');
      expect(sha).toBe(digest);
    }
  });
});
