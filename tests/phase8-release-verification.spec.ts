import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Download, type Page } from '@playwright/test';

const EVIDENCE_DIR = path.resolve(
  process.env.FRAMELY_EVIDENCE_DIR ||
    path.join(os.tmpdir(), 'framely-playwright-evidence', 'phase8_evidence')
);

function attachRuntimeGuards(page: Page) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  return {
    assertClean() {
      expect(pageErrors, `Uncaught page errors: ${pageErrors.join(' | ')}`).toEqual([]);
      expect(consoleErrors, `Console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
    },
  };
}

async function sha256File(filePath: string): Promise<string> {
  const buf = await fs.readFile(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function createSyntheticVideoFile(
  page: Page,
  outPath: string,
  options: { width: number; height: number; durationMs: number; color?: string; noisy?: boolean; secretRegionOnly?: boolean }
) {
  const bytes = await page.evaluate(async (opts) => {
    const canvas = document.createElement('canvas');
    canvas.width = opts.width;
    canvas.height = opts.height;
    const ctx = canvas.getContext('2d')!;
    let noiseBuf: ImageData | null = null;
    let noiseCanvas: HTMLCanvasElement | null = null;
    let noiseCtx: CanvasRenderingContext2D | null = null;
    if (opts.noisy) {
      noiseCanvas = document.createElement('canvas');
      noiseCanvas.width = 320;
      noiseCanvas.height = 180;
      noiseCtx = noiseCanvas.getContext('2d')!;
      noiseBuf = noiseCtx.createImageData(320, 180);
    }
    const drawFrame = (tick: number) => {
      if (opts.noisy && noiseBuf && noiseCtx && noiseCanvas) {
        // High-entropy animated pattern so hardware/software VBR encoders sustain high bitrate
        const px = new Uint32Array(noiseBuf.data.buffer);
        let seed = (tick * 0x9e3779b9 + 0x85ebca6b) >>> 0;
        for (let i = 0; i < px.length; i++) {
          seed ^= seed << 13;
          seed ^= seed >>> 17;
          seed ^= seed << 5;
          px[i] = (seed | 0xff000000) >>> 0;
        }
        noiseCtx.putImageData(noiseBuf, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(noiseCanvas, 0, 0, opts.width, opts.height);
      } else if (opts.secretRegionOnly) {
        ctx.fillStyle = '#102040';
        ctx.fillRect(0, 0, opts.width, opts.height);
        // Place dummy secret strictly inside default Privacy Solid Mask zone [0.35..0.61, 0.35..0.49]
        ctx.fillStyle = '#FF0055';
        ctx.fillRect(
          Math.round(opts.width * 0.39),
          Math.round(opts.height * 0.38),
          Math.round(opts.width * 0.18),
          Math.round(opts.height * 0.08)
        );
        ctx.fillStyle = '#FFE600';
        ctx.fillRect((tick * 12) % Math.max(40, opts.width - 60), 20, 48, 16);
      } else {
        ctx.fillStyle = opts.color ?? '#FF0055';
        ctx.fillRect(0, 0, opts.width, opts.height);
        ctx.fillStyle = '#FFE600';
        ctx.fillRect((tick * 12) % Math.max(40, opts.width - 60), 24, 50, 20);
      }
    };
    drawFrame(0);
    const stream = canvas.captureStream(30);
    const track = stream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };

    const ac = new AudioContext({ sampleRate: 48000 });
    const osc = ac.createOscillator();
    osc.frequency.value = 261.63;
    const gain = ac.createGain();
    gain.gain.value = 0.05;
    const dest = ac.createMediaStreamDestination();
    osc.connect(gain);
    gain.connect(dest);
    osc.start();
    stream.addTrack(dest.stream.getAudioTracks()[0]);

    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
      ? 'video/webm;codecs=vp8,opus'
      : 'video/webm';
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: opts.noisy ? 18_000_000 : 12_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    const stopped = new Promise<void>((r) => (rec.onstop = () => r()));
    rec.start();
    const stepMs = opts.noisy ? 18 : 50;
    const steps = Math.max(4, Math.round(opts.durationMs / stepMs));
    for (let i = 1; i <= steps; i++) {
      drawFrame(i);
      track.requestFrame?.();
      await new Promise((r) => setTimeout(r, stepMs));
    }
    rec.stop();
    await stopped;
    try { osc.stop(); } catch {}
    stream.getTracks().forEach((t) => t.stop());
    await ac.close().catch(() => {});
    const blob = new Blob(chunks, { type: mime });
    return await new Promise<string>((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => {
        const s = String(fr.result ?? '');
        const idx = s.indexOf(';base64,');
        resolve(idx >= 0 ? s.slice(idx + 8) : '');
      };
      fr.onerror = () => reject(fr.error ?? new Error('Failed to encode synthetic clip'));
      fr.readAsDataURL(blob);
    });
  }, options);

  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, Buffer.from(bytes, 'base64'));
}

test.describe('Phase 8: Final Release Verification & Production Readiness', () => {
  test('1. Cross-tab conflict protection: never silently overwrites newer edits, preserves both copies, and handles remote delete', async ({
    context,
  }) => {
    const page1 = await context.newPage();
    const guards1 = attachRuntimeGuards(page1);
    await page1.setViewportSize({ width: 1280, height: 720 });
    await page1.goto('/');

    const fixture = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
    await page1.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
    await expect(page1.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });
    await expect(page1.getByText('Saved locally')).toBeVisible({ timeout: 10_000 });

    // Capture Project A's ID in IndexedDB
    const projId = await page1.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onsuccess = () => resolve(req.result);
      });
      const all = await new Promise<{ id: string }[]>((resolve) => {
        const req = db.transaction('projects', 'readonly').objectStore('projects').getAll();
        req.onsuccess = () => resolve(req.result as { id: string }[]);
      });
      db.close();
      return all[0]?.id ?? '';
    });
    expect(projId).toBeTruthy();

    // Open Tab 2 on the same project and save a newer title
    const page2 = await context.newPage();
    const guards2 = attachRuntimeGuards(page2);
    await page2.setViewportSize({ width: 1280, height: 720 });
    await page2.goto('/');
    await page2.getByRole('button', { name: 'Resume latest' }).click();
    await expect(page2.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });

    await page2.getByTestId('editor-project-title').click();
    const titleInput2 = page2.getByRole('textbox', { name: 'Project title' });
    await titleInput2.fill('Tab2 Newer Revision');
    await titleInput2.press('Enter');
    await expect(page2.getByText('Saved locally')).toBeVisible({ timeout: 10_000 });

    // Tab 1 must receive BroadcastChannel conflict warning or catch on next edit WITHOUT overwriting Tab 2!
    await page1.bringToFront();
    const conflictDialog = page1.getByTestId('sync-conflict-dialog');
    await expect(conflictDialog).toBeVisible({ timeout: 10_000 });
    await page1.getByTestId('conflict-dismiss-btn').click();
    await expect(conflictDialog).toHaveCount(0);

    // Edit in Tab 1 while conflict state is active — IndexedDB must STILL hold Tab 2's title!
    await page1.getByTestId('editor-project-title').click();
    const titleInput1 = page1.getByRole('textbox', { name: 'Project title' });
    await titleInput1.fill('Tab1 Unsaved Edit');
    await titleInput1.press('Enter');
    await page1.waitForTimeout(550);

    const dbTitleAfterTab1Edit = await page1.evaluate(async (id) => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onsuccess = () => resolve(req.result);
      });
      const rec = await new Promise<{ title: string } | undefined>((resolve) => {
        const req = db.transaction('projects', 'readonly').objectStore('projects').get(id);
        req.onsuccess = () => resolve(req.result as { title: string } | undefined);
      });
      db.close();
      return rec?.title;
    }, projId);
    expect(dbTitleAfterTab1Edit).toBe('Tab2 Newer Revision');
    await expect(page1.getByTestId('save-status-indicator')).toContainText(/Sync conflict/i);

    // Clicking toolbar Sync conflict reopens modal -> Save my edits as a separate copy preserves BOTH versions!
    await page1.getByTestId('save-status-indicator').click();
    await expect(conflictDialog).toBeVisible();
    await page1.getByTestId('conflict-save-copy-btn').click();
    await expect(conflictDialog).toHaveCount(0);
    await expect(page1.getByTestId('editor-project-title')).toContainText('Tab1 Unsaved Edit (Conflict Copy)');

    const storedTitles = await page1.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onsuccess = () => resolve(req.result);
      });
      const all = await new Promise<{ title: string }[]>((resolve) => {
        const req = db.transaction('projects', 'readonly').objectStore('projects').getAll();
        req.onsuccess = () => resolve(req.result as { title: string }[]);
      });
      db.close();
      return all.map((p) => p.title);
    });
    expect(storedTitles).toContain('Tab2 Newer Revision');
    expect(storedTitles).toContain('Tab1 Unsaved Edit (Conflict Copy)');

    // Independent editing of the two distinct projects works normally without false conflicts
    await expect(page1.getByText('Saved locally')).toBeVisible({ timeout: 10_000 });
    await page2.bringToFront();
    await expect(page2.getByTestId('sync-conflict-dialog')).toHaveCount(0);

    // Now test remote deletion while Tab 2 still has Project A open
    await page2.getByRole('button', { name: /Back to Projects/i }).click();
    await expect(page2.getByText('Tab2 Newer Revision').first()).toBeVisible({ timeout: 10_000 });
    // Re-open Conflict Copy in Tab 2 via Project Library card, delete it in Tab 1 -> Tab 2 must detect deleted-remotely!
    await page2.locator('#local-projects').getByText('Tab1 Unsaved Edit (Conflict Copy)').first().click();
    await expect(page2.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 15_000 });

    await page1.bringToFront();
    await page1.getByRole('button', { name: /Back to Projects/i }).click();
    await expect(page1.getByLabel('Delete Tab1 Unsaved Edit (Conflict Copy)')).toBeVisible({ timeout: 10_000 });
    await page1.getByLabel('Delete Tab1 Unsaved Edit (Conflict Copy)').click();
    await page1.getByRole('button', { name: /Delete Permanently/i }).click();

    await page2.bringToFront();
    await expect(page2.getByTestId('sync-conflict-dialog')).toBeVisible({ timeout: 10_000 });
    await expect(page2.getByTestId('sync-conflict-dialog')).toContainText(/removed in another tab/i);

    await page2.close();
    guards1.assertClean();
    guards2.assertClean();
  });

  test('2. Privacy Solid Mask completely conceals dummy secret pixels across rendered MP4, WebM, and GIF', async ({
    page,
  }, testInfo) => {
    const guards = attachRuntimeGuards(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');

    const secretVideoPath = path.join(testInfo.outputDir, 'secret-crimson.webm');
    await createSyntheticVideoFile(page, secretVideoPath, {
      width: 640,
      height: 360,
      durationMs: 1800,
      secretRegionOnly: true,
    });

    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(secretVideoPath);
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });

    // Apply Minimal Look + Split (S) + Zoom (Z) + Privacy Solid Mask
    await page.getByRole('option', { name: /Minimal/i }).click();
    await page.keyboard.press('s');
    await page.keyboard.press('z');
    await page.getByTestId('inspector-tab-overlays').click();
    await page.getByTestId('add-overlay-privacy-solid').click();
    await expect(page.getByText(/Solid Mask/i).first()).toBeVisible();

    // Helper: scan decoded video/image frame pixels in browser and verify zero #FF0055 secret pixels leak anywhere
    const verifyDecodedRedaction = async (filePath: string, kind: 'video' | 'gif') => {
      const b64 = (await fs.readFile(filePath)).toString('base64');
      const mime = kind === 'gif' ? 'image/gif' : filePath.endsWith('.webm') ? 'video/webm' : 'video/mp4';
      const scan = await page.evaluate(
        async ({ b64Str, mimeType, mediaKind }) => {
          const bin = Uint8Array.from(atob(b64Str), (c) => c.charCodeAt(0));
          const url = URL.createObjectURL(new Blob([bin], { type: mimeType }));
          const countCrimson = (data: Uint8ClampedArray) => {
            let leaks = 0;
            for (let i = 0; i < data.length; i += 4) {
              const r = data[i];
              const g = data[i + 1];
              const b = data[i + 2];
              if (r > 180 && g < 65 && b > 50) leaks++;
            }
            return leaks;
          };
          try {
            const c = document.createElement('canvas');
            const ctx = c.getContext('2d')!;
            if (mediaKind === 'gif') {
              const img = new Image();
              img.src = url;
              await new Promise<void>((res, rej) => {
                img.onload = () => res();
                img.onerror = () => rej(new Error('Failed to decode exported GIF'));
              });
              c.width = img.naturalWidth;
              c.height = img.naturalHeight;
              ctx.drawImage(img, 0, 0);
              const imgData = ctx.getImageData(0, 0, c.width, c.height).data;
              return { width: c.width, height: c.height, leaks: [countCrimson(imgData)] };
            }
            const v = document.createElement('video');
            v.muted = true;
            v.src = url;
            await new Promise<void>((res, rej) => {
              v.onloadeddata = () => res();
              v.onerror = () => rej(new Error(`Failed to decode exported ${mimeType}`));
            });
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const times = Number.isFinite(v.duration) && v.duration > 0.6
              ? [0.15, v.duration * 0.5, Math.max(0.2, v.duration - 0.2)]
              : [0.1];
            const leaks: number[] = [];
            for (const t of times) {
              v.currentTime = t;
              await new Promise<void>((r) => {
                const to = setTimeout(r, 400);
                v.onseeked = () => { clearTimeout(to); r(); };
              });
              ctx.drawImage(v, 0, 0, c.width, c.height);
              leaks.push(countCrimson(ctx.getImageData(0, 0, c.width, c.height).data));
            }
            return { width: c.width, height: c.height, leaks };
          } finally {
            URL.revokeObjectURL(url);
          }
        },
        { b64Str: b64, mimeType: mime, mediaKind: kind }
      );

      expect(scan.width).toBeGreaterThan(100);
      for (const leakCount of scan.leaks) {
        expect(leakCount, `Secret #FF0055 pixels leaked in ${filePath}: ${leakCount}`).toBe(0);
      }
    };

    // 2a. Export MP4 and verify decoded frames
    await page.getByRole('button', { name: 'Export Video' }).click();
    const [mp4Dl] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }),
      page.getByRole('button', { name: 'Export MP4 Video' }).click(),
    ]);
    await expect(page.getByText('Export Complete')).toBeVisible({ timeout: 30_000 });
    const mp4Path = path.join(testInfo.outputDir, 'redacted.mp4');
    await mp4Dl.saveAs(mp4Path);
    await verifyDecodedRedaction(mp4Path, 'video');

    // 2b. Export WebM and verify decoded frames
    await page.getByRole('button', { name: 'New Export' }).click();
    await page.getByRole('group', { name: 'Export format' }).getByRole('button', { name: 'WebM' }).click();
    const [webmDl] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }),
      page.getByRole('button', { name: 'Export WebM Video' }).click(),
    ]);
    await expect(page.getByText('Export Complete')).toBeVisible({ timeout: 30_000 });
    const webmPath = path.join(testInfo.outputDir, 'redacted.webm');
    await webmDl.saveAs(webmPath);
    await verifyDecodedRedaction(webmPath, 'video');

    // 2c. Export GIF and verify decoded frame
    await page.getByRole('button', { name: 'New Export' }).click();
    await page.getByRole('group', { name: 'Export format' }).getByRole('button', { name: 'GIF' }).click();
    const [gifDl] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }),
      page.getByRole('button', { name: 'Export Animated GIF' }).click(),
    ]);
    await expect(page.getByText('Export Complete')).toBeVisible({ timeout: 30_000 });
    const gifPath = path.join(testInfo.outputDir, 'redacted.gif');
    await gifDl.saveAs(gifPath);
    await verifyDecodedRedaction(gifPath, 'gif');

    await page.getByRole('button', { name: 'Close export modal' }).click();
    guards.assertClean();
  });

  test('3. Multi-aspect Batch Pack (16:9, 9:16, 1:1), atomic archive rollback on corruption, and batch cancel preservation', async ({
    page,
  }, testInfo) => {
    const guards = attachRuntimeGuards(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');

    const fixture = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });

    // Record baseline IndexedDB blob count
    const countMediaBlobs = () =>
      page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve) => {
          const req = indexedDB.open('ScreenStudioWebDB');
          req.onsuccess = () => resolve(req.result);
        });
        const count = await new Promise<number>((resolve) => {
          const req = db.transaction('mediaBlobs', 'readonly').objectStore('mediaBlobs').count();
          req.onsuccess = () => resolve(req.result);
        });
        db.close();
        return count;
      });
    const baselineBlobs = await countMediaBlobs();

    // Run Batch Pack for 16:9, 9:16, 1:1, GIF, and PNG
    await page.getByRole('button', { name: 'Export Video' }).click();
    await page.getByRole('group', { name: 'Export format' }).getByRole('button', { name: 'Batch Pack' }).click();
    await page.getByTestId('batch-include-1x1').check();

    // Export Complete can paint before the final download finishes saving.
    const pending: Promise<{ filename: string; path: string }>[] = [];
    const saveBatchItem = (dl: Download) => {
      const filename = dl.suggestedFilename();
      const savePath = path.join(testInfo.outputDir, `${pending.length}_${filename}`);
      pending.push(dl.saveAs(savePath).then(() => ({ filename, path: savePath })));
    };
    page.on('download', saveBatchItem);
    await page.getByRole('button', { name: 'Run Batch Export Pack' }).click();
    await expect(page.getByText('Export Complete')).toBeVisible({ timeout: 120_000 });
    await expect.poll(() => pending.length).toBe(5);
    page.off('download', saveBatchItem);
    const batchDownloads = await Promise.all(pending);
    expect(batchDownloads.map((d) => d.filename).join('|')).toMatch(/16x9.*\.mp4/);
    expect(batchDownloads.map((d) => d.filename).join('|')).toMatch(/9x16-vertical.*\.mp4/);
    expect(batchDownloads.map((d) => d.filename).join('|')).toMatch(/1x1-square.*\.mp4/);
    expect(batchDownloads.map((d) => d.filename).join('|')).toMatch(/\.gif/);
    expect(batchDownloads.map((d) => d.filename).join('|')).toMatch(/\.png/);

    // Verify decoded MP4 dimensions match 1920x1080, 1080x1920, and 1080x1080
    for (const item of batchDownloads.filter((d) => d.filename.endsWith('.mp4'))) {
      const b64 = (await fs.readFile(item.path)).toString('base64');
      const dims = await page.evaluate(async (b64Str) => {
        const bin = Uint8Array.from(atob(b64Str), (c) => c.charCodeAt(0));
        const url = URL.createObjectURL(new Blob([bin], { type: 'video/mp4' }));
        try {
          const v = document.createElement('video');
          v.muted = true;
          v.src = url;
          await new Promise<void>((res, rej) => {
            v.onloadedmetadata = () => res();
            v.onerror = () => rej(new Error('Invalid MP4'));
          });
          return { w: v.videoWidth, h: v.videoHeight };
        } finally {
          URL.revokeObjectURL(url);
        }
      }, b64);
      if (item.filename.includes('16x9')) expect(dims).toEqual({ w: 1920, h: 1080 });
      if (item.filename.includes('9x16')) expect(dims).toEqual({ w: 1080, h: 1920 });
      if (item.filename.includes('1x1')) expect(dims).toEqual({ w: 1080, h: 1080 });
    }

    // Cancel a second batch mid-flight after 1 item completes -> verify completed item preserved!
    await page.getByRole('button', { name: 'New Export' }).click();
    await page.getByRole('button', { name: 'Run Batch Export Pack' }).click();
    await expect(page.getByTestId('batch-queue-status')).toContainText(/done/i, { timeout: 30_000 });
    await page.getByRole('button', { name: /Cancel Export/i }).click();
    await expect(page.getByText(/preserved/i).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: /Download Again/i }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Close export modal' }).click();

    // Go back to Library and test corrupt .framely rollback -> zero orphan mediaBlobs added!
    await page.getByRole('button', { name: /Back to Projects/i }).click();
    const badZipPath = path.join(testInfo.outputDir, 'corrupt.framely');
    await fs.writeFile(badZipPath, Buffer.from('not-a-valid-framely-zip-archive-payload'));
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(badZipPath);
    await expect(page.getByRole('alert').or(page.getByText(/Corrupted|missing ZIP/i)).first()).toBeVisible({ timeout: 10_000 });
    expect(await countMediaBlobs()).toBe(baselineBlobs);

    guards.assertClean();
  });

  test('4. Genuine >150 MB OPFS streaming export, repeated SHA-256 download parity, and temp-file cleanup', async ({
    page,
  }, testInfo) => {
    // Empirically measured CPU software OpenH264 + Playwright tracing encodes 1,680 4K60 noisy frames at ~2.8-3.5 fps (~8-11 min).
    test.setTimeout(900_000);
    const guards = attachRuntimeGuards(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');

    // Create a genuine noisy 3-second 1080p clip and split/duplicate via timeline or repeated clip entries to >= 28s
    // so 4K @ 60fps Lossless (~51 Mbps) produces an authentic >150 MB MP4 into OPFS without mocking sizes.
    // Create a genuine 3s high-entropy clip (640x360 @ 18 Mbps preserves sharp pixel noise & fast VP8 seek),
    // repeated cleanly to 28.0s so 4K @ 60fps Lossless (~51 Mbps) produces an authentic >150 MB MP4 into OPFS.
    const noisyClip = path.join(testInfo.outputDir, 'noisy-hd.webm');
    await createSyntheticVideoFile(page, noisyClip, {
      width: 640,
      height: 360,
      durationMs: 3000,
      noisy: true,
    });
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(noisyClip);
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 25_000 });
    await expect(page.getByText('Saved locally')).toBeVisible({ timeout: 10_000 });

    // Repeat fixed 2800ms segments 10x (= exact 28.0s -> ~177 MB est -> >150 MB on hardware & software OpenH264)
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onsuccess = () => resolve(req.result);
      });
      const proj = await new Promise<{ id: string; clips: { id: string; sourceStartMs: number; sourceEndMs: number; speed: number }[] }[]>((resolve) => {
        const req = db.transaction('projects', 'readonly').objectStore('projects').getAll();
        req.onsuccess = () => resolve(req.result);
      });
      const p = proj[0];
      const baseClip = p.clips[0];
      const endMs = Math.min(baseClip.sourceEndMs, baseClip.sourceStartMs + 2800);
      p.clips = Array.from({ length: 10 }, (_, idx) => ({
        ...baseClip,
        sourceEndMs: endMs,
        id: `clip_gen_${idx}`,
      }));
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('projects', 'readwrite');
        tx.objectStore('projects').put(p);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    });

    await page.reload();
    await page.getByRole('button', { name: 'Resume latest' }).click();
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });

    // Clean preexisting OPFS temp files
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      for await (const [name] of (root as unknown as { entries: () => AsyncIterable<[string, FileSystemHandle]> }).entries()) {
        if (name.startsWith('framely_stream_')) await root.removeEntry(name).catch(() => {});
      }
    });

    await page.getByRole('button', { name: 'Export Video' }).click();
    await page.getByRole('button', { name: '4k' }).click();
    await page.getByRole('button', { name: '60 fps' }).click();
    await page.getByRole('button', { name: 'Maximum' }).click();

    const [dl1] = await Promise.all([
      page.waitForEvent('download', { timeout: 840_000 }),
      page.getByRole('button', { name: 'Export MP4 Video' }).click(),
    ]);
    await expect(page.getByText('Export Complete')).toBeVisible({ timeout: 60_000 });

    const p1 = await dl1.path();
    expect(p1).toBeTruthy();
    const stat1 = await fs.stat(p1!);
    console.log(`[OPFS_LARGE_EXPORT] ${(stat1.size / (1024 * 1024)).toFixed(2)} MB`);
    // Confirm genuine >150 MB file without any mocking or threshold override
    expect(stat1.size).toBeGreaterThan(150 * 1024 * 1024);
    const hash1 = await sha256File(p1!);
    console.log('[OPFS_SHA256]', hash1);
    if (process.env.FRAMELY_STRESS_FILE) {
      await dl1.saveAs(process.env.FRAMELY_STRESS_FILE);
    }

    // Verify OPFS temp file remains active while modal is open and Download Again matches SHA-256
    const opfsWhileOpen = await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const entries: string[] = [];
      for await (const [name] of (root as unknown as { entries: () => AsyncIterable<[string, FileSystemHandle]> }).entries()) {
        if (name.startsWith('framely_stream_')) entries.push(name);
      }
      return entries;
    });
    expect(opfsWhileOpen.length).toBeGreaterThan(0);

    const [dl2] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }),
      page.getByRole('button', { name: 'Download Again' }).click(),
    ]);
    const p2 = await dl2.path();
    expect(await sha256File(p2!)).toBe(hash1);

    await page.getByRole('button', { name: 'Close export modal' }).click();
    await page.waitForTimeout(400);
    const opfsAfterClose = await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const entries: string[] = [];
      for await (const [name] of (root as unknown as { entries: () => AsyncIterable<[string, FileSystemHandle]> }).entries()) {
        if (name.startsWith('framely_stream_')) entries.push(name);
      }
      return entries;
    });
    expect(opfsAfterClose).toEqual([]);
    guards.assertClean();
  });

  test('5. Expanded network privacy, WCAG accessibility DOM audit, Diagnostics, and 10-viewport responsive visual matrix', async ({
    page,
  }) => {
    await fs.mkdir(EVIDENCE_DIR, { recursive: true });
    const guards = attachRuntimeGuards(page);
    const externalUrls: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (!url.startsWith('http://127.0.0.1:') && !url.startsWith('blob:') && !url.startsWith('data:')) {
        externalUrls.push(`${req.method()} ${url}`);
      }
    });

    const viewports = [
      { name: 'mobile_320x568', width: 320, height: 568 },
      { name: 'mobile_375x667', width: 375, height: 667 },
      { name: 'mobile_390x844', width: 390, height: 844 },
      { name: 'mobile_430x932', width: 430, height: 932 },
      { name: 'mobile_landscape_667x375', width: 667, height: 375 },
      { name: 'tablet_768x1024', width: 768, height: 1024 },
      { name: 'laptop_1024x768', width: 1024, height: 768 },
      { name: 'desktop_1280x720', width: 1280, height: 720 },
      { name: 'desktop_1366x768', width: 1366, height: 768 },
      { name: 'desktop_1440x900', width: 1440, height: 900 },
      { name: 'desktop_1920x1080', width: 1920, height: 1080 },
    ];

    // Check Homepage semantic landmarks, headings, accessible names, and zero overflow across all viewports
    await page.goto('/');
    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(120);
      const audit = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth > window.innerWidth;
        const h1Count = document.querySelectorAll('h1').length;
        const mainCount = document.querySelectorAll('main').length;
        const unnamedControls: string[] = [];
        for (const el of Array.from(document.querySelectorAll('button, a, input, select'))) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          const ariaLabel = el.getAttribute('aria-label')?.trim();
          const labelledBy = el.getAttribute('aria-labelledby')?.trim();
          const text = el.textContent?.trim();
          const title = el.getAttribute('title')?.trim();
          const placeholder = el.getAttribute('placeholder')?.trim();
          if (!ariaLabel && !labelledBy && !text && !title && !placeholder) {
            unnamedControls.push(el.tagName + ':' + el.className);
          }
        }
        return { overflow, h1Count, mainCount, unnamedControls };
      });
      expect(audit.overflow, `Horizontal overflow on homepage @ ${vp.name}`).toBe(false);
      expect(audit.h1Count).toBe(1);
      expect(audit.mainCount).toBeGreaterThanOrEqual(1);
      expect(audit.unnamedControls, `Unnamed controls @ ${vp.name}`).toEqual([]);
      if (vp.name === 'mobile_320x568' || vp.name === 'desktop_1440x900' || vp.name === 'desktop_1920x1080') {
        await page.screenshot({ path: path.join(EVIDENCE_DIR, `home_${vp.name}.png`) });
      }
    }

    // Verify Diagnostics Modal (Zero-Upload Network Audit) on LandingPage before entering Studio
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByRole('button', { name: /Studio tools and companion options|Tools/i }).click();
    await page.getByText('Engine diagnostics').first().click();
    await expect(page.getByText(/Local Engine Diagnostics|Zero-Upload Network Audit/i).first()).toBeVisible({ timeout: 10_000 });
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'diagnostics_1280x720.png') });
    await page.keyboard.press('Escape');

    // Open Studio at 1280x720 and inspect Studio mobile/desktop responsive shots
    const fixture = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });

    for (const vp of [
      { name: 'studio_320x568', width: 320, height: 568 },
      { name: 'studio_768x1024', width: 768, height: 1024 },
      { name: 'studio_1024x768', width: 1024, height: 768 },
      { name: 'studio_1366x768', width: 1366, height: 768 },
      { name: 'studio_1920x1080', width: 1920, height: 1080 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow, `Horizontal overflow in Studio @ ${vp.name}`).toBe(false);
      await page.screenshot({ path: path.join(EVIDENCE_DIR, `${vp.name}.png`) });
    }

    expect(externalUrls, `Unexpected external network requests: ${externalUrls.join(' | ')}`).toEqual([]);
    guards.assertClean();
  });
});
