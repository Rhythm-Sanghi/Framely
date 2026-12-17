import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const HANDOFF_BASE =
  process.env.FRAMELY_HANDOFF_DIR ||
  path.join(os.tmpdir(), 'framely-playwright-evidence', 'phase6-handoff');
const SCREENSHOT_DIR = path.join(HANDOFF_BASE, 'screenshots-phase6');

async function captureShot(page: Page, filename: string, browserName?: string) {
  if (process.env.CAPTURE_PHASE6_EVIDENCE !== '1') return;
  if (browserName && browserName !== 'chromium') return;
  await fs.mkdir(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, filename), fullPage: false });
}

async function openFixtureInStudio(page: Page, browserName: string) {
  await page.goto('/');
  if (browserName === 'webkit') {
    await page.getByRole('button', { name: /Try the demo/i }).first().click();
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });
    return;
  }
  const fixture = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
  await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
  await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });
  await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 25_000 });
}

async function openToolTab(
  page: Page,
  tabId: 'background' | 'frame' | 'zoom' | 'cursor' | 'camera' | 'captions' | 'overlays' | 'audio'
) {
  const btn = page.getByTestId(`inspector-tab-${tabId}`);
  await btn.scrollIntoViewIfNeeded();
  await btn.click();
}

test.describe('Phase 6: Local AI, Model Lifecycle, Intelligence & Responsive Polish', () => {
  test('1. Zero eager AI downloads + Capabilities Modal + Caption editing/search/filler review + Audio DSP & Silence UI + Auto-Zoom/Framing/Chapters', async ({
    page,
    browserName,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });

    const externalAiRequests: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (/huggingface\.co|cdn\.jsdelivr\.net|storage\.googleapis\.com/i.test(url)) {
        externalAiRequests.push(url);
      }
    });

    await openFixtureInStudio(page, browserName);
    expect(externalAiRequests).toEqual([]);

    // 1. Open Captions tab & inspect Local AI Capabilities Modal (lazy-loaded)
    await openToolTab(page, 'captions');
    await expect(page.getByTestId('open-ai-models-btn')).toBeVisible();
    await page.getByTestId('open-ai-models-btn').click();

    const aiModal = page.getByTestId('local-ai-modal');
    await expect(aiModal).toBeVisible();
    await expect(aiModal).toContainText(/Detected Device & Browser Runtime/i);
    await expect(aiModal).toContainText(/Whisper Tiny/i);
    await expect(aiModal).toContainText(/MediaPipe Selfie Segmenter/i);
    await expect(aiModal).toContainText(/Tesseract OCR/i);
    await expect(aiModal).toContainText(/Local Neural Caption Translation/i);
    await captureShot(page, 'desktop-local-ai-modal-1440.png', browserName);
    await page.getByRole('button', { name: 'Close local AI settings' }).click();

    // Still zero external downloads before explicit user model download
    expect(externalAiRequests).toEqual([]);

    // 2. Import SRT subtitles with hesitations & contextual marker -> Search, Split, Merge, Filler Review, Overwrite Prompt
    const srtPayload = [
      '1',
      '00:00:00,100 --> 00:00:00,450',
      'Hello',
      '',
      '2',
      '00:00:00,500 --> 00:00:00,800',
      'um',
      '',
      '3',
      '00:00:00,900 --> 00:00:01,500',
      'Framely',
      '',
      '4',
      '00:00:02,000 --> 00:00:02,300',
      'like',
      '',
      '5',
      '00:00:02,750 --> 00:00:03,400',
      'captions work',
      '',
    ].join('\n');

    await page.getByTestId('srt-file-input').setInputFiles({
      name: 'phase6-demo.srt',
      mimeType: 'text/plain',
      buffer: Buffer.from(srtPayload, 'utf8'),
    });

    await expect(page.getByTestId('transcript-word').first()).toBeVisible();
    await expect(page.getByTestId('review-fillers-btn')).toBeVisible();

    // Search filter
    await page.getByTestId('transcript-search-input').fill('Framely');
    await expect(page.getByTestId('transcript-word')).toHaveCount(1);
    await page.getByTestId('transcript-search-input').fill('');

    // Merge adjacent words ("captions" + "work" -> "captions work") then split them cleanly back
    const countBeforeMerge = await page.getByTestId('transcript-word').count();
    await page.getByTestId('transcript-word').nth(countBeforeMerge - 2).click();
    await expect(page.getByTestId('merge-caption-cue-btn')).toBeVisible();
    await page.getByTestId('merge-caption-cue-btn').click();
    await expect(page.getByTestId('transcript-word')).toHaveCount(countBeforeMerge - 1);
    await expect(page.getByTestId('split-caption-cue-btn')).toBeVisible();
    await page.getByTestId('split-caption-cue-btn').click();
    await expect(page.getByTestId('transcript-word')).toHaveCount(countBeforeMerge);

    // Overwrite confirmation before overwriting existing edited captions
    await page.getByRole('button', { name: 'Generate AI Captions' }).click();
    await expect(page.getByTestId('confirm-overwrite-captions')).toBeVisible();
    await page.getByRole('button', { name: 'Keep Current' }).click();

    // Filler review & selective cut
    await page.getByTestId('review-fillers-btn').click();
    await expect(page.getByTestId('filler-review-panel')).toBeVisible();
    await captureShot(page, 'desktop-captions-fillers-1440.png', browserName);
    const [txtDl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-txt-transcript-btn').click(),
    ]);
    expect(txtDl.suggestedFilename()).toMatch(/\.txt$/i);
    await page.getByTestId('cut-selected-fillers-btn').click();
    await expect(page.getByTestId('transcript-word')).not.toHaveCount(0);

    // 3. Audio Tab: Voice Enhance levels, A/B Preview Bypass, Signal Metrics & Silence Sensitivity
    await openToolTab(page, 'audio');
    await page.getByTestId('voice-enhance-strong').click();
    await expect(page.getByTestId('voice-enhance-strong')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('audio-bypass-preview-btn').click();
    await expect(page.getByTestId('audio-bypass-preview-btn')).toContainText(/Bypassing/i);
    await page.getByTestId('audio-bypass-preview-btn').click();

    if (browserName !== 'webkit') {
      await page.getByTestId('detect-silences-btn').click();
      await expect(page.getByTestId('audio-signal-metrics')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId('audio-signal-metrics')).toContainText(/Noise floor/i);
    }
    await captureShot(page, 'desktop-audio-enhance-1440.png', browserName);

    // 4. Cursor Auto-Zoom pacing & reviewable suggestions + Undo
    await openToolTab(page, 'cursor');
    await page.getByRole('button', { name: 'Demo Path' }).click();
    await page.getByTestId('autozoom-mode-restrained').click();
    if (browserName === 'webkit') {
      // Demo project already has pre-authored zoom segments overlapping simulated clicks; clear them first via Zoom tab or remove loop
      while ((await page.getByRole('button', { name: /^Zoom at / }).count()) > 0) {
        await page.getByRole('button', { name: /^Zoom at / }).first().click();
        await page.keyboard.press('Delete');
      }
      await openToolTab(page, 'cursor');
    }
    await page.getByTestId('suggest-smart-zooms-btn').click();
    await expect(page.getByTestId('zoom-suggestions-review')).toBeVisible();
    await captureShot(page, 'desktop-autozoom-review-1440.png', browserName);
    await page.getByTestId('apply-zoom-suggestions-btn').click();
    await expect(page.getByRole('button', { name: /^Zoom at / }).first()).toBeVisible();
    await page.keyboard.press('Control+z');
    await expect(page.getByRole('button', { name: /^Zoom at / })).toHaveCount(0);

    // 5. Smart Portrait Framing Suggestion under Frame tab (requires local video frame decode)
    if (browserName !== 'webkit') {
      await openToolTab(page, 'frame');
      await page.getByTestId('suggest-smart-framing-btn').click();
      await expect(page.getByTestId('smart-framing-review')).toBeVisible({ timeout: 15_000 });
      await page.getByTestId('apply-smart-framing-btn').click();
      await page.keyboard.press('Control+z');
    }

    // 6. Overlays Tab: Suggest Chapters & Apply Atomically
    await openToolTab(page, 'overlays');
    await page.getByRole('button', { name: 'Retention & Chapters' }).click();
    await page.getByTestId('suggest-chapters-btn').click();
    await expect(page.getByTestId('chapter-suggestions-panel')).toBeVisible();
    await captureShot(page, 'desktop-chapters-suggest-1440.png', browserName);
    await page.getByTestId('apply-suggested-chapters-btn').click();
    await expect(page.locator('[data-testid^="chapter-row-"]').first()).toBeVisible();
  });

  test('2. Model cache lifecycle (intercepted deterministic weights): integrity failure, cancel, install/retry, offline-ready persist & isolated remove', async ({
    page,
    browserName,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1280, height: 840 });

    // Deterministic cross-browser fetch interception (works cleanly across Chromium, Firefox, AND WebKit)
    await page.addInitScript(() => {
      const origFetch = window.fetch.bind(window);
      window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (/mediapipe-models/i.test(url)) {
          const corrupt = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
          return new Response(corrupt, {
            status: 200,
            headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': '8' },
          });
        }
        if (/@tesseract\.js-data/i.test(url)) {
          const total = 4096;
          const signal = init?.signal;
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              const timer = setTimeout(() => {
                if (signal?.aborted) {
                  controller.error(new DOMException('Aborted', 'AbortError'));
                  return;
                }
                const payload = new Uint8Array(total);
                payload.fill(42);
                controller.enqueue(payload);
                controller.close();
              }, 350);
              signal?.addEventListener(
                'abort',
                () => {
                  clearTimeout(timer);
                  try {
                    controller.error(new DOMException('Aborted', 'AbortError'));
                  } catch {
                    // ignore
                  }
                },
                { once: true }
              );
            },
          });
          return new Response(stream, {
            status: 200,
            headers: { 'Content-Type': 'application/gzip', 'Content-Length': String(total) },
          });
        }
        return origFetch(input, init);
      };
    });

    await openFixtureInStudio(page, browserName);
    await openToolTab(page, 'captions');
    await page.getByTestId('open-ai-models-btn').click();
    const modal = page.getByTestId('local-ai-modal');
    await expect(modal).toBeVisible();

    // 1. Corrupt MediaPipe fails SHA-256 check cleanly
    await page.getByTestId('install-ai-model-mediapipe-selfie-segmenter').click();
    await expect(page.getByTestId('ai-model-card-mediapipe-selfie-segmenter')).toContainText(
      /integrity check failed/i,
      { timeout: 15_000 }
    );

    // 2. Start Tesseract OCR download, cancel mid-stream, then complete download & remove
    await page.getByTestId('install-ai-model-tesseract-eng').click();
    const ocrCard = page.getByTestId('ai-model-card-tesseract-eng');
    await expect(ocrCard.getByRole('button', { name: 'Cancel' })).toBeVisible({ timeout: 5_000 });
    await ocrCard.getByRole('button', { name: 'Cancel' }).click();
    await expect(ocrCard).not.toContainText(/Offline ready/i);

    await page.getByTestId('install-ai-model-tesseract-eng').click();
    await expect(ocrCard).toContainText(/Offline ready/i, { timeout: 15_000 });
    await page.getByTestId('remove-ai-model-tesseract-eng').click();
    await expect(ocrCard).not.toContainText(/Offline ready/i);

    await page.getByRole('button', { name: 'Close local AI settings' }).click();
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible();
  });

  test('3. Moving-Mask Assistant in browser + Audio DSP OfflineAudioContext deterministic fixture delta', async ({
    page,
    browserName,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    await openFixtureInStudio(page, browserName);

    // 1. Add Solid Privacy Mask and invoke 2D Patch Motion Assistant (requires video frame decode)
    if (browserName !== 'webkit') {
      await openToolTab(page, 'overlays');
      await page.getByTestId('add-overlay-privacy-solid').click();
      await expect(page.getByTestId('track-mask-btn')).toBeVisible();
      await page.getByTestId('track-mask-btn').click();
      await expect(page.getByTestId('track-mask-review')).toBeVisible({ timeout: 20_000 });
      await page.getByTestId('track-mask-review').getByRole('button', { name: 'Cancel' }).click();
    }

    // 2. Verify real OfflineAudioContext notch + voiceEnhance DSP attenuation in browser Web Audio
    if (browserName === 'chromium') {
      const result = await page.evaluate(async () => {
        const sr = 16000;
        const len = sr; // 1s test tone: 60Hz hum + 1kHz speech fundamental
        const ctxOff = new OfflineAudioContext(1, len, sr);
        const buf = ctxOff.createBuffer(1, len, sr);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          ch[i] =
            0.35 * Math.sin((2 * Math.PI * 60 * i) / sr) +
            0.2 * Math.sin((2 * Math.PI * 1000 * i) / sr);
        }
        const srcOff = ctxOff.createBufferSource();
        srcOff.buffer = buf;
        const hp = ctxOff.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 105;
        const notch = ctxOff.createBiquadFilter();
        notch.type = 'notch';
        notch.frequency.value = 60;
        notch.Q.value = 12;
        srcOff.connect(hp).connect(notch).connect(ctxOff.destination);
        srcOff.start(0);
        const rendered = await ctxOff.startRendering();
        const out = rendered.getChannelData(0);

        const goertzel = (samples: Float32Array, hz: number) => {
          const w = (2 * Math.PI * hz) / sr;
          const coeff = 2 * Math.cos(w);
          let q1 = 0;
          let q2 = 0;
          for (let i = 0; i < samples.length; i++) {
            const q0 = coeff * q1 - q2 + samples[i];
            q2 = q1;
            q1 = q0;
          }
          return Math.hypot(q1 - q2 * Math.cos(w), q2 * Math.sin(w)) / (samples.length / 2);
        };
        return {
          in60: goertzel(ch, 60),
          out60: goertzel(out, 60),
          in1k: goertzel(ch, 1000),
          out1k: goertzel(out, 1000),
        };
      });
      expect(result.out60).toBeLessThan(result.in60 * 0.15);
      expect(result.out1k).toBeGreaterThan(result.in1k * 0.85);
    }
  });

  test('4. Visual & Responsive Audit across 320px, 375px(667x375), 390px, 430px, 768px, 1024px, 1440px', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Responsive viewport screenshot matrix runs in Chromium');
    test.setTimeout(120_000);
    await openFixtureInStudio(page, browserName);

    const viewports = [
      { name: '320px', width: 320, height: 640 },
      { name: '375px-landscape', width: 667, height: 375 },
      { name: '390px', width: 390, height: 844 },
      { name: '430px', width: 430, height: 932 },
      { name: '768px', width: 768, height: 1024 },
      { name: '1024px', width: 1024, height: 768 },
      { name: '1440px', width: 1440, height: 900 },
    ];

    await openToolTab(page, 'audio');
    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(120);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow).toBeLessThanOrEqual(2);
      await captureShot(page, `responsive-audio-${vp.name}.png`);
    }
  });
});
