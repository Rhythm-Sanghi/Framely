import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve(process.env.FRAMELY_HANDOFF_DIR || '../handoff-v2.2.0', 'screenshots-phase3');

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
    assertClean: (options?: { allowMediaConsoleError?: boolean }) => {
      expect(pageErrors, `Page errors: ${pageErrors.join(' | ')}`).toEqual([]);
      const filteredConsole = options?.allowMediaConsoleError
        ? consoleErrors.filter((m) => !/Failed to load resource|MEDIA_ERR|decode/i.test(m))
        : consoleErrors;
      expect(filteredConsole, `Console errors: ${filteredConsole.join(' | ')}`).toEqual([]);
    },
  };
}

async function waitForStudioPreviewSettled(page: Page, browserName: string) {
  const ready = page.locator('canvas[data-media-ready="true"]').first();
  if (browserName === 'webkit') {
    await expect(ready.or(page.getByTestId('preview-error-overlay'))).toBeVisible({ timeout: 25_000 });
  } else {
    await expect(ready).toBeVisible({ timeout: 25_000 });
  }
}

async function openStudioWithFixture(page: Page, browserName: string) {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the demo/i }).first().click();
  await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 30_000 });
  await waitForStudioPreviewSettled(page, browserName);
}

async function getTotalTimelineMs(page: Page): Promise<number> {
  const totalText = (await page.getByTestId('transport-total-time').innerText()).trim();
  const [mm, ss] = totalText.split(':');
  return Math.round(parseFloat(ss) * 1000 + parseInt(mm, 10) * 60_000);
}

async function capturePngDimensions(page: Page): Promise<{ width: number; height: number; bytes: Buffer }> {
  const dlPromise = page.waitForEvent('download', { timeout: 20_000 });
  await page.getByTestId('export-png-frame-btn').click();
  const dl = await dlPromise;
  const p = await dl.path();
  expect(p).toBeTruthy();
  const bytes = await fs.readFile(p!);
  expect(bytes.length).toBeGreaterThan(2000);
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    bytes,
  };
}

function parseMp4Avc1Dimensions(bytes: Buffer): { width: number; height: number } | null {
  const stsdIdx = bytes.indexOf(Buffer.from('stsd'));
  if (stsdIdx < 0) return null;
  const idx = bytes.indexOf(Buffer.from('avc1'), stsdIdx);
  if (idx < 0 || idx + 32 > bytes.length) return null;
  // ISO-14496-12 VisualSampleEntry inside stsd: 'avc1'(4) + SampleEntry(8) + preDefined/reserved(16) = +28 width, +30 height
  return {
    width: bytes.readUInt16BE(idx + 28),
    height: bytes.readUInt16BE(idx + 30),
  };
}

test.describe('Framely Phase 3: Professional Studio & Parity Suite', () => {
  test('timeline text stays separated and matches the accessible name while loading and after a speed change', async ({
    page, browserName,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      const labels = new Set<string>();
      const observer = new MutationObserver(() => {
        const clip = document.querySelector('[data-testid="timeline-clip-0"]');
        if (clip) labels.add(JSON.stringify([clip.textContent, clip.getAttribute('aria-label')]));
      });
      observer.observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-label'] });
      Object.assign(window, { timelineLabels: labels });
    });
    await openStudioWithFixture(page, browserName);
    const clip = page.getByTestId('timeline-clip-0');
    await clip.click();
    await page.getByLabel('Clip playback speed').selectOption('2');
    await expect(clip).toHaveAccessibleName(/^Clip 1 2×/);
    const labels = await page.evaluate(() =>
      Array.from((window as Window & { timelineLabels: Set<string> }).timelineLabels)
    );
    expect(labels.length).toBeGreaterThan(1);
    for (const label of labels) {
      const [text, name] = JSON.parse(label);
      expect(text).toBe(name);
    }
  });

  test('1. Multi-selection, Duplicate, Ripple vs non-Ripple Delete, Track Locks & Undo', async ({
    page,
    browserName,
  }) => {
    const guards = attachRuntimeGuards(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openStudioWithFixture(page, browserName);

    const totalMs = await getTotalTimelineMs(page);
    expect(totalMs).toBeGreaterThan(1200);

    // Split into 3 clips dynamically across fixture duration (30 fps / 60 fps output step agnostic)
    const stepMs = 1000 / 30;
    const stepsPerThird = Math.max(10, Math.min(45, Math.floor((totalMs * 0.28) / stepMs)));
    await page.keyboard.press('Home');
    for (let i = 0; i < stepsPerThird; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('s');
    await expect(page.getByTestId('timeline-clip-1')).toBeVisible();

    for (let i = 0; i < stepsPerThird; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('s');
    await expect(page.getByTestId('timeline-clip-2')).toBeVisible();

    // Shift+Click range selection across Clip 1 -> Clip 2 selects 2 clips
    await page.getByTestId('timeline-clip-0').click();
    await page.getByTestId('timeline-clip-1').click({ modifiers: ['Shift'] });
    await expect(page.getByTestId('multi-clip-badge')).toHaveText('2 clips');

    // Duplicate via toolbar button (platform/browser shortcut safe across Chromium, Firefox, WebKit)
    await page.getByTestId('duplicate-clip-btn').click();
    await expect(page.getByTestId('timeline-clip-4')).toBeVisible();

    // Undo via Ctrl/Meta+Z back to 3 clips
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    await expect(page.getByTestId('timeline-clip-4')).toHaveCount(0);
    await expect(page.getByTestId('timeline-clip-2')).toBeVisible();

    // Locking Video track prevents Delete
    await page.getByTestId('track-lock-video').click();
    await page.getByTestId('timeline-clip-0').click();
    await page.keyboard.press('Delete');
    await expect(page.getByTestId('timeline-clip-2')).toBeVisible();
    await expect(page.getByText(/Video track is locked/i).first()).toBeVisible();

    // Unlock and verify Shift+Delete ripple removes selected clip
    await page.getByTestId('track-lock-video').click();
    await page.getByTestId('timeline-clip-1').click();
    await page.keyboard.press('Shift+Delete');
    await expect(page.getByTestId('timeline-clip-2')).toHaveCount(0);

    guards.assertClean({ allowMediaConsoleError: browserName === 'webkit' });
  });

  test('2. Keyboard shortcuts (J/K/L shuttle, [/], Home/End, Shift+E) & IME/input safety', async ({
    page,
    browserName,
  }) => {
    const guards = attachRuntimeGuards(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openStudioWithFixture(page, browserName);

    const totalMs = await getTotalTimelineMs(page);
    const stepMs = 1000 / 30;
    const stepsToSplit = Math.max(12, Math.min(35, Math.floor((totalMs * 0.35) / stepMs)));
    await page.keyboard.press('Home');
    for (let i = 0; i < stepsToSplit; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('s');
    await expect(page.getByTestId('timeline-clip-1')).toBeVisible();

    // J / L shuttle changes badge; K pauses cleanly
    await page.keyboard.press('l');
    await page.keyboard.press('l');
    await expect(page.getByTestId('shuttle-rate-badge')).toContainText('2×');
    await page.keyboard.press('j');
    await expect(page.getByTestId('shuttle-rate-badge')).toContainText('-1× Rev');
    await page.keyboard.press('k');
    await expect(page.getByTestId('shuttle-rate-badge')).toHaveCount(0);

    // [/] edit boundary navigation
    await page.keyboard.press('Home');
    await page.keyboard.press(']');
    const boundaryTime = await page.getByTestId('transport-current-time').innerText();
    expect(boundaryTime).not.toBe('00:00.0');
    await page.keyboard.press('[');
    await expect(page.getByTestId('transport-current-time')).toHaveText('00:00.0');

    // Input typing safety: editing title must NOT trigger shortcuts s, f, z, k, Shift+E
    await page.getByTestId('editor-project-title').click();
    const titleInput = page.getByRole('textbox', { name: 'Project title' });
    await titleInput.fill('sfzklE check');
    await titleInput.press('Shift+E');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await titleInput.press('Enter');

    // Outside inputs, Shift+E opens Export modal cleanly; Escape closes
    await page.keyboard.press('Shift+E');
    await expect(page.getByRole('dialog', { name: /Export/i })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Grouped shortcuts modal displays logical categories
    await page.keyboard.press('Shift+?');
    const shortcutsDialog = page.getByRole('dialog', { name: /Keyboard Shortcuts/i });
    await expect(shortcutsDialog).toBeVisible();
    await expect(shortcutsDialog.getByRole('heading', { name: 'Playback' })).toBeVisible();
    await expect(shortcutsDialog.getByRole('heading', { name: 'Timeline Editing' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(shortcutsDialog).toHaveCount(0);

    guards.assertClean({ allowMediaConsoleError: browserName === 'webkit' });
  });

  test('3. Custom aspect dimensions, 4:5 portrait, Stage Transform, Guides, Copy/Paste & Reload persistence', async ({
    page,
    browserName,
  }) => {
    const guards = attachRuntimeGuards(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openStudioWithFixture(page, browserName);

    await page.getByRole('button', { name: '4:5', exact: true }).click();
    await page.waitForTimeout(150);

    await page.getByTestId('safe-area-guides-toggle').click();
    await expect(page.getByTestId('safe-area-guides-toggle')).toHaveAttribute('aria-pressed', 'true');

    // Switch to Custom aspect dimensions in Frame tab
    await page.getByRole('button', { name: 'Custom', exact: true }).click();
    await page.getByTestId('inspector-tab-frame').click();
    await expect(page.getByTestId('stage-transform-box')).toBeVisible();

    await page.getByLabel('Custom aspect width').click();
    const cwInput = page.locator('input[aria-label="Custom aspect width"]');
    await cwInput.fill('960');
    await cwInput.press('Enter');
    await page.getByLabel('Custom aspect height').click();
    const chInput = page.locator('input[aria-label="Custom aspect height"]');
    await chInput.fill('720');
    await chInput.press('Enter');

    await page.getByRole('button', { name: /Fine Transform & Opacity/i }).click();
    await page.getByLabel('Stage scale percent').click();
    const scaleInput = page.locator('input[aria-label="Stage scale percent"]');
    await scaleInput.fill('80');
    await scaleInput.press('Enter');
    await page.getByTestId('copy-transform-btn').click();
    await page.getByTestId('reset-transform-btn').click();
    await expect(page.getByLabel('Stage scale percent')).toContainText('100%');
    await page.getByTestId('paste-transform-btn').click();
    await expect(page.getByLabel('Stage scale percent')).toContainText('80%');

    // Check Zoom Easing curve controls
    await page.keyboard.press('z');
    await page.getByRole('button', { name: 'In-Out', exact: true }).click();
    await expect(page.getByRole('button', { name: 'In-Out', exact: true })).toHaveAttribute('aria-pressed', 'true');

    // Check Audio track Mute toggle & Mute button semantics
    await page.getByTestId('track-mute-audio').click();
    await expect(page.getByTestId('track-mute-audio')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('track-mute-audio').click();

    // Open Export Modal & verify Custom 960 x 720 dimensions
    await page.getByRole('button', { name: /Export Video/i }).click();
    const exportDialog = page.getByRole('dialog');
    await expect(exportDialog).toBeVisible();
    await expect(exportDialog.getByText(/960 × 720/)).toBeVisible();
    await page.keyboard.press('Escape');

    // Persist to IndexedDB (Keep copy on Demo, or wait for debounce on MP4 fixture), reload & verify
    const keepBtn = page.getByRole('button', { name: /Keep a copy/i });
    if (await keepBtn.isVisible()) {
      await keepBtn.click();
    }
    await expect(page.getByTestId('save-status-indicator')).toContainText(/Saved locally/i, { timeout: 15_000 });
    await page.getByLabel('Back to Projects').click();
    const firstCard = page.locator('[data-testid^="project-card-"]').first();
    await expect(firstCard).toBeVisible({ timeout: 15_000 });
    await page.reload();
    await expect(firstCard).toBeVisible({ timeout: 15_000 });
    await firstCard.click();
    await waitForStudioPreviewSettled(page, browserName);
    await page.getByTestId('inspector-tab-frame').click();
    await expect(page.getByLabel('Custom aspect width')).toContainText('960px');
    await page.getByRole('button', { name: /Fine Transform & Opacity/i }).click();
    await expect(page.getByLabel('Stage scale percent')).toContainText('80%');

    guards.assertClean({ allowMediaConsoleError: browserName === 'webkit' });
  });

  test('4. Responsive visual evidence & updated Audio Peak / Portrait Safe / Inspector / Shortcuts captures', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Primary screenshot verification runs on Chromium');
    const guards = attachRuntimeGuards(page);
    await fs.mkdir(SCREENSHOT_DIR, { recursive: true });

    await page.setViewportSize({ width: 1440, height: 900 });
    await openStudioWithFixture(page, browserName);

    // 1) Desktop Inspector hierarchy (Stage Geometry + Canvas Transform + collapsible Fine Transform)
    await page.getByTestId('inspector-tab-frame').click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'phase3-desktop-inspector-1440.png') });

    // 2) Portrait 4:5 & 9:16 Safe Caption placement with advisory Safe-Zone Guides
    await page.getByRole('button', { name: '4:5', exact: true }).click();
    await page.getByTestId('safe-area-guides-toggle').click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'phase3-4x5-safe-caption-1440.png') });

    await page.getByRole('button', { name: '9:16', exact: true }).click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'phase3-9x16-safe-caption-1440.png') });
    await page.getByTestId('safe-area-guides-toggle').click();

    // 3) Grouped Shortcuts Modal
    await page.getByRole('button', { name: '16:9', exact: true }).click();
    await page.keyboard.press('Shift+?');
    const shortcutsDlg = page.getByRole('dialog', { name: /Keyboard Shortcuts/i });
    await expect(shortcutsDlg).toBeVisible();
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'phase3-shortcuts-modal-1440.png') });
    await shortcutsDlg.getByRole('button', { name: /Close/i }).click();

    // 4) Updated Responsive widths (including Demo banner & Timeline labels at 320..1920)
    await page.getByTestId('inspector-tab-background').click();
    await page.getByTestId('timeline-fit-btn').click();
    const widths = [320, 375, 390, 768, 1024, 1440, 1920];
    for (const width of widths) {
      const height = width < 768 ? 780 : 900;
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(220);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflow, `Horizontal overflow detected at width ${width}px`).toBe(false);

      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `studio-${width}px.png`) });
    }

    // 5) Audio Peak Estimation & Clipping Risk visible evidence on real high-amplitude recorded WebM
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByLabel('Back to Projects').click();
    await page.goto('/');
    const loudWebmB64 = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#18181B';
      ctx.fillRect(0, 0, 640, 360);
      ctx.fillStyle = '#596FC9';
      ctx.fillRect(60, 60, 520, 240);
      const vStream = canvas.captureStream(15);
      const actx = new AudioContext();
      const osc = actx.createOscillator();
      osc.frequency.value = 330;
      const gain = actx.createGain();
      gain.gain.value = 0.85;
      const dest = actx.createMediaStreamDestination();
      osc.connect(gain);
      gain.connect(dest);
      osc.start();
      const combined = new MediaStream([...vStream.getVideoTracks(), ...dest.stream.getAudioTracks()]);
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(combined, { mimeType: 'video/webm' });
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      const stopped = new Promise<void>((r) => {
        rec.onstop = () => r();
      });
      rec.start(100);
      await new Promise((r) => setTimeout(r, 1200));
      rec.stop();
      await stopped;
      osc.stop();
      await actx.close();
      const bytes = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer());
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin);
    });
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles({
      name: 'loud-audio-clip.webm',
      mimeType: 'video/webm',
      buffer: Buffer.from(loudWebmB64, 'base64'),
    });
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 25_000 });
    await page.getByTestId('inspector-tab-audio').click();
    await expect(page.getByText(/Speech & Mix Controls/i)).toBeVisible({ timeout: 10_000 });
    const peakReadout = page.getByTestId('audio-peak-readout');
    await expect(peakReadout).toBeVisible();
    await expect(peakReadout).toContainText('dBFS', { timeout: 15_000 });
    await page.getByLabel('Master Volume numeric value').click();
    const volInput = page.locator('input[aria-label="Master Volume numeric value"]');
    await volInput.fill('148');
    await volInput.press('Enter');
    await expect(peakReadout).toContainText('Clipping risk', { timeout: 10_000 });
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'phase3-audio-peak-1440.png') });

    guards.assertClean();
  });

  test('5. Exact export dimensions (16:9, 9:16, 4:5, 960x720, 720x720), transition progression & .framely round-trip', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'WebCodecs MP4 metadata & full transition export test runs on Chromium');
    test.setTimeout(180_000);
    const guards = attachRuntimeGuards(page);
    await fs.mkdir(SCREENSHOT_DIR, { recursive: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await openStudioWithFixture(page, browserName);

    // Test Fade to Black + Frame Dissolve visual progression on canvas around split
    await page.keyboard.press('Home');
    for (let i = 0; i < 65; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('s');
    await page.getByTestId('timeline-clip-1').click();
    await page.getByLabel('Clip transition').selectOption('fade-black');

    const sampleScreenRegionMaxRgb = () =>
      page.evaluate(() => {
        const cvs = document.querySelector('canvas[data-media-ready="true"]') as HTMLCanvasElement | null;
        if (!cvs) return -1;
        const ctx = cvs.getContext('2d');
        if (!ctx) return -1;
        const x0 = Math.floor(cvs.width * 0.28);
        const y0 = Math.floor(cvs.height * 0.25);
        const w = Math.max(10, Math.floor(cvs.width * 0.44));
        const h = Math.max(10, Math.floor(cvs.height * 0.35));
        const data = ctx.getImageData(x0, y0, w, h).data;
        let maxV = 0;
        for (let i = 0; i < data.length; i += 4) {
          const m = Math.max(data[i], data[i + 1], data[i + 2]);
          if (m > maxV) maxV = m;
        }
        return maxV;
      });

    const canvas = page.locator('canvas[data-media-ready="true"]').first();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Home');
    await page.keyboard.press(']');
    // Playhead is snapped to exact Clip 2 boundary -> Fade to Black fills screen box with #09090B (max RGB <= 24)
    await expect
      .poll(sampleScreenRegionMaxRgb, { timeout: 6000 })
      .toBeLessThanOrEqual(24);
    expect(await sampleScreenRegionMaxRgb()).toBeGreaterThanOrEqual(0);
    const fadeCutShot = await canvas.screenshot({
      path: path.join(SCREENSHOT_DIR, 'phase3-transition-fadeblack-cut.png'),
    });
    // Jump well past transition duration (+45 frames) -> full un-faded footage returns
    for (let i = 0; i < 45; i++) await page.keyboard.press('ArrowRight');
    await expect
      .poll(sampleScreenRegionMaxRgb, { timeout: 6000 })
      .toBeGreaterThanOrEqual(120);
    const postTransShot = await canvas.screenshot({
      path: path.join(SCREENSHOT_DIR, 'phase3-transition-post.png'),
    });
    expect(Buffer.compare(fadeCutShot, postTransShot)).not.toBe(0);

    // Switch Clip 2 transition to Frame Dissolve (crossfade) for real video export
    await page.getByTestId('timeline-clip-1').click();
    await page.getByLabel('Clip transition').selectOption('crossfade');

    // Verify exact PNG export dimensions at 1080p across 16:9, 9:16, 4:5, Custom 960x720, Custom 720x720
    const checks: { aspectBtn: string; custom?: [string, string]; expectedW: number; expectedH: number }[] = [
      { aspectBtn: '16:9', expectedW: 1920, expectedH: 1080 },
      { aspectBtn: '9:16', expectedW: 1080, expectedH: 1920 },
      { aspectBtn: '4:5', expectedW: 1080, expectedH: 1350 },
      { aspectBtn: 'Custom', custom: ['960', '720'], expectedW: 960, expectedH: 720 },
      { aspectBtn: 'Custom', custom: ['720', '720'], expectedW: 720, expectedH: 720 },
    ];

    for (const c of checks) {
      await page.getByRole('button', { name: c.aspectBtn, exact: true }).click();
      if (c.custom) {
        await page.getByTestId('inspector-tab-frame').click();
        await page.getByLabel('Custom aspect width').click();
        const cw = page.locator('input[aria-label="Custom aspect width"]');
        await cw.fill(c.custom[0]);
        await cw.press('Enter');
        await page.getByLabel('Custom aspect height').click();
        const ch = page.locator('input[aria-label="Custom aspect height"]');
        await ch.fill(c.custom[1]);
        await ch.press('Enter');
      }
      await page.getByRole('button', { name: /Export Video/i }).click();
      const { width, height } = await capturePngDimensions(page);
      expect(width).toBe(c.expectedW);
      expect(height).toBe(c.expectedH);
      await page.getByRole('button', { name: /Close/i }).first().click();
    }

    // Re-set Custom 960x720 and run real WebCodecs MP4 export, verifying ISO-BMFF avc1 dimensions!
    await page.getByLabel('Custom aspect width').click();
    const cw960 = page.locator('input[aria-label="Custom aspect width"]');
    await cw960.fill('960');
    await cw960.press('Enter');
    await page.getByLabel('Custom aspect height').click();
    const ch720 = page.locator('input[aria-label="Custom aspect height"]');
    await ch720.fill('720');
    await ch720.press('Enter');

    await page.getByRole('button', { name: /Export Video/i }).click();
    const videoDlPromise = page.waitForEvent('download', { timeout: 120_000 });
    await page.getByRole('button', { name: /Export (WebM|MP4) Video/i }).click();
    const videoDl = await videoDlPromise;
    const videoPath = await videoDl.path();
    expect(videoPath).toBeTruthy();
    const videoBytes = await fs.readFile(videoPath!);
    expect(videoBytes.length).toBeGreaterThan(10_000);
    if (videoDl.suggestedFilename().endsWith('.mp4')) {
      const mp4Dims = parseMp4Avc1Dimensions(videoBytes);
      expect(mp4Dims).toEqual({ width: 960, height: 720 });
    }
    await expect(page.getByRole('button', { name: /Download Again/i })).toBeVisible();
    await page.getByRole('button', { name: /Close/i }).first().click();

    // .framely archive round-trip preserves split clips & custom dimensions
    const archDlPromise = page.waitForEvent('download', { timeout: 30_000 });
    await page.getByRole('button', { name: /\.framely/i }).click();
    const archDl = await archDlPromise;
    const archPath = await archDl.path();
    expect(archPath).toBeTruthy();
    await page.getByLabel('Back to Projects').click();
    await page.goto('/');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(archPath!);
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });
    await expect(page.getByTestId('timeline-clip-1')).toBeVisible();

    guards.assertClean();
  });

  test('6. WebKit local blob decode fallback disclosure & HTTP H.264 capability check', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'webkit', 'Verifies local object-URL vs HTTP MP4 decoding behavior in Windows WebKit');
    const guards = attachRuntimeGuards(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');

    // Confirm engine decodes H.264 MP4 over HTTP cleanly (blob: limitation is object-URL media scheme)
    const httpDecode = await page.evaluate(async () => {
      const v = document.createElement('video');
      v.src = '/media/showcase/campaign/feature-manual-zoom-cursor.mp4';
      return await new Promise<{ ok: boolean; w: number; h: number }>((resolve) => {
        const t = setTimeout(() => resolve({ ok: false, w: 0, h: 0 }), 5000);
        v.onloadeddata = () => {
          clearTimeout(t);
          resolve({ ok: true, w: v.videoWidth, h: v.videoHeight });
        };
        v.onerror = () => {
          clearTimeout(t);
          resolve({ ok: false, w: 0, h: 0 });
        };
      });
    });
    expect(httpDecode).toEqual({ ok: true, w: 1920, h: 1080 });

    await page.getByRole('button', { name: /Try the demo/i }).first().click();
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });
    const errOverlay = page.getByTestId('preview-error-overlay');
    await expect(errOverlay).toBeVisible({ timeout: 10_000 });
    await expect(errOverlay).toContainText(/cannot decode this video format or local object-URL stream/i);
    guards.assertClean({ allowMediaConsoleError: true });
  });
});
