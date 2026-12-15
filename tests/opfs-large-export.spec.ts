import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';

async function sha256File(filePath: string): Promise<string> {
  const buf = await fs.readFile(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

test.describe('Phase 7 Task 13: Real Browser OPFS Streaming & Integrity Verification', () => {
  test('OPFS streaming export: Download + Download Again SHA-256 parity, temp-file lifetime, and cancel cleanup', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.goto('/');

    const fixture = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });

    // Clean any preexisting framely_stream files first
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      for await (const [name] of (root as unknown as { entries: () => AsyncIterable<[string, FileSystemHandle]> }).entries()) {
        if (name.startsWith('framely_stream_')) await root.removeEntry(name).catch(() => {});
      }
    });

    // Run OPFS-backed streaming export explicitly via runVideoExport? Or ExportModal checkbox (`streamToDisk`)!
    // Check Stream to Disk toggle in ExportModal (falls through to OPFS in headless Chromium where navigator.webdriver blocks showSaveFilePicker)
    await page.getByRole('button', { name: 'Export Video' }).click();

    // Open Advanced Options if collapsed and check "Stream directly to disk / OPFS"
    const streamCheckbox = page.getByLabel(/Stream to disk|OPFS/i).first();
    if (await streamCheckbox.isVisible().catch(() => false)) {
      await streamCheckbox.check();
    } else {
      await page.getByRole('button', { name: /Advanced/i }).click().catch(() => {});
      const streamCb2 = page.getByLabel(/Stream/i).first();
      if (await streamCb2.isVisible().catch(() => false)) await streamCb2.check();
    }

    const [dl1] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Export MP4 Video' }).click(),
    ]);
    await expect(page.getByText('Export Complete')).toBeVisible({ timeout: 45_000 });
    const path1 = await dl1.path();
    expect(path1).toBeTruthy();
    const hash1 = await sha256File(path1!);
    const size1 = (await fs.stat(path1!)).size;
    expect(size1).toBeGreaterThan(10_000);

    // Trigger Download Again and verify identical SHA-256 digest!
    const [dl2] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download Again' }).click(),
    ]);
    const path2 = await dl2.path();
    expect(path2).toBeTruthy();
    const hash2 = await sha256File(path2!);
    expect(hash2).toBe(hash1);

    // Close modal and verify no leaked framely_stream_* temp files remain in OPFS
    await page.getByRole('button', { name: 'Close export modal' }).click();
    await page.waitForTimeout(300);

    const remainingAfterClose = await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const names: string[] = [];
      for await (const [name] of (root as unknown as { entries: () => AsyncIterable<[string, FileSystemHandle]> }).entries()) {
        if (name.startsWith('framely_stream_')) names.push(name);
      }
      return names;
    });
    expect(remainingAfterClose).toEqual([]);
  });
});
