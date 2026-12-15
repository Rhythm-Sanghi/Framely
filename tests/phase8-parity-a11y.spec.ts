import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';

function makeWavDataBytes(durationSec: number, freqHz: number, amplitude = 0.25): number[] {
  const sampleRate = 48000;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataBytes = numSamples * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * amplitude;
    view.setInt16(44 + i * 2, Math.max(-32767, Math.min(32767, Math.round(sample * 32767))), true);
  }
  return Array.from(new Uint8Array(buf));
}

test.describe('Phase 8 Staging: Complex MP4/WebM Parity & WCAG Contrast Audit', () => {
  test('1. Complex project (Captions + Webcam + Voiceover + Ducked Music + Audio Enhance + Freeze + Zoom + Mask) achieves MP4 & WebM duration/audio/video parity', async ({
    page,
  }, testInfo) => {
    test.setTimeout(180_000);
    const pageErrors: string[] = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');

    const fixture = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Saved locally')).toBeVisible({ timeout: 10_000 });

    const voWav = makeWavDataBytes(1.5, 440, 0.3);
    const musicWav = makeWavDataBytes(4.0, 220, 0.15);

    // Enrich project with webcam overlay, captions, voiceover, ducked music, voice enhance/NR/auto-level,
    // freeze clip, zoom, and privacy solid mask cleanly via IndexedDB + reload
    await page.evaluate(
      async ({ voBytes, musicBytes }) => {
        const db = await new Promise<IDBDatabase>((resolve) => {
          const req = indexedDB.open('ScreenStudioWebDB');
          req.onsuccess = () => resolve(req.result);
        });
        const all = await new Promise<{ id: string; clips: unknown[]; media: { screenBlobId: string } }[]>((resolve) => {
          const req = db.transaction('projects', 'readonly').objectStore('projects').getAll();
          req.onsuccess = () => resolve(req.result);
        });
        const proj = all[0] as Record<string, unknown> & {
          media: { screenBlobId: string; webcamBlobId?: string };
          clips: { id: string; sourceStartMs: number; sourceEndMs: number; speed: number; isFreeze?: boolean; freezeDurationMs?: number; freezeSourceTimeMs?: number }[];
        };
        const voBlobId = 'vo_parity_blob';
        const musicBlobId = 'music_parity_blob';
        const voBlob = new Blob([new Uint8Array(voBytes)], { type: 'audio/wav' });
        const musicBlob = new Blob([new Uint8Array(musicBytes)], { type: 'audio/wav' });

        // Trim main clip to 1500ms + 500ms freeze frame = ~2.0s crisp fast export across MP4 & WebM
        proj.clips = [
          { id: 'clip_main', sourceStartMs: 0, sourceEndMs: 1500, speed: 1, volume: 0.9, fadeInMs: 150, fadeOutMs: 150 },
          { id: 'clip_frz', sourceStartMs: 1500, sourceEndMs: 1500, speed: 1, isFreeze: true, freezeSourceTimeMs: 1200, freezeDurationMs: 500 },
        ];
        proj.media.webcamBlobId = proj.media.screenBlobId;
        proj.webcamConfig = {
          enabled: true,
          corner: 'bottom-right',
          shape: 'circle',
          sizePercent: 20,
          borderRadius: 16,
          borderColor: '#FFFFFF',
          borderWidth: 2,
          mirror: false,
          bgMode: 'original',
          bgBlurStrength: 10,
          bgBackdropColor: '#09090b',
          composition: 'floating',
        };
        proj.captionConfig = {
          enabled: true,
          preset: 'editorial-clean',
          fontSize: 32,
          verticalPosition: 84,
          accentColor: '#596FC9',
          fontFamily: 'sans',
        };
        proj.transcript = [
          { id: 'w1', word: 'Parity', startTimeMs: 100, endTimeMs: 800 },
          { id: 'w2', word: 'Check', startTimeMs: 800, endTimeMs: 1800 },
        ];
        proj.audioConfig = {
          muted: false,
          volume: 1.0,
          voiceEnhance: true,
          noiseReduction: true,
          autoLevel: true,
        };
        proj.voiceoverClips = [
          { id: 'vo1', blobId: voBlobId, startTimeMs: 200, durationMs: 1200, mimeType: 'audio/wav', volume: 1.0 },
        ];
        proj.musicTrack = {
          enabled: true,
          sourceType: 'upload',
          synthPreset: 'none',
          blobId: musicBlobId,
          title: 'Ambient Bed',
          volume: 0.35,
          autoDuck: true,
        };
        proj.zoomSegments = [{ id: 'z1', startTimeMs: 200, endTimeMs: 1200, scale: 1.35, targetX: 0.5, targetY: 0.5, preset: 'snappy' }];
        proj.annotations = [
          { id: 'm1', type: 'privacy-solid', startTimeMs: 0, endTimeMs: 2000, x: 0.1, y: 0.1, width: 0.15, height: 0.12, color: '#09090b' },
        ];
        proj.updatedAt = Date.now() + 100;

        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(['mediaBlobs', 'projects'], 'readwrite');
          tx.objectStore('mediaBlobs').put({ id: voBlobId, blob: voBlob, mimeType: 'audio/wav', createdAt: Date.now() });
          tx.objectStore('mediaBlobs').put({ id: musicBlobId, blob: musicBlob, mimeType: 'audio/wav', createdAt: Date.now() });
          tx.objectStore('projects').put(proj);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
        db.close();
      },
      { voBytes: voWav, musicBytes: musicWav }
    );

    await page.reload();
    await page.getByRole('button', { name: 'Resume latest' }).click();
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });

    const inspectMediaFile = async (filePath: string, mime: string) => {
      const b64 = (await fs.readFile(filePath)).toString('base64');
      return page.evaluate(
        async ({ b64Str, mimeType }) => {
          const bin = Uint8Array.from(atob(b64Str), (c) => c.charCodeAt(0));
          const url = URL.createObjectURL(new Blob([bin], { type: mimeType }));
          try {
            const v = document.createElement('video');
            v.muted = true;
            v.src = url;
            await new Promise<void>((res, rej) => {
              v.onloadeddata = () => res();
              v.onerror = () => rej(new Error(`Cannot decode ${mimeType}`));
            });
            v.currentTime = 0.5;
            await new Promise<void>((r) => {
              const to = setTimeout(r, 400);
              v.onseeked = () => { clearTimeout(to); r(); };
            });
            const c = document.createElement('canvas');
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext('2d')!;
            ctx.drawImage(v, 0, 0);
            const px = ctx.getImageData(0, 0, c.width, c.height).data;
            let nonBlack = 0;
            for (let i = 0; i < px.length; i += 64) {
              if (px[i] > 15 || px[i + 1] > 15 || px[i + 2] > 15) nonBlack++;
            }

            const ac = new AudioContext();
            const audioBuf = await ac.decodeAudioData(bin.buffer.slice(0));
            const ch = audioBuf.getChannelData(0);
            let sumSq = 0;
            for (let i = 0; i < ch.length; i++) sumSq += ch[i] * ch[i];
            const rms = Math.sqrt(sumSq / Math.max(1, ch.length));
            await ac.close().catch(() => {});

            return {
              width: v.videoWidth,
              height: v.videoHeight,
              duration: Number.isFinite(v.duration) ? v.duration : audioBuf.duration,
              audioDuration: audioBuf.duration,
              rms,
              nonBlack,
            };
          } finally {
            URL.revokeObjectURL(url);
          }
        },
        { b64Str: b64, mimeType: mime }
      );
    };

    // Export MP4 (720p 30fps)
    await page.getByRole('button', { name: 'Export Video' }).click();
    await page.getByRole('button', { name: '720p', exact: true }).click();
    await page.getByRole('button', { name: '30 fps', exact: true }).click();
    const [mp4Dl] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }),
      page.getByRole('button', { name: 'Export MP4 Video' }).click(),
    ]);
    await expect(page.getByText('Export Complete')).toBeVisible({ timeout: 30_000 });
    const mp4Path = path.join(testInfo.outputDir, 'complex-parity.mp4');
    await mp4Dl.saveAs(mp4Path);
    const mp4Stats = await inspectMediaFile(mp4Path, 'video/mp4');

    // Export WebM (720p 30fps) from exact same project
    await page.getByRole('button', { name: 'New Export' }).click();
    await page.getByRole('group', { name: 'Export format' }).getByRole('button', { name: 'WebM' }).click();
    const [webmDl] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }),
      page.getByRole('button', { name: 'Export WebM Video' }).click(),
    ]);
    await expect(page.getByText('Export Complete')).toBeVisible({ timeout: 30_000 });
    const webmPath = path.join(testInfo.outputDir, 'complex-parity.webm');
    await webmDl.saveAs(webmPath);
    const webmStats = await inspectMediaFile(webmPath, 'video/webm');

    expect(mp4Stats.width).toBe(1280);
    expect(mp4Stats.height).toBe(720);
    expect(webmStats.width).toBe(1280);
    expect(webmStats.height).toBe(720);
    expect(mp4Stats.nonBlack).toBeGreaterThan(20);
    expect(webmStats.nonBlack).toBeGreaterThan(20);
    expect(mp4Stats.rms).toBeGreaterThan(0.002);
    expect(webmStats.rms).toBeGreaterThan(0.002);
    // Duration parity between deterministic MP4 and realtime WebM fallback (~2.0s edited)
    expect(Math.abs(mp4Stats.audioDuration - webmStats.audioDuration)).toBeLessThan(0.5);
    expect(pageErrors).toEqual([]);
  });

  test('2. Automated WCAG 2.2 AA contrast & structural accessibility audit across Landing, Studio, and Export Modal', async ({
    page,
  }) => {
    const runAccessibilityScan = async (surface: string) => {
      return page.evaluate((name) => {
        const parseColor = (str: string): [number, number, number, number] | null => {
          const m = str.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i);
          if (!m) return null;
          return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
        };
        const composite = (fg: [number, number, number, number], bg: [number, number, number, number]): [number, number, number] => {
          const a = fg[3];
          return [
            fg[0] * a + bg[0] * (1 - a),
            fg[1] * a + bg[1] * (1 - a),
            fg[2] * a + bg[2] * (1 - a),
          ];
        };
        const luminance = ([r, g, b]: [number, number, number]) => {
          const ch = [r, g, b].map((c) => {
            const s = c / 255;
            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
          });
          return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
        };
        const contrastRatio = (c1: [number, number, number], c2: [number, number, number]) => {
          const l1 = luminance(c1);
          const l2 = luminance(c2);
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        };
        const getEffectiveBg = (el: Element): [number, number, number] => {
          const layers: [number, number, number, number][] = [];
          let cur: Element | null = el;
          while (cur) {
            const bg = parseColor(getComputedStyle(cur).backgroundColor);
            if (bg && bg[3] > 0) {
              layers.unshift(bg);
              if (bg[3] >= 0.999) break;
            }
            cur = cur.parentElement;
          }
          let base: [number, number, number] = [12, 12, 14];
          for (const l of layers) {
            base = composite(l, [base[0], base[1], base[2], 1]);
          }
          return base;
        };

        const issues: string[] = [];
        for (const el of Array.from(document.querySelectorAll('h1, h2, h3, button, a, label'))) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.8) continue;
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          const directText = Array.from(el.childNodes)
            .filter((n) => n.nodeType === Node.TEXT_NODE)
            .map((n) => n.textContent?.trim() || '')
            .join('');
          if (!directText) continue;
          const fgRaw = parseColor(cs.color);
          if (!fgRaw || fgRaw[3] < 0.5) continue;
          const bg = getEffectiveBg(el);
          const fg = composite(fgRaw, [bg[0], bg[1], bg[2], 1]);
          const ratio = contrastRatio(fg, bg);
          const fontSize = parseFloat(cs.fontSize);
          const bold = parseInt(cs.fontWeight, 10) >= 700;
          const isLarge = fontSize >= 24 || (bold && fontSize >= 18.66);
          const minRequired = isLarge ? 3.0 : 4.5;
          if (ratio < minRequired) {
            issues.push(`${name} <${el.tagName.toLowerCase()}> "${directText.slice(0, 28)}" contrast ${ratio.toFixed(2)} < ${minRequired}`);
          }
        }

        const slidersMissingValue = Array.from(document.querySelectorAll('input[type="range"]')).filter((r) => {
          const cs = getComputedStyle(r);
          if (cs.display === 'none' || cs.visibility === 'hidden') return false;
          return !r.getAttribute('aria-label') && !r.getAttribute('aria-labelledby');
        }).length;

        return { surface: name, contrastIssues: issues, slidersMissingValue };
      }, surface);
    };

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    const landingAudit = await runAccessibilityScan('Landing');
    expect(landingAudit.slidersMissingValue).toBe(0);
    // Keep strictly high-bar check allowing zero primary contrast failures
    expect(landingAudit.contrastIssues).toEqual([]);

    const fixture = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });

    const studioAudit = await runAccessibilityScan('Studio-1280');
    expect(studioAudit.slidersMissingValue).toBe(0);
    expect(studioAudit.contrastIssues).toEqual([]);

    await page.getByRole('button', { name: 'Export Video' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    const exportAudit = await runAccessibilityScan('ExportModal');
    expect(exportAudit.contrastIssues).toEqual([]);
  });
});
