import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';

test.describe('Phase 9: Backward Compatibility, Deep-Link Security, Exports & Accessibility Gate', () => {
  test('1. Migrates seeded v2.1.1 IndexedDB projects & interrupted recovery across reloads safely', async ({
    page,
    baseURL,
    browserName,
  }) => {
    test.setTimeout(90_000);

    await page.goto(baseURL!, { waitUntil: 'load' });
    await expect(page.getByRole('button', { name: /Try the demo/i }).first()).toBeVisible();

    // Seed real MP4 bytes from fixture into ScreenStudioWebDB so migrated v2.1.1 projects hold real playable media
    const mp4Bytes = Array.from(await fs.readFile(path.resolve('tests', 'fixtures', 'export-with-audio.mp4')));
    // Saved by dd890ce's database and project defaults using synthetic media.
    const project = JSON.parse(await fs.readFile('tests/fixtures/project-v2.1.1.json', 'utf8'));
    const errors: Error[] = [];
    page.on('pageerror', (error) => errors.push(error));
    const seeded = await page.evaluate(async ({ bytes, project, bufferStorage }) => {
      const blob = new Blob([new Uint8Array(bytes)], { type: 'video/mp4' });

      const req = indexedDB.open('ScreenStudioWebDB');
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });

      const tx = db.transaction(['projects', 'mediaBlobs', 'recordingChunks'], 'readwrite');
      const mediaStore = tx.objectStore('mediaBlobs');
      const projStore = tx.objectStore('projects');
      const chunkStore = tx.objectStore('recordingChunks');

      const payload = bufferStorage ? { dataBuffer: new Uint8Array(bytes).buffer } : { blob };
      // Reuse the fixture's real AAC track for the music and voiceover sources.
      for (const id of ['screen', 'cam', 'vo', 'music']) {
        mediaStore.put({ id, ...payload, mimeType: blob.type, createdAt: project.createdAt });
      }
      projStore.put(project);
      projStore.put({
        ...project,
        id: 'portrait',
        title: 'Legacy Portrait + Captions',
        canvasStyle: { ...project.canvasStyle, aspectRatio: '9:16' },
      });
      chunkStore.add({
        sessionId: 'sess_v211_interrupted',
        track: 'screen',
        index: 0,
        ...payload,
        mimeType: blob.type,
        timestamp: 1765880002000,
      });

      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      const storeNames = Array.from(db.objectStoreNames);
      db.close();
      return { dbName: 'ScreenStudioWebDB', storeNames };
    }, { bytes: mp4Bytes, project, bufferStorage: browserName === 'webkit' });

    const verifyPreview = async () => {
      const canvas = page.locator('canvas[data-media-ready="true"]').first();
      if (browserName === 'webkit') {
        const error = page.getByTestId('preview-error-overlay');
        await expect(canvas.or(error)).toBeVisible();
        if (await error.isVisible()) {
          await expect(error).toContainText(/cannot decode this video format or local object-URL stream/i);
          return;
        }
      }
      await expect(canvas).toBeVisible();
    };

    expect(seeded.dbName).toBe('ScreenStudioWebDB');
    expect(seeded.storeNames).toEqual(
      expect.arrayContaining(['projects', 'mediaBlobs', 'recordingChunks', 'brandPresets'])
    );

    // Reload twice to confirm migration idempotency + interrupted recovery banner + intact shared media
    await page.reload({ waitUntil: 'load' });
    await page.reload({ waitUntil: 'load' });

    await expect(page.getByRole('heading', { name: 'Legacy Screen + Zoom + Privacy' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Legacy Portrait + Captions' })).toBeVisible();
    await expect(page.getByText(/Recover unsaved recording/i)).toBeVisible();

    // Verify corrupt .framely archive rejection leaves existing migrated projects untouched
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles({
      name: 'corrupt-v211.framely',
      mimeType: 'application/zip',
      buffer: Buffer.from('not-a-valid-zip-payload'),
    });
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Legacy Screen + Zoom + Privacy' })).toBeVisible();

    // Open migrated v2.1.1 project -> renders canvas cleanly without data loss -> back -> delete copy A preserves shared blob for B
    await page.getByRole('button', { name: 'Open project Legacy Screen + Zoom + Privacy' }).click();
    await verifyPreview();
    await expect(page.getByRole('button', { name: 'Zoom at 0.1 seconds, 1.5 times' })).toBeVisible();
    await page.getByRole('button', { name: /Back to Projects/i }).click();

    await page.getByRole('button', { name: 'More actions for Legacy Screen + Zoom + Privacy' }).click();
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await page.getByTestId('confirm-delete-project-btn').click();
    await expect(page.getByRole('heading', { name: project.title })).toHaveCount(0);

    await page.getByRole('button', { name: 'Open project Legacy Portrait + Captions' }).click();
    await verifyPreview();
    const persisted = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      try {
        const tx = db.transaction('mediaBlobs');
        const records = await new Promise<{ blob?: Blob; dataBuffer?: ArrayBuffer; mimeType: string }[]>((resolve, reject) => {
          const req = tx.objectStore('mediaBlobs').getAll();
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        return Promise.all(records.map(async (r) => {
          const data = r.dataBuffer ?? await r.blob!.arrayBuffer();
          const digest = await crypto.subtle.digest('SHA-256', data);
          return { type: r.mimeType, hash: Array.from(new Uint8Array(digest)) };
        }));
      } finally {
        db.close();
      }
    });
    const hash = Array.from(createHash('sha256').update(Buffer.from(mp4Bytes)).digest());
    expect(persisted).toEqual(Array(4).fill({ type: 'video/mp4', hash }));
    expect(errors).toEqual([]);
  });

  test('2. Deep-link intents (?intent=record, webcam, demo-*, import) never trigger hardware access automatically', async ({
    page,
    baseURL,
  }) => {
    await page.addInitScript(() => {
      const calls: string[] = [];
      Object.assign(window, { hardwareRequests: calls });
      for (const key of ['getUserMedia', 'getDisplayMedia'] as const) {
        if (navigator.mediaDevices?.[key]) {
          navigator.mediaDevices[key] = async () => {
            calls.push(key);
            throw new DOMException('Unexpected hardware request', 'NotAllowedError');
          };
        }
      }
    });
    const intents = ['record', 'webcam', 'import', 'demo', 'demo-captions', 'demo-audio', 'demo-zoom', 'demo-camera', 'demo-overlays'];
    for (const intent of intents) {
      await page.goto(`${baseURL}/?intent=${intent}`, { waitUntil: 'domcontentloaded' });
      await expect(page).toHaveURL(new URL('/', baseURL).href);
      if (intent.startsWith('demo')) {
        await expect(page.getByRole('button', { name: /Back to Projects/i })).toBeVisible();
      } else if (intent === 'import') {
        await expect(page.locator('#import-video-btn')).toBeFocused();
      } else {
        await expect(page.getByRole('button', { name: /Back/i }).or(
          page.getByText(/capture is unavailable|recording is unavailable/i)
        ).first()).toBeVisible();
      }
      await page.waitForLoadState('networkidle');
      expect(await page.evaluate(() => (window as Window & { hardwareRequests: string[] }).hardwareRequests), intent).toEqual([]);
    }
  });

  test('3. Inspect real exported binaries (MP4, WebM, GIF, PNG, WAV, M4A, Opus, SRT, VTT, TXT) and OPFS cleanup', async ({
    page,
    baseURL,
    browserName,
  }, testInfo) => {
    test.skip(
      browserName !== 'chromium',
      'Full container export inspection across WebCodecs/MediaRecorder runs in Chromium'
    );
    test.setTimeout(120_000);

    await page.goto(baseURL!, { waitUntil: 'load' });
    const fixture = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });

    await page.getByRole('button', { name: /Export Video/i }).click();
    await expect(page.getByRole('dialog', { name: /Export Video/i })).toBeVisible();

    await fs.mkdir(testInfo.outputDir, { recursive: true });
    const ensureModalOpen = async () => {
      const newExportBtn = page.getByRole('button', { name: 'New Export', exact: true });
      if (await newExportBtn.isVisible().catch(() => false)) {
        await newExportBtn.click();
        return;
      }
      const dialog = page.getByRole('dialog');
      if (!(await dialog.isVisible().catch(() => false))) {
        await page.getByRole('button', { name: /Export Video/i }).click();
        await expect(dialog).toBeVisible();
      }
    };
    const downloadAndRead = async (filename: string, trigger: () => Promise<void>) => {
      await ensureModalOpen();
      const dlPromise = page.waitForEvent('download', { timeout: 60_000 });
      await trigger();
      const dl = await dlPromise;
      expect(path.extname(dl.suggestedFilename())).toBe(path.extname(filename));
      const outPath = path.join(testInfo.outputDir, filename);
      await dl.saveAs(outPath);
      return fs.readFile(outPath);
    };

    // 1) MP4 signature (ftyp) + Download Again availability
    const mp4Buf = await downloadAndRead('gate.mp4', async () => {
      await page.getByRole('button', { name: '720p', exact: true }).click();
      await page.getByRole('button', { name: /Export MP4 Video/i }).click();
    });
    expect(mp4Buf.subarray(4, 8).toString('ascii')).toBe('ftyp');
    await expect(page.getByRole('button', { name: 'Download Again', exact: true })).toBeVisible();

    // 2) Short Selected Timeline Range for fast WebM + GIF container checks
    await ensureModalOpen();
    await page.getByLabel('Export Range').selectOption('range');
    await page.getByLabel('Start (seconds)').fill('0.5');
    await page.getByLabel('End (seconds)').fill('2');

    const webmBuf = await downloadAndRead('gate.webm', async () => {
      await page.getByRole('button', { name: 'WebM', exact: true }).click();
      await page.getByRole('button', { name: /Export WebM Video/i }).click();
    });
    expect(webmBuf.subarray(0, 4).toString('hex')).toBe('1a45dfa3');

    const gifBuf = await downloadAndRead('gate.gif', async () => {
      await page.getByRole('button', { name: 'GIF', exact: true }).click();
      await page.getByRole('button', { name: /Export Animated GIF/i }).click();
    });
    expect(gifBuf.subarray(0, 6).toString('ascii')).toBe('GIF89a');

    // 3) Audio category -> WAV (RIFF....WAVE), M4A (ftyp if supported), Opus WebM (EBML)
    const wavBuf = await downloadAndRead('gate.wav', async () => {
      await page.getByTestId('export-category-audio').click();
      await page.getByTestId('audio-format-wav').click();
      await page.getByRole('button', { name: /Export WAV Audio/i }).click();
    });
    expect(wavBuf.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(wavBuf.subarray(8, 12).toString('ascii')).toBe('WAVE');

    await ensureModalOpen();
    await page.getByTestId('export-category-audio').click();
    const m4aBtn = page.getByTestId('audio-format-m4a');
    if (await m4aBtn.isEnabled().catch(() => false)) {
      const m4aBuf = await downloadAndRead('gate.m4a', async () => {
        await m4aBtn.click();
        await page.getByRole('button', { name: /Export M4A Audio/i }).click();
      });
      expect(m4aBuf.subarray(4, 8).toString('ascii')).toBe('ftyp');
    }

    const opusBuf = await downloadAndRead('gate-opus.webm', async () => {
      await page.getByTestId('export-category-audio').click();
      await page.getByTestId('audio-format-webm-opus').click();
      await page.getByRole('button', { name: /Export Opus WebM Audio/i }).click();
    });
    expect(opusBuf.subarray(0, 4).toString('hex')).toBe('1a45dfa3');

    // 4) Image category -> PNG (89 50 4E 47)
    const pngBuf = await downloadAndRead('gate.png', async () => {
      await page.getByTestId('export-category-image').click();
      await page.getByRole('button', { name: /Export PNG Image/i }).click();
    });
    expect(pngBuf.subarray(0, 4).toString('hex')).toBe('89504e47');

    // 5) Demo captions -> SRT / VTT / TXT export verification
    await page.goto(`${baseURL}/?intent=demo-captions`, { waitUntil: 'load' });
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 25_000 });
    await page.getByRole('button', { name: /Export Video/i }).click();
    await page.getByTestId('export-category-subtitles').click();
    for (const format of ['srt', 'vtt', 'txt']) {
      const bytes = await downloadAndRead('gate.' + format, async () => {
        await page.getByTestId('subtitle-format-' + format).click();
        await page.getByRole('button', { name: 'Export ' + format.toUpperCase() + ' Subtitles', exact: true }).click();
      });
      const text = bytes.toString('utf8').trim();
      if (format === 'txt') {
        expect(text).toMatch(/[a-z]{3}/i);
        expect(text).not.toContain('-->');
      } else {
        expect(text).toMatch(/\d{2}:\d{2}:\d{2}[.,]\d{3} --> /);
        if (format === 'vtt') expect(text).toMatch(/^WEBVTT/);
      }
    }

    // Confirm zero orphaned framely_stream_* temp files remain in OPFS
    const leftoverOpfs = await page.evaluate(async () => {
      if (!navigator.storage?.getDirectory) return [];
      const root = await navigator.storage.getDirectory();
      const left: string[] = [];
      for await (const [name] of (root as unknown as { entries: () => AsyncIterable<[string, FileSystemHandle]> }).entries()) {
        if (name.startsWith('framely_stream_')) left.push(name);
      }
      return left;
    });
    expect(leftoverOpfs).toEqual([]);
  });
});
