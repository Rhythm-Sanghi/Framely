import { chromium, expect, test, type Page } from '@playwright/test';

const recordingTest = test.extend({
  page: async ({ baseURL }, use) => {
    const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
    try {
      await use(await browser.newPage({ baseURL, permissions: ['microphone', 'camera'] }));
    } finally {
      await browser.close();
    }
  },
});

async function counts(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('ScreenStudioWebDB');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const stores = ['recordingChunks', 'mediaBlobs', 'projects'];
    const tx = db.transaction(stores);
    const totals = await Promise.all(stores.map(name => new Promise<number>((resolve, reject) => {
      const req = tx.objectStore(name).count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    })));
    db.close();
    return { chunks: totals[0], media: totals[1], projects: totals[2] };
  });
}

async function recordNote(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await page.getByTestId('capture-mode-audio').click();
  await page.getByTestId('countdown-opt-0').click();
  await page.getByTestId('recording-start-btn').click();
  await expect(page.getByTestId('recording-control-bar')).toBeVisible();
  await expect.poll(async () => (await counts(page)).chunks).toBeGreaterThan(0);
  await page.getByTestId('recording-stop-btn').click();
  await expect(page.getByTestId('recorded-audio-note-card')).toBeVisible();
}

recordingTest('disconnect alerts leave Stop clickable while screen sharing continues', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await page.evaluate(() => {
    const devices = navigator.mediaDevices;
    const original = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async options => {
      const stream = await original(options);
      for (const track of stream.getTracks()) {
        window.addEventListener('disconnect-inputs', () => {
          if (track.readyState === 'live') {
            track.stop();
            track.dispatchEvent(new Event('ended'));
          }
        }, { once: true });
      }
      return stream;
    };
  });
  await page.getByRole('button', { name: 'Start recording' }).click();
  await page.getByTestId('capture-mode-screen-cam').click();
  await page.getByTestId('countdown-opt-0').click();
  const mic = page.getByRole('switch', { name: 'Microphone' });
  if (await mic.getAttribute('aria-checked') !== 'true') await mic.click();
  await page.getByTestId('recording-start-btn').click();
  await expect.poll(async () => (await counts(page)).chunks).toBeGreaterThanOrEqual(4);
  await page.evaluate(() => window.dispatchEvent(new Event('disconnect-inputs')));
  const alerts = page.getByTestId('toast-container');
  await expect(alerts).toContainText('Microphone disconnected');
  await expect(alerts).toContainText('Webcam disconnected');
  await page.getByTestId('recording-stop-btn').click({ timeout: 5000 });
  await expect(page.locator('canvas[data-media-ready=true]').first()).toBeVisible();
});

recordingTest('black-only Stop keeps the original until recovery is explicitly accepted', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d')!;
      const stream = canvas.captureStream(30);
      const paint = () => {
        if (stream.active) {
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          requestAnimationFrame(paint);
        }
      };
      paint();
      return stream;
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await page.getByTestId('capture-mode-screen').click();
  await page.getByTestId('countdown-opt-0').click();
  await page.getByLabel('System Audio').uncheck();
  const mic = page.getByRole('switch', { name: 'Microphone' });
  if (await mic.getAttribute('aria-checked') === 'true') await mic.click();
  await page.getByTestId('recording-start-btn').click();
  await page.getByTestId('recording-stop-btn').click();
  await expect(page.getByTestId('recording-finalization-error')).toContainText(/picture/i, { timeout: 12000 });
  const held = await counts(page);
  expect(held.chunks).toBeGreaterThan(0);
  expect(held.projects).toBe(0);
  await expect(page.getByTestId('finalization-download-fallback-btn')).toBeVisible();
  await page.getByTestId('finalization-back-landing-btn').click();
  const recover = page.getByRole('button', { name: /recover project/i });
  for (const keep of [false, true]) {
    await page.reload();
    const prompt = page.waitForEvent('dialog');
    const click = recover.click();
    const dialog = await prompt;
    expect(dialog.message()).toMatch(/black/i);
    if (keep) await dialog.accept();
    else await dialog.dismiss();
    await click;
    if (!keep) {
      await expect(page.getByText(/recovery cancelled/i).first()).toBeVisible();
      expect(await counts(page)).toEqual(held);
    }
  }
  await expect(page.locator('canvas[data-media-ready=true]').first()).toBeVisible();
  expect(await counts(page)).toEqual({ chunks: 0, media: 1, projects: 1 });
});

recordingTest('a two-second silent take keeps the final still through Stop', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const context = canvas.getContext('2d')!;
      const stream = canvas.captureStream(30);
      // Produce a short moving prefix followed by a static tab with no new frames.
      let i = 0;
      const interval = setInterval(() => {
        context.fillStyle = i % 2 ? '#597fc9' : '#fcdb10';
        context.fillRect(0, 0, 640, 360);
        if (++i === 24) clearInterval(interval);
      }, 40);
      return stream;
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await page.getByTestId('capture-mode-screen').click();
  await page.getByTestId('countdown-opt-0').click();
  await page.getByLabel('System Audio').uncheck();
  const mic = page.getByRole('switch', { name: 'Microphone' });
  if (await mic.getAttribute('aria-checked') === 'true') await mic.click();
  await page.getByTestId('recording-start-btn').click();
  await expect(page.getByTestId('recording-control-bar')).toBeVisible();
  // This is the measured recording interval, independent of encoder events.
  const started = await page.evaluate(() => performance.now());
  await page.waitForFunction(t => performance.now() - t >= 2000, started);
  await page.getByTestId('recording-stop-btn').click();
  await expect(page.locator('canvas[data-media-ready=true]').first()).toBeVisible();
  const duration = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('ScreenStudioWebDB');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const request = db.transaction('projects').objectStore('projects').getAll();
    db.close();
    return new Promise<number>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result[0].clips[0].sourceEndMs);
      request.onerror = () => reject(request.error);
    });
  });
  expect(duration).toBeGreaterThanOrEqual(2000);
});

recordingTest('both recorded tracks decode changing frames after a cross-cluster seek', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await page.getByTestId('capture-mode-screen-cam').click();
  await page.getByTestId('countdown-opt-0').click();
  await page.getByTestId('recording-start-btn').click();
  await expect(page.getByTestId('recording-control-bar')).toBeVisible();
  await expect.poll(async () => (await counts(page)).chunks, { timeout: 15000 }).toBeGreaterThanOrEqual(12);
  await page.getByTestId('recording-stop-btn').click();
  await expect(page.locator('canvas[data-media-ready=true]').first()).toBeVisible();
  const tracks = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('ScreenStudioWebDB');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const media = await new Promise<{ blob: Blob }[]>((resolve, reject) => {
      const req = db.transaction('mediaBlobs').objectStore('mediaBlobs').getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return Promise.all(media.map(async ({ blob }) => {
      const video = document.createElement('video');
      video.muted = true;
      video.src = URL.createObjectURL(blob);
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 180;
      const frame = async (time: number) => {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`Seek stalled at ${time}s`)), 5000);
          video.onseeked = () => { clearTimeout(timer); resolve(); };
          video.currentTime = time;
        });
        canvas.getContext('2d')!.drawImage(video, 0, 0, 320, 180);
        return canvas.toDataURL();
      };
      try {
        await video.play();
        video.pause();
        const first = await frame(0.25);
        return first !== await frame(1.75);
      } finally {
        URL.revokeObjectURL(video.src);
      }
    }));
  });
  expect(tracks).toEqual([true, true]);
});

recordingTest('a stopped voice note survives reload until a project owns its audio', async ({ page }) => {
  await recordNote(page);
  await page.reload();
  const recovery = page.getByTestId('project-library-recovery');
  await expect(recovery).toBeVisible({ timeout: 5000 });
  await recovery.getByRole('button', { name: /recover project/i }).click();
  await expect(page.locator('canvas[data-media-ready=true]').first()).toBeVisible();
  expect(await counts(page)).toEqual({ chunks: 0, media: 1, projects: 1 });
});

test('unreadable recovery data survives until explicit discard', async ({ page }) => {
  await page.goto('/#local-projects');
  await expect(page.getByTestId('project-library-empty')).toBeAttached();
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('ScreenStudioWebDB');
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('recordingChunks', 'readwrite');
      tx.objectStore('recordingChunks').add({
        sessionId: 'incomplete', index: 0, track: 'audio', timestamp: Date.now(),
        dataBuffer: new Uint8Array([1, 2, 3]).buffer, mimeType: 'audio/webm',
      });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
  }));
  await page.reload();
  const recovery = page.getByTestId('project-library-recovery');
  await recovery.getByRole('button', { name: /recover project/i }).click();
  await expect(page.getByText(/No playable chunks|could not play/i).first()).toBeVisible({ timeout: 8000 });
  expect(await counts(page)).toEqual({ chunks: 1, media: 0, projects: 0 });
  await recovery.getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Discard recording', exact: true }).click();
  await expect.poll(() => counts(page)).toEqual({ chunks: 0, media: 0, projects: 0 });
});

recordingTest('failed chunk cleanup cannot leave a saved project pointing at deleted media', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await page.getByTestId('capture-mode-audio').click();
  await page.getByTestId('countdown-opt-0').click();
  await page.getByTestId('recording-start-btn').click();
  await expect(page.getByTestId('recording-control-bar')).toBeVisible();
  await expect.poll(async () => (await counts(page)).chunks).toBeGreaterThan(0);
  await page.reload();
  const recovery = page.getByTestId('project-library-recovery');
  await expect(recovery).toBeVisible();
  const before = await counts(page);
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function (key) {
      if (this.name === 'recordingChunks') throw new DOMException('Cleanup interrupted', 'AbortError');
      return original.call(this, key);
    };
  });
  await recovery.getByRole('button', { name: /recover project/i }).click();
  await expect(page.getByText(/Cleanup interrupted|Recovery failed/i).first()).toBeVisible({ timeout: 8000 });
  expect(await counts(page)).toEqual(before);
  await page.reload();
  await recovery.getByRole('button', { name: /recover project/i }).click();
  await expect(page.locator('canvas[data-media-ready=true]').first()).toBeVisible();
  expect(await counts(page)).toEqual({ chunks: 0, media: 1, projects: 1 });
});

recordingTest('microphone disconnection finalizes a recoverable voice note without a second stop', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    const devices = navigator.mediaDevices;
    const original = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async options => {
      const stream = await original(options);
      const track = stream.getAudioTracks()[0];
      if (track) window.addEventListener('disconnect-mic', () => {
        track.dispatchEvent(new Event('ended'));
        track.stop();
      }, { once: true });
      return stream;
    };
  });
  await page.getByRole('button', { name: 'Start recording' }).click();
  await page.getByTestId('capture-mode-audio').click();
  await page.getByTestId('countdown-opt-0').click();
  await page.getByTestId('recording-start-btn').click();
  await expect.poll(async () => (await counts(page)).chunks).toBeGreaterThan(0);
  await page.evaluate(() => window.dispatchEvent(new Event('disconnect-mic')));
  await expect(page.getByTestId('recorded-audio-note-card')).toBeVisible({ timeout: 8000 });
  await page.getByTestId('open-voice-in-studio-btn').click();
  await expect(page.locator('canvas[data-media-ready=true]').first()).toBeVisible();
  expect(await counts(page)).toEqual({ chunks: 0, media: 1, projects: 1 });
});

recordingTest('a mid-recording quota failure stops the mic and keeps the written prefix', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await page.getByTestId('capture-mode-audio').click();
  await page.getByTestId('countdown-opt-0').click();
  await page.getByTestId('recording-start-btn').click();
  await expect(page.getByTestId('recording-control-bar')).toBeVisible();
  await expect.poll(async () => (await counts(page)).chunks).toBeGreaterThan(0);
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (value, key) {
      if (this.name === 'recordingChunks') throw new DOMException('Full disk', 'QuotaExceededError');
      return add.call(this, value, key);
    };
  });
  await expect(page.getByTestId('recording-control-bar')).toHaveCount(0, { timeout: 7000 });
  await expect(page.getByText(/could not save all/i).first()).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('project-library-recovery')).toBeVisible();
  await page.getByRole('button', { name: /recover project/i }).click();
  await expect(page.locator('canvas[data-media-ready=true]').first()).toBeVisible();
  expect(await counts(page)).toEqual({ chunks: 0, media: 1, projects: 1 });
});

recordingTest('attaching a voice note cannot overwrite a newer project revision', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file][accept*=".framely"]').setInputFiles('tests/fixtures/export-with-audio.mp4');
  await expect(page.locator('canvas[data-media-ready=true]').first()).toBeVisible();
  await page.getByTitle('Back to Projects').click();
  await expect(page.locator('.library-open')).toBeVisible();
  await recordNote(page);
  await expect(page.getByLabel('Target project for voiceover')).toBeVisible();
  const before = await counts(page);
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('ScreenStudioWebDB');
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('projects', 'readwrite');
      const store = tx.objectStore('projects');
      const read = store.getAll();
      read.onsuccess = () => {
        const current = read.result[0];
        store.put({ ...current, title: 'Newer edit', updatedAt: current.updatedAt + 5000 });
      };
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
  }));
  await page.getByRole('button', { name: 'Add to Project Timeline' }).click();
  await expect(page.getByText(/target project changed/i)).toBeVisible();
  expect(await counts(page)).toEqual(before);
  await page.getByTestId('open-voice-in-studio-btn').click();
  await expect(page.locator('canvas[data-media-ready=true]').first()).toBeVisible();
  await page.getByTitle('Back to Projects').click();
  await expect(page.getByText('Newer edit', { exact: true }).first()).toBeVisible();
  expect(await counts(page)).toEqual({ chunks: 0, media: 2, projects: 2 });
});
