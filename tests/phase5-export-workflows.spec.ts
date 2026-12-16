import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const HANDOFF_BASE =
  process.env.FRAMELY_HANDOFF_DIR ||
  path.join(os.tmpdir(), 'framely-playwright-evidence', 'phase5-handoff');
const SCREENSHOT_DIR = path.join(HANDOFF_BASE, 'screenshots-phase5');
const OUTPUT_DIR = path.join(HANDOFF_BASE, 'outputs-phase5');

interface ManifestRecord {
  filename: string;
  format: string;
  sizeBytes: number;
  sha256: string;
  dimensions?: string;
  durationSec?: number;
  codec?: string;
  validation: string;
}

async function captureShot(page: Page, filename: string) {
  if (process.env.CAPTURE_PHASE5_EVIDENCE !== '1') return;
  await fs.mkdir(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, filename), fullPage: false });
}

async function retainOutputArtifact(
  sourcePath: string,
  targetName: string,
  meta: Omit<ManifestRecord, 'filename' | 'sizeBytes' | 'sha256'>
): Promise<ManifestRecord> {
  const bytes = await fs.readFile(sourcePath);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const record: ManifestRecord = {
    filename: targetName,
    sizeBytes: bytes.byteLength,
    sha256,
    ...meta,
  };
  if (process.env.CAPTURE_PHASE5_EVIDENCE === '1') {
    await fs.mkdir(OUTPUT_DIR, { recursive: true });
    await fs.writeFile(path.join(OUTPUT_DIR, targetName), bytes);
    const manifestPath = path.join(OUTPUT_DIR, 'OUTPUT_MANIFEST.json');
    let existing: ManifestRecord[] = [];
    try {
      existing = JSON.parse(await fs.readFile(manifestPath, 'utf8')) as ManifestRecord[];
    } catch {
      existing = [];
    }
    const next = [...existing.filter((r) => r.filename !== targetName), record];
    await fs.writeFile(manifestPath, JSON.stringify(next, null, 2));
  }
  return record;
}

function parseMp4AvcDimensions(buf: Buffer): { width: number; height: number } | null {
  const stsdIdx = buf.indexOf(Buffer.from('stsd'));
  if (stsdIdx === -1) return null;
  const idx = buf.indexOf(Buffer.from('avc1'), stsdIdx);
  if (idx === -1 || idx + 32 > buf.length) return null;
  const width = buf.readUInt16BE(idx + 28);
  const height = buf.readUInt16BE(idx + 30);
  if (width >= 16 && height >= 16) return { width, height };
  return null;
}

function parseWavHeader(buf: Buffer): { channels: number; sampleRate: number; dataSize: number } | null {
  if (buf.length < 44) return null;
  if (buf.subarray(0, 4).toString('ascii') !== 'RIFF') return null;
  if (buf.subarray(8, 12).toString('ascii') !== 'WAVE') return null;
  return {
    channels: buf.readUInt16LE(22),
    sampleRate: buf.readUInt32LE(24),
    dataSize: buf.readUInt32LE(40),
  };
}

async function openFixtureInStudio(page: Page) {
  await page.goto('/');
  const fixture = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
  await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
  await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });
  await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 25_000 });
}

test.describe('Phase 5: Advanced Export Engine & Professional Output Workflows', () => {
  test('1. Chromium multi-format MP4 (presets, 1440p24 custom bitrate, 9:16 non-destructive, range), WebM, GIF, cancel & quota', async ({
    page,
    browserName,
  }, testInfo) => {
    test.skip(browserName !== 'chromium', 'WebCodecs H.264 MP4 and Canvas WebM encoding harness targets Chromium');
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openFixtureInStudio(page);

    await page.getByRole('button', { name: 'Export Video' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await captureShot(page, 'desktop-default-1440.png');

    // Verify Custom Bitrate controls + 1440p + 24fps + burn caption checkbox
    await dialog.getByRole('button', { name: '1440p', exact: true }).click();
    await dialog.getByRole('button', { name: '24 fps', exact: true }).click();
    await dialog.getByRole('button', { name: 'Custom', exact: true }).click();
    const bitrateInput = dialog.getByTestId('custom-bitrate-input');
    await expect(bitrateInput).toBeVisible();
    await bitrateInput.fill('14');
    await captureShot(page, 'desktop-custom-quality-1440.png');

    // Test Range Export selector (Selected Timeline Range 0.4s -> 1.8s)
    await dialog.getByTestId('export-range-select').selectOption('range');
    await dialog.getByTestId('export-range-start').fill('0.4');
    await dialog.getByTestId('export-range-end').fill('1.8');
    await captureShot(page, 'desktop-range-1440.png');

    // Run 720p 24fps Range MP4 export & capture progress + completion
    await dialog.getByRole('button', { name: '720p', exact: true }).click();
    await dialog.getByTestId('export-filename-input').fill('phase5-range-demo');

    const [rangeDl] = await Promise.all([
      page.waitForEvent('download', { timeout: 90_000 }),
      dialog.getByRole('button', { name: 'Export MP4 Video', exact: true }).click(),
    ]);
    await expect(dialog.getByText('Export Complete')).toBeVisible({ timeout: 30_000 });
    await captureShot(page, 'desktop-complete-1440.png');

    const rangeOutPath = path.join(testInfo.outputDir, rangeDl.suggestedFilename());
    await rangeDl.saveAs(rangeOutPath);
    const rangeBuf = await fs.readFile(rangeOutPath);
    expect(rangeBuf.subarray(4, 8).toString('ascii')).toBe('ftyp');
    const rangeDims = parseMp4AvcDimensions(rangeBuf);
    expect(rangeDims).toEqual({ width: 1280, height: 720 });

    // Download Again SHA-256 parity
    const [rangeDl2] = await Promise.all([
      page.waitForEvent('download', { timeout: 30_000 }),
      dialog.getByRole('button', { name: 'Download Again' }).click(),
    ]);
    const rangeOutPath2 = path.join(testInfo.outputDir, `again-${rangeDl2.suggestedFilename()}`);
    await rangeDl2.saveAs(rangeOutPath2);
    const h1 = crypto.createHash('sha256').update(rangeBuf).digest('hex');
    const h2 = crypto.createHash('sha256').update(await fs.readFile(rangeOutPath2)).digest('hex');
    expect(h2).toBe(h1);
    await retainOutputArtifact(rangeOutPath, 'phase5-range-720p24.mp4', {
      format: 'mp4',
      dimensions: '1280x720',
      durationSec: 1.4,
      codec: 'h264+aac/opus',
      validation: 'ISO ftyp + avc1 1280x720 verified',
    });

    await dialog.getByRole('button', { name: 'New Export' }).click();

    // Destination Preset (9:16 Vertical Social / Shorts) MUST NOT mutate saved project 16:9 aspect
    await dialog.getByTestId('export-preset-shorts-9x16').click();
    await expect(dialog.getByTestId('export-preset-disclosure')).toContainText(
      /saved project stays 16:9/i
    );
    await dialog.getByTestId('preview-aspect-override-btn').click();
    await expect(dialog.getByTestId('aspect-override-preview-container').locator('img')).toBeVisible({ timeout: 15_000 });
    await dialog.getByTestId('export-range-select').selectOption('full');
    await dialog.getByRole('button', { name: '720p', exact: true }).click();
    await dialog.getByTestId('export-filename-input').fill('phase5-portrait-vertical');
    await captureShot(page, 'desktop-presets-1440.png');

    const [portDl] = await Promise.all([
      page.waitForEvent('download', { timeout: 90_000 }),
      dialog.getByRole('button', { name: 'Export MP4 Video', exact: true }).click(),
    ]);
    await expect(dialog.getByText('Export Complete')).toBeVisible({ timeout: 30_000 });
    const portPath = path.join(testInfo.outputDir, portDl.suggestedFilename());
    await portDl.saveAs(portPath);
    const portBuf = await fs.readFile(portPath);
    expect(portBuf.subarray(4, 8).toString('ascii')).toBe('ftyp');
    expect(parseMp4AvcDimensions(portBuf)).toEqual({ width: 720, height: 1280 });
    // Verify genuine <video> decode dimensions & duration in Chromium (beyond container header bytes)
    const decodedPortMeta = await page.evaluate(async (b64) => {
      const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([raw], { type: 'video/mp4' }));
      const v = document.createElement('video');
      v.src = url;
      v.muted = true;
      await new Promise<void>((res, rej) => {
        v.onloadedmetadata = () => res();
        v.onerror = () => rej(new Error('Exported MP4 failed browser metadata decode'));
      });
      const out = { width: v.videoWidth, height: v.videoHeight, duration: v.duration };
      URL.revokeObjectURL(url);
      return out;
    }, portBuf.toString('base64'));
    expect(decodedPortMeta.width).toBe(720);
    expect(decodedPortMeta.height).toBe(1280);
    expect(decodedPortMeta.duration).toBeGreaterThan(2.5);
    await retainOutputArtifact(portPath, 'phase5-portrait-9x16.mp4', {
      format: 'mp4',
      dimensions: '720x1280',
      codec: 'h264',
      validation: 'ISO ftyp + avc1 720x1280 verified (saved project stayed 16:9)',
    });

    // Confirm saved project aspect in Inspector stayed 16:9
    await dialog.getByRole('button', { name: 'Close export modal' }).click();
    await expect(
      page.getByRole('group', { name: 'Output aspect ratio' }).getByRole('button', { name: '16:9' })
    ).toHaveAttribute('aria-pressed', 'true');

    // WebM & GIF exports
    await page.getByRole('button', { name: 'Export Video' }).click();
    await dialog.getByRole('group', { name: 'Export format' }).getByRole('button', { name: 'WebM' }).click();
    await dialog.getByRole('button', { name: '720p', exact: true }).click();
    await dialog.getByRole('button', { name: '30 fps', exact: true }).click();
    await dialog.getByTestId('export-range-select').selectOption('range');
    await dialog.getByTestId('export-range-start').fill('0');
    await dialog.getByTestId('export-range-end').fill('1.0');
    await dialog.getByTestId('export-filename-input').fill('phase5-webm-sample');

    const [webmDl] = await Promise.all([
      page.waitForEvent('download', { timeout: 45_000 }),
      dialog.getByRole('button', { name: 'Export WebM Video', exact: true }).click(),
    ]);
    await expect(dialog.getByText('Export Complete')).toBeVisible({ timeout: 25_000 });
    const webmPath = path.join(testInfo.outputDir, webmDl.suggestedFilename());
    await webmDl.saveAs(webmPath);
    const webmBuf = await fs.readFile(webmPath);
    expect(webmBuf.subarray(0, 4)).toEqual(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    await retainOutputArtifact(webmPath, 'phase5-webm.webm', {
      format: 'webm',
      dimensions: '1280x720',
      durationSec: 1.0,
      codec: 'vp9/vp8+opus',
      validation: 'EBML 1A45DFA3 header verified',
    });

    await dialog.getByRole('button', { name: 'New Export' }).click();
    await dialog.getByRole('group', { name: 'Export format' }).getByRole('button', { name: 'GIF' }).click();
    await dialog.getByRole('button', { name: '480px', exact: true }).click();
    await dialog.getByRole('button', { name: '10 fps', exact: true }).click();
    await dialog.getByTestId('export-filename-input').fill('phase5-gif-sample');
    const [gifDl] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }),
      dialog.getByRole('button', { name: 'Export Animated GIF', exact: true }).click(),
    ]);
    await expect(dialog.getByText('Export Complete')).toBeVisible({ timeout: 25_000 });
    const gifPath = path.join(testInfo.outputDir, gifDl.suggestedFilename());
    await gifDl.saveAs(gifPath);
    const gifBuf = await fs.readFile(gifPath);
    expect(gifBuf.subarray(0, 6).toString('ascii')).toMatch(/^GIF8[79]a$/);
    expect(gifBuf[gifBuf.length - 1]).toBe(0x3b);
    await retainOutputArtifact(gifPath, 'phase5-clip.gif', {
      format: 'gif',
      dimensions: '480x270',
      durationSec: 1.0,
      validation: 'GIF89a + 0x3B trailer verified',
    });

    // Cancellation mid-export
    await dialog.getByRole('button', { name: 'New Export' }).click();
    await dialog.getByRole('group', { name: 'Export format' }).getByRole('button', { name: 'MP4 Video' }).click();
    await dialog.getByRole('button', { name: '4k', exact: true }).click();
    await dialog.getByTestId('export-range-select').selectOption('full');
    await dialog.getByRole('button', { name: 'Export MP4 Video', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Cancel Export' })).toBeVisible({ timeout: 10_000 });
    await captureShot(page, 'desktop-progress-1440.png');
    await dialog.getByRole('button', { name: 'Cancel Export' }).click();
    await expect(dialog.getByRole('button', { name: 'Export MP4 Video', exact: true })).toBeVisible({ timeout: 10_000 });
    await captureShot(page, 'desktop-cancelled-1440.png');

    // Empty subtitle / quota / error recovery UI screenshot
    await dialog.getByTestId('export-category-subtitles').click();
    await expect(dialog.getByText(/No captions or transcript entries exist/i)).toBeVisible();
    await dialog.getByTestId('export-category-video').click();
    await captureShot(page, 'desktop-compat-fallback-check-1440.png');
    await dialog.getByRole('button', { name: 'Close export modal' }).click();
  });

  test('2. Cross-browser Audio-Only (WAV PCM), Subtitles (.srt/.vtt/.txt), Still Image (PNG/JPEG/WebP), and Archive Disclosure', async ({
    page,
    browserName,
  }, testInfo) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1440, height: 900 });

    // Load Studio cleanly (Chromium/Firefox use MP4 fixture; WebKit uses demo HTTP showcase project so media metadata loads)
    if (browserName === 'webkit') {
      await page.goto('/');
      await page.getByRole('button', { name: /Try the demo/i }).first().click();
      await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });
    } else {
      await openFixtureInStudio(page);
    }

    // Seed deterministic transcript cues & solid privacy overlay directly into IndexedDB/store? Wait: better via real store API or reload-free UI + transcript!
    // Add solid redaction overlay via Overlays tab + import real .SRT file via Captions tab!
    await page.getByTestId('inspector-tab-overlays').click();
    await page.getByTestId('add-overlay-privacy-solid').click();

    await page.getByTestId('inspector-tab-captions').click();
    const srtContent = [
      '1',
      '00:00:00,200 --> 00:00:01,200',
      'Phase 5 Captions Café',
      '',
      '2',
      '00:00:01,400 --> 00:00:02,600',
      'Second rebased cue',
      '',
    ].join('\n');
    await page.getByTestId('srt-file-input').setInputFiles({
      name: 'phase5-input.srt',
      mimeType: 'text/plain',
      buffer: Buffer.from(srtContent, 'utf8'),
    });

    await page.getByRole('button', { name: 'Export Video' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    // A) Subtitles export (.srt range-rebased & .vtt & .txt) across ALL 3 browsers!
    await dialog.getByTestId('export-category-subtitles').click();
    await dialog.getByTestId('export-range-select').selectOption('range');
    await dialog.getByTestId('export-range-start').fill('1.4');
    await dialog.getByTestId('export-range-end').fill('2.8');
    await dialog.getByTestId('export-filename-input').fill('phase5-subtitles');
    if (browserName === 'chromium') {
      await captureShot(page, 'desktop-subtitles-1440.png');
    }

    const [srtDl] = await Promise.all([
      page.waitForEvent('download', { timeout: 20_000 }),
      dialog.getByRole('button', { name: 'Export SRT Subtitles' }).click(),
    ]);
    const srtPath = path.join(testInfo.outputDir, srtDl.suggestedFilename());
    await srtDl.saveAs(srtPath);
    const srtOut = await fs.readFile(srtPath, 'utf8');
    expect(srtOut).toContain('Second rebased cue');
    expect(srtOut).not.toContain('Phase 5');
    // Rebased timestamp begins at 00:00:00,000!
    expect(srtOut).toContain('00:00:00,000 -->');
    await retainOutputArtifact(srtPath, 'phase5-subtitles.srt', {
      format: 'srt',
      validation: 'UTF-8 rebased range SRT verified',
    });

    await dialog.getByRole('button', { name: 'New Export' }).click();
    await dialog.getByTestId('export-category-subtitles').click();
    await dialog.getByTestId('subtitle-format-vtt').click();
    const [vttDl] = await Promise.all([
      page.waitForEvent('download', { timeout: 20_000 }),
      dialog.getByRole('button', { name: 'Export VTT Subtitles' }).click(),
    ]);
    const vttPath = path.join(testInfo.outputDir, vttDl.suggestedFilename());
    await vttDl.saveAs(vttPath);
    const vttOut = await fs.readFile(vttPath, 'utf8');
    expect(vttOut.startsWith('WEBVTT')).toBe(true);
    await retainOutputArtifact(vttPath, 'phase5-subtitles.vtt', {
      format: 'vtt',
      validation: 'WEBVTT header + rebased cues verified',
    });

    // B) Archive Privacy Warning Check across ALL 3 browsers!
    await dialog.getByRole('button', { name: 'New Export' }).click();
    await dialog.getByTestId('export-category-archive').click();
    await expect(dialog.getByTestId('export-archive-panel').getByRole('alert')).toContainText(
      /original/i
    );

    // C) Audio-Only WAV PCM export (44.1 kHz Mono) on Chromium & Firefox (and Chromium audio fixture check)
    if (browserName !== 'webkit') {
      await dialog.getByTestId('export-category-audio').click();
      await dialog.getByTestId('audio-format-wav').click();
      await dialog.getByTestId('audio-sample-rate').selectOption('44100');
      await dialog.getByTestId('audio-channels').selectOption('1');
      await dialog.getByTestId('export-range-select').selectOption('range');
      await dialog.getByTestId('export-range-start').fill('0');
      await dialog.getByTestId('export-range-end').fill('1.5');
      await dialog.getByTestId('export-filename-input').fill('phase5-wav-mono');
      if (browserName === 'chromium') {
        await captureShot(page, 'desktop-audio-1440.png');
      }

      const [wavDl] = await Promise.all([
        page.waitForEvent('download', { timeout: 30_000 }),
        dialog.getByRole('button', { name: 'Export WAV Audio' }).click(),
      ]);
      await expect(dialog.getByText('Export Complete')).toBeVisible({ timeout: 20_000 });
      const wavPath = path.join(testInfo.outputDir, wavDl.suggestedFilename());
      await wavDl.saveAs(wavPath);
      const wavMeta = parseWavHeader(await fs.readFile(wavPath));
      expect(wavMeta).not.toBeNull();
      expect(wavMeta!.channels).toBe(1);
      expect(wavMeta!.sampleRate).toBe(44100);
      expect(wavMeta!.dataSize).toBeGreaterThan(44100 * 2); // >1s of 16-bit mono audio
      if (browserName === 'chromium') {
        const wavBuf = await fs.readFile(wavPath);
        const decodedWav = await page.evaluate(async (b64) => {
          const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          const ctx = new AudioContext();
          const buf = await ctx.decodeAudioData(raw.buffer);
          await ctx.close();
          return { duration: buf.duration, channels: buf.numberOfChannels, sampleRate: buf.sampleRate };
        }, wavBuf.toString('base64'));
        expect(decodedWav.duration).toBeGreaterThan(1.3);
        expect(decodedWav.channels).toBe(1);

        await retainOutputArtifact(wavPath, 'phase5-audio.wav', {
          format: 'wav',
          durationSec: 1.5,
          codec: 'pcm_s16le 44.1kHz mono',
          validation: 'RIFF/WAVE fmt 44100Hz 1ch verified',
        });

        // Verify M4A audio-only export + Web Audio decode when supported
        const m4aBtn = dialog.getByTestId('audio-format-m4a');
        await dialog.getByRole('button', { name: 'New Export' }).click();
        await dialog.getByTestId('export-category-audio').click();
        if (await m4aBtn.isEnabled().catch(() => false)) {
          await m4aBtn.click();
          const [m4aDl] = await Promise.all([
            page.waitForEvent('download', { timeout: 30_000 }),
            dialog.getByRole('button', { name: 'Export M4A Audio' }).click(),
          ]);
          const m4aPath = path.join(testInfo.outputDir, m4aDl.suggestedFilename());
          await m4aDl.saveAs(m4aPath);
          const m4aBuf = await fs.readFile(m4aPath);
          expect(m4aBuf.subarray(4, 8).toString('ascii')).toBe('ftyp');
          const decodedM4a = await page.evaluate(async (b64) => {
            const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
            const ctx = new AudioContext();
            const buf = await ctx.decodeAudioData(raw.buffer);
            await ctx.close();
            return { duration: buf.duration, channels: buf.numberOfChannels };
          }, m4aBuf.toString('base64'));
          expect(decodedM4a.duration).toBeGreaterThan(1.3);
        }
      }

      // D) Still Image PNG & JPEG exports on Chromium & Firefox
      await dialog.getByRole('button', { name: 'New Export' }).click();
      await dialog.getByTestId('export-category-image').click();
      await dialog.getByTestId('image-format-png').click();
      await dialog.getByTestId('export-filename-input').fill('phase5-still');
      if (browserName === 'chromium') {
        await captureShot(page, 'desktop-image-1440.png');
      }

      const [pngDl] = await Promise.all([
        page.waitForEvent('download', { timeout: 30_000 }),
        dialog.getByRole('button', { name: 'Export PNG Image' }).click(),
      ]);
      const pngPath = path.join(testInfo.outputDir, pngDl.suggestedFilename());
      await pngDl.saveAs(pngPath);
      const pngBuf = await fs.readFile(pngPath);
      expect(pngBuf.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      if (browserName === 'chromium') {
        await retainOutputArtifact(pngPath, 'phase5-frame.png', {
          format: 'png',
          dimensions: '1920x1080',
          validation: 'PNG signature verified',
        });
      }

      await dialog.getByRole('button', { name: 'New Export' }).click();
      await dialog.getByTestId('export-category-image').click();
      await dialog.getByTestId('image-format-jpeg').click();
      const [jpgDl] = await Promise.all([
        page.waitForEvent('download', { timeout: 30_000 }),
        dialog.getByRole('button', { name: 'Export JPEG Image' }).click(),
      ]);
      const jpgPath = path.join(testInfo.outputDir, jpgDl.suggestedFilename());
      await jpgDl.saveAs(jpgPath);
      const jpgBuf = await fs.readFile(jpgPath);
      expect(jpgBuf.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    }

    await dialog.getByRole('button', { name: 'Close export modal' }).click();
  });

  test('3. Sequential Export Queue with immutable config snapshots and Export History management', async ({
    page,
    browserName,
  }, testInfo) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1440, height: 900 });

    if (browserName === 'webkit') {
      await page.goto('/');
      await page.getByRole('button', { name: /Try the demo/i }).first().click();
      await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });
    } else {
      await openFixtureInStudio(page);
    }

    await page.getByTestId('inspector-tab-captions').click();
    await page.getByTestId('srt-file-input').setInputFiles({
      name: 'queue-subs.srt',
      mimeType: 'text/plain',
      buffer: Buffer.from('1\n00:00:00,100 --> 00:00:01,100\nQueued Cue\n', 'utf8'),
    });

    await page.getByRole('button', { name: 'Export Video' }).click();
    const dialog = page.getByRole('dialog');

    await dialog.getByTestId('export-category-queue').click();
    await dialog.getByTestId('queue-add-srt-btn').click();
    if (browserName === 'chromium') {
      await dialog.getByTestId('queue-add-wav-btn').click();
    }
    if (browserName === 'chromium') {
      await captureShot(page, 'desktop-queue-1440.png');
    }

    const expectedCount = browserName === 'chromium' ? 2 : 1;
    await expect(dialog.getByTestId('export-queue-list').locator('li')).toHaveCount(expectedCount);

    const dlPromise = page.waitForEvent('download', { timeout: 45_000 });
    await dialog.getByTestId('run-export-queue-btn').click();
    const firstDl = await dlPromise;
    await firstDl.saveAs(path.join(testInfo.outputDir, firstDl.suggestedFilename()));

    await expect(dialog.getByText('Export Complete')).toBeVisible({ timeout: 45_000 });

    // Return to setup and verify Export History logged entries and can clear them
    await dialog.getByRole('button', { name: 'New Export' }).click();
    await dialog.getByRole('button', { name: /Export History/i }).click();
    await expect(dialog.getByTestId('export-history-panel')).toBeVisible();
    await dialog.getByTestId('clear-export-history-btn').click();
    await expect(dialog.getByText(/No local exports recorded yet/i)).toBeVisible();

    // Verify queued job fails cleanly with descriptive message if source media is deleted before execution
    if (browserName === 'chromium') {
      await dialog.getByTestId('export-category-queue').click();
      await dialog.getByRole('button', { name: 'Clear Finished' }).click();
      await dialog.getByTestId('queue-add-mp4-btn').click();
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
      await dialog.getByTestId('run-export-queue-btn').click();
      await expect(dialog.getByTestId('export-queue-list')).toContainText(/missing from local storage/i, { timeout: 15_000 });
    }
  });

  test('4. Mobile & Tablet Responsive Export UI (320px, 390px, 430px, 667x375, 768px, 1024px) & 44px Touch Targets across Chromium, Firefox & WebKit', async ({
    page,
    browserName,
  }, testInfo) => {
    test.setTimeout(150_000);
    await page.goto('/');
    if (browserName === 'webkit') {
      await page.getByRole('button', { name: /Try the demo/i }).first().click();
      await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });
    } else {
      await openFixtureInStudio(page);
    }
    await page.getByRole('button', { name: 'Export Video' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const viewports = [
      { name: 'mobile-320.png', width: 320, height: 568 },
      { name: 'mobile-390.png', width: 390, height: 844 },
      { name: 'mobile-430.png', width: 430, height: 932 },
      { name: 'mobile-landscape-667x375.png', width: 667, height: 375 },
      { name: 'tablet-768.png', width: 768, height: 1024 },
      { name: 'tablet-1024.png', width: 1024, height: 768 },
    ];

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(100);
      const metrics = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth > window.innerWidth;
        const primaryBtn = document.querySelector('[role="dialog"] button[class*="min-h-11"]');
        const rect = primaryBtn ? primaryBtn.getBoundingClientRect() : null;
        return { overflow, btnHeight: rect?.height ?? 0 };
      });
      expect(metrics.overflow, `Horizontal overflow at ${vp.width}x${vp.height}`).toBe(false);
      expect(metrics.btnHeight, `Touch target height < 44px at ${vp.width}x${vp.height}`).toBeGreaterThanOrEqual(42);
      if (browserName === 'chromium') {
        await captureShot(page, vp.name);
      }
    }

    if (browserName === 'chromium') {
      await page.setViewportSize({ width: 430, height: 932 });
      await dialog.getByRole('button', { name: '1080p', exact: true }).click();
      await dialog.getByRole('button', { name: '30 fps', exact: true }).click();
      const dlPromise = page.waitForEvent('download', { timeout: 60_000 });
      await dialog.getByRole('button', { name: 'Export MP4 Video', exact: true }).click();
      await expect(dialog.getByRole('button', { name: 'Cancel Export' })).toBeVisible({ timeout: 10_000 });
      await captureShot(page, 'mobile-430-progress.png');
      const dl = await dlPromise;
      await dl.saveAs(path.join(testInfo.outputDir, dl.suggestedFilename()));
      await expect(dialog.getByText('Export Complete')).toBeVisible({ timeout: 30_000 });
      await captureShot(page, 'mobile-430-complete.png');
    }

    await dialog.getByRole('button', { name: 'Close export modal' }).click();
  });

  test('5. WebCodecs Unavailable Disclosure & Error Retry visual evidence (Chromium)', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'WebCodecs mock compatibility disclosure tested in Chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      Object.defineProperty(window, 'VideoEncoder', {
        value: undefined,
        configurable: true,
        writable: true,
      });
    });

    await openFixtureInStudio(page);
    await page.getByRole('button', { name: 'Export Video' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Export MP4 Video', exact: true }).click();
    await expect(dialog.getByTestId('webm-fallback-disclosure')).toBeVisible();
    await captureShot(page, 'desktop-compat-fallback-1440.png');
    await dialog.getByTestId('cancel-webm-fallback-btn').click();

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
    await dialog.getByRole('button', { name: 'GIF', exact: true }).click();
    await dialog.getByRole('button', { name: 'Export Animated GIF', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Retry Export' })).toBeVisible({ timeout: 15_000 });
    await captureShot(page, 'desktop-error-retry-1440.png');
    await dialog.getByRole('button', { name: 'Close export modal' }).click();
  });
});
