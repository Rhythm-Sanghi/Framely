import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';

test.describe('Phase 1 Task 2: Explicit export fallback disclosure & error handling', () => {
  test('never silently downgrades MP4 to WebM when WebCodecs is unsupported; discloses differences and exports WebM only when confirmed', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.addInitScript(() => {
      // Simulate a browser without WebCodecs VideoEncoder while keeping MediaRecorder
      Object.defineProperty(window, 'VideoEncoder', {
        value: undefined,
        configurable: true,
        writable: true,
      });
    });

    await page.goto('/');
    const fixture = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });

    await page.getByRole('button', { name: /Export Video/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    // Attempt MP4 export -> must stop cleanly with explicit disclosure instead of silently creating a WebM download
    let downloadTriggered = false;
    page.on('download', () => {
      downloadTriggered = true;
    });

    await dialog.getByRole('button', { name: 'Export MP4 Video', exact: true }).click();
    const disclosure = dialog.getByTestId('webm-fallback-disclosure');
    await expect(disclosure).toBeVisible();
    await expect(disclosure).toContainText('.webm');
    await expect(disclosure).toContainText('real time');
    expect(downloadTriggered).toBe(false);

    // Cancel preserves modal and settings without starting any fallback export
    await dialog.getByTestId('cancel-webm-fallback-btn').click();
    await expect(disclosure).toBeHidden();
    expect(downloadTriggered).toBe(false);

    // Confirming WebM fallback runs WebM export accurately labeled as .webm
    await dialog.getByRole('button', { name: 'Export MP4 Video', exact: true }).click();
    await expect(disclosure).toBeVisible();
    const [dl] = await Promise.all([
      page.waitForEvent('download', { timeout: 45_000 }),
      dialog.getByTestId('accept-webm-fallback-btn').click(),
    ]);

    expect(dl.suggestedFilename()).toMatch(/\.webm$/i);
    const outPath = path.join(testInfo.outputDir, dl.suggestedFilename());
    await dl.saveAs(outPath);
    const stats = await fs.stat(outPath);
    expect(stats.size).toBeGreaterThan(500);
    await expect(dialog.getByText(dl.suggestedFilename())).toBeVisible();
  });

  test('does not offer WebM fallback when MP4 export hits a source error', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/');
    const fixture = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });

    // Remove the screen media blob from IndexedDB to simulate a missing source / storage error
    await page.evaluate(async () => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['mediaBlobs'], 'readwrite');
          tx.objectStore('mediaBlobs').clear();
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      });
    });

    await page.getByRole('button', { name: /Export Video/i }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Export MP4 Video', exact: true }).click();

    await expect(dialog.getByRole('alert')).toContainText(/not found in IndexedDB/i, { timeout: 15_000 });
    await expect(dialog.getByTestId('webm-fallback-disclosure')).toHaveCount(0);
  });
});
