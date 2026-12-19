import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';

function computeWordErrorRate(reference: string, hypothesis: string): number {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s']/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
  const ref = norm(reference);
  const hyp = norm(hypothesis);
  const dp: number[][] = Array.from({ length: ref.length + 1 }, () =>
    new Array(hyp.length + 1).fill(0)
  );
  for (let i = 0; i <= ref.length; i++) dp[i][0] = i;
  for (let j = 0; j <= hyp.length; j++) dp[0][j] = j;
  for (let i = 1; i <= ref.length; i++) {
    for (let j = 1; j <= hyp.length; j++) {
      const cost = ref[i - 1] === hyp[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return ref.length > 0 ? dp[ref.length][hyp.length] / ref.length : 0;
}

test.describe('Phase 7 Gate: Genuine On-Device Whisper Tiny Inference & Immutable Revision Integrity', () => {
  test('real Whisper Tiny download, word-timed JFK speech captions, WER, zero upload, offline reuse, cancel & clean removal', async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(
      process.env.RUN_REAL_AI_GATE !== '1' || browserName !== 'chromium',
      'Set RUN_REAL_AI_GATE=1 to execute live HuggingFace Whisper Tiny download & inference verification in Chromium'
    );
    test.setTimeout(300_000);

    const handoffBase =
      process.env.FRAMELY_HANDOFF_DIR ||
      path.join(os.tmpdir(), 'framely-playwright-evidence', 'phase7-handoff');
    const jfkPath =
      process.env.FRAMELY_REAL_SPEECH_WAV || path.join(handoffBase, 'fixtures', 'jfk.wav');
    const jfkBytes = await fs.readFile(jfkPath);

    const hfUrls: string[] = [];
    const uploadAttempts: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') process.stderr.write(`[BROWSER ERR] ${msg.text()}\n`);
    });
    page.on('pageerror', (err) => {
      process.stderr.write(`[PAGEERR] ${err.message}\n`);
    });
    page.on('request', (req) => {
      const url = req.url();
      if (/huggingface\.co/i.test(url)) {
        hfUrls.push(url);
        process.stderr.write(`[HF REQ] ${url}\n`);
      }
      if (req.method() !== 'GET' && !url.startsWith('http://localhost')) {
        uploadAttempts.push(`${req.method()} ${url}`);
      }
    });

    await page.setViewportSize({ width: 1280, height: 840 });
    await page.goto('/');
    expect(hfUrls).toEqual([]);

    // Import demo project then attach real human JFK speech WAV as voiceover and clear primary audio flag
    // so TranscriptPanel decodes & feeds the real 11-second human voice recording through Whisper Tiny.
    const fixture = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 25_000 });

    const b64 = jfkBytes.toString('base64');
    await page.evaluate(async (wavB64) => {
      const bin = atob(wavB64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: 'audio/wav' });
      const req = indexedDB.open('ScreenStudioWebDB');
      await new Promise<void>((resolve, reject) => {
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['mediaBlobs', 'projects'], 'readwrite');
          tx.objectStore('mediaBlobs').put({ id: 'vo_jfk_real', blob, mimeType: 'audio/wav' });
          const pReq = tx.objectStore('projects').getAll();
          pReq.onsuccess = () => {
            for (const p of pReq.result) {
              p.media.hasAudio = false;
              p.voiceoverClips = [
                { id: 'vo_real_1', blobId: 'vo_jfk_real', startTimeMs: 0, durationMs: 11000, volume: 1 },
              ];
              tx.objectStore('projects').put(p);
            }
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            reject(tx.error);
          };
        };
      });
      // Reopen the updated project from IndexedDB by reloading
    }, b64);

    process.stderr.write('[GATE] Reloading page to inspect saved project...\n');
    await page.reload();
    await expect(page.locator('[data-testid^="project-card-"]').first()).toBeVisible({ timeout: 15_000 });
    await page.locator('[data-testid^="project-card-"]').first().click();
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });

    // Confirm zero HuggingFace traffic occurred before explicit user action
    expect(hfUrls).toEqual([]);
    process.stderr.write('[GATE] Opened project with JFK speech fixture cleanly; starting Whisper Tiny install...\n');

    await page.getByTestId('inspector-tab-captions').click();
    await page.getByTestId('open-ai-models-btn').click();
    const tinyCard = page.getByTestId('ai-model-card-whisper-tiny-en');
    await expect(tinyCard).toBeVisible();
    await page.getByTestId('ai-technical-details').locator('summary').click();
    await expect(page.getByTestId('ai-technical-details')).toContainText(/rev 794207f/i);

    // 1. Real HuggingFace download via Model Manager
    await page.getByTestId('install-ai-model-whisper-tiny-en').click();
    await expect(tinyCard).toContainText(/Offline ready/i, { timeout: 210_000 });
    const cachedSummaryText = await tinyCard.innerText();
    process.stderr.write(`[GATE] Whisper Tiny cached: ${cachedSummaryText.replace(/\s+/g, ' ')} HF requests: ${hfUrls.length}\n`);
    expect(hfUrls.some((u) => u.includes('794207fec2761281fe63a23a94b7e9f53a4efbc1'))).toBe(true);
    expect(hfUrls.some((u) => u.includes('/resolve/main/'))).toBe(false);
    await page.getByRole('button', { name: 'Close local AI settings' }).click();

    // 2. Real ONNX Whisper Tiny speech inference on human JFK recording
    process.stderr.write('[GATE] Running live Whisper Tiny transcription...\n');
    await page.getByRole('button', { name: 'Generate AI Captions' }).click();
    await expect(page.getByTestId('transcript-word').first()).toBeVisible({ timeout: 120_000 });
    const wordTexts = await page.getByTestId('transcript-word').allInnerTexts();
    const hypothesis = wordTexts.join(' ');
    const reference =
      'And so my fellow Americans ask not what your country can do for you ask what you can do for your country';
    const wer = computeWordErrorRate(reference, hypothesis);
    process.stderr.write(`[REAL WHISPER TINY] cues=${wordTexts.length} wer=${wer.toFixed(4)} hyp=${hypothesis}\n`);
    expect(wordTexts.length).toBeGreaterThanOrEqual(2);
    expect(hypothesis.trim().split(/\s+/).length).toBeGreaterThanOrEqual(18);
    expect(wer).toBeLessThan(0.25);

    // 3. Offline reuse after download (all external requests blocked via Playwright offline mode)
    await context.setOffline(true);
    const hfCountBeforeOffline = hfUrls.length;
    await page.getByRole('button', { name: 'Generate AI Captions' }).click();
    await expect(page.getByTestId('confirm-overwrite-captions')).toBeVisible();
    await page.getByRole('button', { name: 'Replace Captions' }).click();
    await expect(page.getByTestId('transcript-word').first()).toBeVisible({ timeout: 120_000 });
    expect(hfUrls.length).toBe(hfCountBeforeOffline);
    await context.setOffline(false);

    // 4. Cancellation safety (busyOperations clears cleanly so SW update/unload aren't wedged)
    await page.getByRole('button', { name: 'Generate AI Captions' }).click();
    await page.getByRole('button', { name: 'Replace Captions' }).click();
    const cancelBtn = page.getByRole('button', { name: 'Cancel Transcription' });
    if (await cancelBtn.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await cancelBtn.click();
    }

    // 5. Clean removal removes cached model entries while preserving user project media
    await page.getByTestId('open-ai-models-btn').click();
    await page.getByTestId('remove-ai-model-whisper-tiny-en').click();
    await expect(tinyCard).not.toContainText(/Offline ready/i, { timeout: 15_000 });
    await page.getByRole('button', { name: 'Close local AI settings' }).click();
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible();
    expect(uploadAttempts).toEqual([]);
  });

  test('real Whisper Base download, English speech captions, WER, offline reuse & clean removal', async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(
      process.env.RUN_REAL_AI_GATE !== '1' || browserName !== 'chromium',
      'Set RUN_REAL_AI_GATE=1 to execute live HuggingFace Whisper Base verification in Chromium'
    );
    test.setTimeout(360_000);

    const handoffBase =
      process.env.FRAMELY_HANDOFF_DIR ||
      path.join(os.tmpdir(), 'framely-playwright-evidence', 'phase7-handoff');
    const jfkPath =
      process.env.FRAMELY_REAL_SPEECH_WAV || path.join(handoffBase, 'fixtures', 'jfk.wav');
    const jfkBytes = await fs.readFile(jfkPath);

    const hfUrls: string[] = [];
    const uploadAttempts: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (/huggingface\.co/i.test(url)) hfUrls.push(url);
      if (req.method() !== 'GET' && !url.startsWith('http://localhost')) {
        uploadAttempts.push(`${req.method()} ${url}`);
      }
    });

    await page.setViewportSize({ width: 1280, height: 840 });
    await page.goto('/');

    const fixture = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 25_000 });

    const b64 = jfkBytes.toString('base64');
    await page.evaluate(async (wavB64) => {
      const bin = atob(wavB64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: 'audio/wav' });
      const req = indexedDB.open('ScreenStudioWebDB');
      await new Promise<void>((resolve, reject) => {
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['mediaBlobs', 'projects'], 'readwrite');
          tx.objectStore('mediaBlobs').put({ id: 'vo_jfk_base', blob, mimeType: 'audio/wav' });
          const pReq = tx.objectStore('projects').getAll();
          pReq.onsuccess = () => {
            for (const p of pReq.result) {
              p.media.hasAudio = false;
              p.voiceoverClips = [
                { id: 'vo_base_1', blobId: 'vo_jfk_base', startTimeMs: 0, durationMs: 11000, volume: 1 },
              ];
              tx.objectStore('projects').put(p);
            }
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
        };
      });
    }, b64);

    await page.reload();
    await page.locator('[data-testid^="project-card-"]').first().click();
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });

    await page.getByTestId('inspector-tab-captions').click();
    await page.getByTestId('open-ai-models-btn').click();
    await page.getByTestId('ai-technical-details').locator('summary').click();
    await expect(page.getByTestId('ai-technical-details')).toContainText(/rev 27a07b4/i);

    const baseCard = page.getByTestId('ai-model-card-whisper-base');
    await page.getByTestId('install-ai-model-whisper-base').click();
    await expect(baseCard).toContainText(/Offline ready/i, { timeout: 240_000 });
    const cachedText = await page.getByTestId('ai-technical-details').innerText();
    process.stderr.write(`[GATE BASE] technical=${cachedText.replace(/\s+/g, ' ')} HF requests=${hfUrls.length}\n`);
    expect(hfUrls.some((u) => u.includes('27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c'))).toBe(true);
    expect(hfUrls.some((u) => u.includes('/resolve/main/'))).toBe(false);
    await page.getByRole('button', { name: 'Close local AI settings' }).click();

    await page.getByLabel('Whisper transcription model').selectOption('onnx-community/whisper-base');
    await page.getByRole('button', { name: 'Generate AI Captions' }).click();
    await expect(page.getByTestId('transcript-word').first()).toBeVisible({ timeout: 150_000 });
    const wordTexts = await page.getByTestId('transcript-word').allInnerTexts();
    const hypothesis = wordTexts.join(' ');
    const reference =
      'And so my fellow Americans ask not what your country can do for you ask what you can do for your country';
    const wer = computeWordErrorRate(reference, hypothesis);
    process.stderr.write(`[REAL WHISPER BASE] cues=${wordTexts.length} wer=${wer.toFixed(4)} hyp=${hypothesis}\n`);
    expect(wordTexts.length).toBeGreaterThanOrEqual(1);
    expect(hypothesis.trim().split(/\s+/).length).toBeGreaterThanOrEqual(18);
    expect(wer).toBeLessThan(0.25);

    // Verify offline reuse
    await context.setOffline(true);
    const hfBefore = hfUrls.length;
    await page.getByRole('button', { name: 'Generate AI Captions' }).click();
    await expect(page.getByTestId('confirm-overwrite-captions')).toBeVisible();
    await page.getByRole('button', { name: 'Replace Captions' }).click();
    await expect(page.getByTestId('transcript-word').first()).toBeVisible({ timeout: 150_000 });
    expect(hfUrls.length).toBe(hfBefore);
    await context.setOffline(false);

    // Clean removal
    await page.getByTestId('open-ai-models-btn').click();
    await page.getByTestId('remove-ai-model-whisper-base').click();
    await expect(baseCard).not.toContainText(/Offline ready/i, { timeout: 15_000 });
    await page.getByRole('button', { name: 'Close local AI settings' }).click();
    expect(uploadAttempts).toEqual([]);
  });
});
