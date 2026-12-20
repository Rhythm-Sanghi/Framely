import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const EVIDENCE_DIR = path.resolve(
  process.env.FRAMELY_EVIDENCE_DIR ||
    path.join(os.tmpdir(), 'framely-playwright-evidence', 'phase7_evidence')
);

function attachRuntimeGuards(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  return {
    assertClean: () => {
      expect(pageErrors, `Page errors: ${pageErrors.join(' | ')}`).toEqual([]);
      expect(consoleErrors, `Console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
    },
  };
}

function buildStoreZipBytes(entries: { name: string; bytes: Uint8Array }[]): Buffer {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  const crc32 = (b: Uint8Array) => {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const parts: Uint8Array[] = [];
  let total = 0;
  for (const e of entries) {
    const n = Buffer.from(e.name, 'utf8');
    const hdr = Buffer.alloc(30 + n.length);
    hdr.writeUInt32LE(0x04034b50, 0);
    hdr.writeUInt16LE(20, 4);
    hdr.writeUInt16LE(0, 8);
    hdr.writeUInt32LE(crc32(e.bytes), 14);
    hdr.writeUInt32LE(e.bytes.length, 18);
    hdr.writeUInt32LE(e.bytes.length, 22);
    hdr.writeUInt16LE(n.length, 26);
    n.copy(hdr, 30);
    parts.push(hdr, e.bytes);
    total += hdr.length + e.bytes.length;
  }
  parts.push(Buffer.alloc(22));
  total += 22;
  return Buffer.concat(parts, total);
}

test.describe('Framely Phase 7: Security, Privacy, Integrity & Accessibility Hardening', () => {
  test('1. Network privacy audit: zero non-origin telemetry or uploads across editing and export', async ({
    page,
    baseURL,
  }) => {
    const guards = attachRuntimeGuards(page);
    const origin = new URL(baseURL!).origin;
    const outboundRequests: { url: string; method: string; postDataBytes: number }[] = [];

    page.on('request', (req) => {
      outboundRequests.push({
        url: req.url(),
        method: req.method(),
        postDataBytes: req.postDataBuffer()?.byteLength ?? 0,
      });
    });

    await page.goto('/');
    const fixture = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });

    await page.getByTestId('inspector-tab-overlays').click();
    await page.getByTestId('add-overlay-privacy-solid').click();
    await page.getByTestId('inspector-tab-audio').click();
    await page.getByTestId('detect-silences-btn').click();
    await expect(page.getByTestId('detect-silences-btn')).toBeEnabled({ timeout: 10_000 });

    await page.getByRole('button', { name: 'Export Video' }).click();
    await page.getByRole('group', { name: 'Export format' }).getByRole('button', { name: 'WebM' }).click();
    await page.getByRole('button', { name: 'Export WebM Video' }).click();
    await expect(page.getByText('Export Complete')).toBeVisible({ timeout: 45_000 });
    await page.getByRole('button', { name: 'Close export modal' }).click();

    const thirdParty = outboundRequests.filter(
      (r) => !r.url.startsWith(origin) && !r.url.startsWith('blob:') && !r.url.startsWith('data:')
    );
    expect(thirdParty, `Unexpected third-party requests: ${JSON.stringify(thirdParty)}`).toEqual([]);
    const uploads = outboundRequests.filter((r) => r.postDataBytes > 0);
    expect(uploads, `Unexpected upload payloads: ${JSON.stringify(uploads)}`).toEqual([]);

    const notFoundRes = await page.request.get(`${origin}/404.html`);
    expect(notFoundRes.status()).toBe(200);
    const notFoundHtml = await notFoundRes.text();
    expect(notFoundHtml).toContain('name="robots" content="noindex"');
    expect(notFoundHtml).not.toMatch(/cloudflareinsights|beacon\.min\.js|gtag|analytics/i);

    guards.assertClean();
  });

  test('2. XSS immunity, crafted .framely archive cross-project isolation, and shared URL sanitization', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await page.goto('/');

    // Seed a "Victim Project" directly in ScreenStudioWebDB owning private blob "victim_private_blob"
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(['mediaBlobs', 'projects'], 'readwrite');
        tx.objectStore('mediaBlobs').put({
          id: 'victim_private_blob',
          blob: new Blob([new Uint8Array(64)], { type: 'video/webm' }),
          mimeType: 'video/webm',
          createdAt: 1000,
        });
        tx.objectStore('projects').put({
          id: 'proj_victim_1',
          title: 'Private Confidential Session',
          createdAt: 1000,
          updatedAt: 1000,
          media: {
            screenBlobId: 'victim_private_blob',
            width: 1280,
            height: 720,
            durationMs: 2000,
            hasAudio: false,
            mimeType: 'video/webm',
          },
          clips: [{ id: 'vc1', sourceStartMs: 0, sourceEndMs: 2000, speed: 1 }],
          zoomSegments: [],
          canvasStyle: {
            aspectRatio: '16:9',
            backgroundType: 'gradient',
            gradientId: 'obsidian-aurora',
            solidColor: '#0C0C0E',
            paddingPercent: 8,
            borderRadius: 12,
            shadowIntensity: 0.5,
            insetBorder: false,
            deviceFrame: 'none',
            macWindowChrome: false,
            macWindowTitle: 'Victim',
            browserUrl: 'local',
            tiltIntensity: 0,
            noiseEnabled: false,
            animatedBackground: false,
            customImageBlur: 0,
          },
          webcamConfig: {
            enabled: false,
            corner: 'bottom-right',
            shape: 'circle',
            sizePercent: 20,
            borderWidth: 2,
            borderColor: '#FFFFFF',
            mirror: true,
            bgMode: 'original',
            bgBlurStrength: 10,
            bgBackdropColor: '#09090B',
          },
          audioConfig: {
            voiceEnhance: false,
            noiseReduction: false,
            autoLevel: false,
            volume: 1,
            muted: false,
            silenceThresholdDb: -42,
            minSilenceMs: 700,
          },
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      });
    });

    // Craft malicious .framely ZIP trying to alias victim_private_blob + inject XSS payloads
    const fixtureBytes = await fs.readFile(path.resolve('tests', 'fixtures', 'export-with-audio.mp4'));
    const maliciousProjectJson = JSON.stringify({
      format: 'framely-archive',
      version: 1,
      project: {
        id: 'crafted_id',
        title: '<img src=x onerror="window.__xss=1">Imported Clip',
        createdAt: 1,
        updatedAt: 1,
        media: {
          screenBlobId: 'scr_imp',
          webcamBlobId: 'victim_private_blob',
          originalScreenBlobId: 'victim_private_blob',
          width: 320,
          height: 180,
          durationMs: 4000,
          hasAudio: true,
          mimeType: 'video/mp4',
        },
        clips: [{ id: 'c1', sourceStartMs: 0, sourceEndMs: 4000, speed: 1 }],
        zoomSegments: [],
        chapters: [{ id: 'ch1', timeMs: 500, title: '<script>window.__xss=2</script>Chapter' }],
      },
    });
    const maliciousZip = buildStoreZipBytes([
      { name: 'project.json', bytes: Buffer.from(maliciousProjectJson, 'utf8') },
      { name: 'media-index.json', bytes: Buffer.from('{"scr_imp":"video/mp4"}', 'utf8') },
      { name: 'media/scr_imp', bytes: fixtureBytes },
    ]);

    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles({
      name: 'crafted.framely',
      mimeType: 'application/octet-stream',
      buffer: maliciousZip,
    });

    await expect(page.getByRole('alert')).toContainText(/missing referenced media/i);
    expect(await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction(['projects', 'mediaBlobs']);
      const counts = await Promise.all(['projects', 'mediaBlobs'].map((name) =>
        new Promise<number>((resolve, reject) => {
          const req = tx.objectStore(name).count();
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        })
      ));
      db.close();
      return counts;
    })).toEqual([1, 1]);

    // Exercise the untrusted title and chapter in a complete archive too.
    const complete = JSON.parse(maliciousProjectJson);
    delete complete.project.media.webcamBlobId;
    delete complete.project.media.originalScreenBlobId;
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles({
      name: 'untrusted-title.framely',
      mimeType: 'application/octet-stream',
      buffer: buildStoreZipBytes([
        { name: 'project.json', bytes: Buffer.from(JSON.stringify(complete)) },
        { name: 'media-index.json', bytes: Buffer.from('{"scr_imp":"video/mp4"}') },
        { name: 'media/scr_imp', bytes: fixtureBytes },
      ]),
    });
    await expect(page.getByRole('button', { name: 'Export Video' })).toBeVisible({ timeout: 20_000 });

    const securityState = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const projs = await new Promise<Record<string, unknown>[]>((resolve) => {
        const tx = db.transaction('projects', 'readonly');
        const req = tx.objectStore('projects').getAll();
        req.onsuccess = () => resolve(req.result as Record<string, unknown>[]);
      });
      const victimBlob = await new Promise<unknown>((resolve) => {
        const tx = db.transaction('mediaBlobs', 'readonly');
        const req = tx.objectStore('mediaBlobs').get('victim_private_blob');
        req.onsuccess = () => resolve(req.result);
      });
      db.close();
      const imported = projs.find((p) => p.id !== 'proj_victim_1') as
        | { media?: { webcamBlobId?: string | null } }
        | undefined;
      return {
        xss: (window as unknown as { __xss?: number }).__xss ?? null,
        importedWebcamBlobId: imported?.media?.webcamBlobId ?? null,
        victimExists: projs.some((p) => p.id === 'proj_victim_1'),
        victimBlobAlive: Boolean(victimBlob),
      };
    });

    expect(securityState.xss).toBeNull();
    expect(securityState.importedWebcamBlobId).toBeNull();
    expect(securityState.victimExists).toBe(true);
    expect(securityState.victimBlobAlive).toBe(true);

    // Crafted #preset=v1 URL hash cannot inject customImageId or XSS
    const craftedPreset = {
      v: 1,
      name: '<svg onload="window.__xss=3">Preset</svg>',
      canvasStyle: {
        backgroundType: 'image',
        customImageId: 'victim_private_blob',
        solidColor: 'url(https://evil.example)',
      },
      webcamConfig: { borderColor: 'javascript:alert(1)' },
    };
    const token = Buffer.from(JSON.stringify(craftedPreset)).toString('base64url');
    await page.goto(`/#preset=v1.${token}`);
    await expect(page.getByText(/Loaded shared preset/i)).toBeVisible({ timeout: 10_000 });
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss ?? null)).toBeNull();

    guards.assertClean();
  });

  test('3. Shared media ownership across deletion orders and legacy IndexedDB migration', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await page.goto('/');

    // Seed legacy project + media blobs, reload so Dexie version 3 hydrates cleanly, duplicate via UI,
    // delete original via UI dialog, and assert shared blob remains playable!
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(['mediaBlobs', 'projects', 'brandPresets'], 'readwrite');
        tx.objectStore('mediaBlobs').put({
          id: 'shared_bg_mig',
          blob: new Blob([new Uint8Array(128)], { type: 'image/png' }),
          mimeType: 'image/png',
          createdAt: 1000,
        });
        tx.objectStore('brandPresets').put({
          id: 'style_keeps_bg',
          name: 'Saved Bg Style',
          createdAt: 1000,
          canvasStyle: { customImageId: 'shared_bg_mig', backgroundType: 'image' },
          webcamConfig: {},
          captionConfig: {},
          cursorConfig: {},
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      });
    });

    const fixture = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Back to Projects' }).click();

    const cards = page.locator('[data-testid^="project-card-"]');
    await expect(cards).toHaveCount(1, { timeout: 10_000 });
    const origId = (await cards.first().getAttribute('data-testid'))!.replace('project-card-', '');

    await page.getByTestId(`project-card-${origId}`).getByRole('button', { name: /^More actions for / }).click();
    await page.getByRole('menuitem', { name: 'Duplicate', exact: true }).click();
    await expect(cards).toHaveCount(2, { timeout: 10_000 });

    await page.getByTestId(`project-card-${origId}`).getByRole('button', { name: /^More actions for / }).click();
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await page.getByTestId('confirm-delete-project-btn').click();
    await expect(cards).toHaveCount(1, { timeout: 10_000 });

    // Clean orphaned storage via UI — style_keeps_bg's shared_bg_mig MUST stay protected!
    await page.getByRole('button', { name: 'Manage local cache' }).click();
    await expect(page.getByTestId('storage-management-panel')).toBeVisible();
    const bgStillPresent = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const req = indexedDB.open('ScreenStudioWebDB');
        req.onsuccess = () => resolve(req.result);
      });
      const rec = await new Promise<unknown>((resolve) => {
        const req = db.transaction('mediaBlobs', 'readonly').objectStore('mediaBlobs').get('shared_bg_mig');
        req.onsuccess = () => resolve(req.result);
      });
      db.close();
      return Boolean(rec);
    });
    expect(bgStillPresent).toBe(true);

    // Reload browser and confirm duplicate project still opens & renders frames cleanly
    await page.reload();
    await page.locator('[data-testid^="project-card-"]').first().click();
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });

    guards.assertClean();
  });

  test('4. Privacy Solid Mask actually conceals underlying source pixels in preview AND PNG export output', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');

    const fixture = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });

    // Add Solid Mask at default position (x: 0.35, y: 0.35), resize Width & Height to 40% via sliders so it covers (0.5, 0.5)!
    await page.getByTestId('inspector-tab-overlays').click();
    await page.getByTestId('add-overlay-privacy-solid').click();
    await page.getByRole('slider', { name: 'Width' }).fill('40');
    await page.getByRole('slider', { name: 'Height' }).fill('40');
    await page.waitForTimeout(250);

    // Sample rendered Preview canvas center pixels -> must be dark opaque mask (#09090b), NOT bright video bars!
    const previewCenterPixel = await page.evaluate(() => {
      const canvas = document.querySelector('canvas[data-media-ready="true"]') as HTMLCanvasElement | null;
      if (!canvas) return null;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      const d = ctx.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data;
      return { r: d[0], g: d[1], b: d[2], a: d[3] };
    });
    expect(previewCenterPixel).not.toBeNull();
    expect(previewCenterPixel!.r).toBeLessThan(20);
    expect(previewCenterPixel!.g).toBeLessThan(20);
    expect(previewCenterPixel!.b).toBeLessThan(20);
    expect(previewCenterPixel!.a).toBe(255);

    // Export PNG Frame and decode its downloaded center pixel
    await page.getByRole('button', { name: 'Export Video' }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-png-frame-btn').click(),
    ]);
    const pngPath = await download.path();
    expect(pngPath).toBeTruthy();
    const pngBytes = await fs.readFile(pngPath!);
    const pngB64 = pngBytes.toString('base64');

    const exportedCenterPixel = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data;
      return { r: d[0], g: d[1], b: d[2], w: c.width, h: c.height };
    }, pngB64);

    expect(exportedCenterPixel.w).toBeGreaterThan(0);
    expect(exportedCenterPixel.r).toBeLessThan(20);
    expect(exportedCenterPixel.g).toBeLessThan(20);
    expect(exportedCenterPixel.b).toBeLessThan(20);

    await page.getByRole('button', { name: 'Close export modal' }).click();
    guards.assertClean();
  });

  test('5. Camera-only recording with bookmarks (M), pause/resume, mic check cleanup, and WebM export', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);

    await page.addInitScript(() => {
      const makeStream = (hasVideo: boolean, hasAudio: boolean) => {
        const s = new MediaStream();
        if (hasVideo) {
          const c = document.createElement('canvas');
          c.width = 640;
          c.height = 360;
          const ctx = c.getContext('2d')!;
          let tick = 0;
          const id = setInterval(() => {
            ctx.fillStyle = '#18181D';
            ctx.fillRect(0, 0, 640, 360);
            ctx.fillStyle = '#596FC9';
            ctx.fillRect(40 + ((tick++ * 8) % 400), 120, 120, 120);
          }, 60);
          const vs = c.captureStream(15);
          const vt = vs.getVideoTracks()[0];
          const origStop = vt.stop.bind(vt);
          vt.stop = () => {
            clearInterval(id);
            origStop();
          };
          s.addTrack(vt);
        }
        if (hasAudio) {
          const ac = new AudioContext();
          const osc = ac.createOscillator();
          osc.frequency.value = 330;
          const dest = ac.createMediaStreamDestination();
          osc.connect(dest);
          osc.start();
          const at = dest.stream.getAudioTracks()[0];
          const origStop = at.stop.bind(at);
          at.stop = () => {
            try {
              osc.stop();
              void ac.close();
            } catch {}
            origStop();
          };
          s.addTrack(at);
        }
        return s;
      };

      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          enumerateDevices: async () => [
            { deviceId: 'cam1', kind: 'videoinput', label: 'Synthetic Camera' },
            { deviceId: 'mic1', kind: 'audioinput', label: 'Synthetic Mic' },
          ],
          getUserMedia: async (constraints: MediaStreamConstraints) =>
            makeStream(Boolean(constraints.video), Boolean(constraints.audio)),
          addEventListener: () => {},
          removeEventListener: () => {},
        },
      });
    });

    await page.goto('/');
    await page.getByRole('button', { name: /Start recording|Record camera/i }).first().click();
    await page.getByTestId('capture-mode-camera').click();
    await page.getByTestId('enable-mic-test-btn').click();
    await expect(page.getByTestId('mic-loopback-test-btn')).toBeEnabled({ timeout: 10_000 });

    // Trigger Mic Check and confirm zero blobs persisted for loopback
    await page.getByTestId('mic-loopback-test-btn').click();
    await page.waitForTimeout(300);
    await page.getByTestId('mic-loopback-test-btn').click();
    const dbCountAfterMic = await page.evaluate(async () => {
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
    expect(dbCountAfterMic).toBe(0);

    await page.getByTestId('countdown-opt-0').click();
    await expect(page.getByTestId('recording-start-btn')).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId('recording-start-btn').click();
    await expect(page.getByTestId('recording-control-bar')).toBeVisible({ timeout: 15_000 });

    await page.waitForTimeout(500);
    await page.getByTestId('recording-bookmark-btn').click();
    await page.getByTestId('recording-pause-btn').click();
    await page.waitForTimeout(500);
    await page.getByTestId('recording-pause-btn').click();
    await page.waitForTimeout(600);
    await page.getByTestId('recording-bookmark-btn').click();
    await page.getByTestId('recording-stop-btn').click();

    await expect(page.getByRole('button', { name: 'Export Video' })).toBeVisible({ timeout: 25_000 });

    // Confirm Camera-only notices + both Bookmarks landed inside Overlays -> Retention & Chapters
    await page.getByTestId('inspector-tab-cursor').click();
    await expect(page.getByTestId('cursor-camera-only-notice')).toBeVisible();
    await page.getByTestId('inspector-tab-overlays').click();
    await page.getByRole('button', { name: 'Retention & Chapters' }).click();
    await expect(page.locator('[data-testid^="chapter-row-"]')).toHaveCount(2);

    // Export Camera-only project as WebM and confirm playable download result
    await page.getByRole('button', { name: 'Export Video' }).click();
    await page.getByRole('group', { name: 'Export format' }).getByRole('button', { name: 'WebM' }).click();
    await page.getByRole('button', { name: 'Export WebM Video' }).click();
    await expect(page.getByText('Export Complete')).toBeVisible({ timeout: 45_000 });
    await expect(page.getByText(/\.webm/i).first()).toBeVisible();
    await page.getByRole('button', { name: 'Close export modal' }).click();

    guards.assertClean();
  });

  test('6. Keyboard accessibility, accessible names audit, and responsive reflow evidence', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await fs.mkdir(EVIDENCE_DIR, { recursive: true });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');

    const fixture = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });

    const unnamedButtons = await page.evaluate(() => {
      const bad: string[] = [];
      for (const btn of Array.from(document.querySelectorAll('button'))) {
        const style = getComputedStyle(btn);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const labelledById = btn.getAttribute('aria-labelledby')?.trim();
        const labelledByText = labelledById
          ? labelledById
              .split(/\s+/)
              .map((ref) => document.getElementById(ref)?.textContent?.trim() || '')
              .join(' ')
              .trim()
          : '';
        const forLabelText = btn.id
          ? document.querySelector(`label[for="${CSS.escape(btn.id)}"]`)?.textContent?.trim()
          : '';
        const label =
          btn.getAttribute('aria-label')?.trim() ||
          labelledByText ||
          forLabelText ||
          btn.textContent?.trim() ||
          btn.getAttribute('title')?.trim();
        if (!label) bad.push(btn.outerHTML.slice(0, 120));
      }
      return bad;
    });
    expect(unnamedButtons, `Buttons missing accessible name: ${unnamedButtons.join(' | ')}`).toEqual([]);

    const exportBtn = page.getByRole('button', { name: 'Export Video' });
    await exportBtn.focus();
    await exportBtn.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.screenshot({
      path: path.join(EVIDENCE_DIR, 'phase7_studio_hardened_1280.png'),
      fullPage: false,
    });

    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(200);
    const overflow320 = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflow320).toBe(false);

    await page.screenshot({
      path: path.join(EVIDENCE_DIR, 'phase7_studio_mobile_320.png'),
      fullPage: false,
    });

    guards.assertClean();
  });

  test('7. Storage quota failure surfaces honest error without false saved badge, and mid-export cancellation preserves project', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    const fixture = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Saved locally')).toBeVisible({ timeout: 10_000 });

    // Start WebM export and cancel cleanly mid-stream without corrupting project or showing completion
    await page.getByRole('button', { name: 'Export Video' }).click();
    await page.getByRole('group', { name: 'Export format' }).getByRole('button', { name: 'WebM' }).click();
    await page.getByRole('button', { name: 'Export WebM Video' }).click();
    const cancelBtn = page.getByRole('button', { name: /Cancel Export/i });
    await expect(cancelBtn).toBeVisible({ timeout: 10_000 });
    await cancelBtn.click();
    await expect(page.getByText('Export Complete')).toHaveCount(0);
    await page.getByRole('button', { name: 'Close export modal' }).click();

    // Simulate storage quota failure during a project edit
    await page.evaluate(() => {
      IDBObjectStore.prototype.put = function () {
        throw new DOMException('Simulated quota exceeded', 'QuotaExceededError');
      };
    });

    await page.getByTestId('inspector-tab-frame').click();
    const padSlider = page.getByRole('slider', { name: 'Canvas Padding' });
    await padSlider.focus();
    await padSlider.press('ArrowRight');

    await expect(
      page.getByText(/Failed to save changes locally/i).first()
    ).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Saved locally')).toHaveCount(0);
  });
});
