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

    const listFiles = () => page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const names: string[] = [];
      for await (const [name] of (root as unknown as { entries: () => AsyncIterable<[string, FileSystemHandle]> }).entries()) {
        if (name.startsWith('framely_stream_')) names.push(name);
      }
      return names;
    });
    expect(await listFiles()).toEqual([]);
    await page.getByRole('button', { name: 'Export Video' }).click();
    const stream = page.getByLabel(/Stream Directly to Disk/i);
    await stream.check();
    await page.getByRole('button', { name: 'Export MP4 Video' }).click();
    // An open writable can expose an additional browser-owned .crswap file.
    await expect.poll(listFiles).toContainEqual(expect.stringMatching(/\.mp4$/));
    await page.getByRole('button', { name: 'Cancel Export' }).click({ timeout: 10_000 });
    await expect.poll(listFiles).toEqual([]);
    await stream.check();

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

    const files = await listFiles();
    expect(files).toHaveLength(1);
    const other = await page.context().newPage();
    await other.goto('/');
    const canAcquire = await other.evaluate((name) =>
      navigator.locks.request(`framely_opfs_${name}`, { ifAvailable: true }, (lock) => Boolean(lock)), files[0]);
    expect(canAcquire).toBe(false);
    await other.close();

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
    await expect.poll(listFiles).toEqual([]);
  });
});
