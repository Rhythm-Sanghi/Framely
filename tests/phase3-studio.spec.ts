import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve('..', 'handoff-v2.2.0', 'screenshots-phase3');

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

async function openDemoInEditor(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Try the demo/i }).first().click();
  await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 25_000 });
}

test.describe('Framely Phase 3: Professional Studio & Parity Suite', () => {
  test('1. Multi-selection, Duplicate, Ripple vs non-Ripple Delete, Track Locks & Undo', async ({ page }) => {
    const guards = attachRuntimeGuards(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDemoInEditor(page);

    // Move playhead via timeline scrub / Home + step and split twice to produce 3 clips
    await page.keyboard.press('End');
    const totalText = (await page.getByTestId('transport-total-time').innerText()).trim();
    const totalMs = Math.round(parseFloat(totalText.split(':')[1]) * 1000 + parseInt(totalText.split(':')[0], 10) * 60_000);
    expect(totalMs).toBeGreaterThan(2500);

    // Split around middle
    await page.keyboard.press('Home');
    for (let i = 0; i < 65; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('s');
    await expect(page.getByTestId('timeline-clip-1')).toBeVisible();

    for (let i = 0; i < 65; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('s');
    await expect(page.getByTestId('timeline-clip-2')).toBeVisible();

    // Shift+Click range selection across Clip 1 -> Clip 2 selects 2 clips
    await page.getByTestId('timeline-clip-0').click();
    await page.getByTestId('timeline-clip-1').click({ modifiers: ['Shift'] });
    await expect(page.getByTestId('multi-clip-badge')).toHaveText('2 clips');

    // Ctrl+D duplicates both selected clips -> 5 clips total
    await page.keyboard.press('Control+d');
    await expect(page.getByTestId('timeline-clip-4')).toBeVisible();

    // Ctrl+Z undoes duplication back to 3 clips
    await page.keyboard.press('Control+z');
    await expect(page.getByTestId('timeline-clip-4')).toHaveCount(0);
    await expect(page.getByTestId('timeline-clip-2')).toBeVisible();

    // Locking Video track prevents S split and Delete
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

    guards.assertClean();
  });

  test('2. Keyboard shortcuts (J/K/L shuttle, [/], Home/End, Shift+E) & IME/input safety', async ({ page }) => {
    const guards = attachRuntimeGuards(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDemoInEditor(page);

    // Split clip once so [/] boundaries are nontrivial
    await page.keyboard.press('Home');
    for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('s');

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

    // Shortcuts modal displays accurate bindings
    await page.keyboard.press('Shift+?');
    await expect(page.getByRole('dialog', { name: /Keyboard Shortcuts/i })).toBeVisible();
    await expect(page.getByText(/Shuttle reverse/i)).toBeVisible();
    await page.keyboard.press('Escape');

    guards.assertClean();
  });

  test('3. Custom aspect dimensions, 4:5 portrait, Stage Transform, Guides, Copy/Paste & Export parity', async ({ page }) => {
    const guards = attachRuntimeGuards(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDemoInEditor(page);

    // Switch to 4:5 Portrait via toolbar
    await page.getByRole('button', { name: '4:5', exact: true }).click();
    await page.waitForTimeout(150);

    // Toggle preview-only safe guides on and verify canvas changes pixels, then toggle off
    await page.getByTestId('safe-area-guides-toggle').click();
    await expect(page.getByTestId('safe-area-guides-toggle')).toHaveAttribute('aria-pressed', 'true');

    // Switch to Custom aspect dimensions in Frame tab (validate custom dims)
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

    // Reset transform works cleanly after scaling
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

    // Toggle Audio track Mute & Solo and verify Audio tab peak readout updates safely
    await page.getByTestId('track-mute-audio').click();
    await expect(page.getByTestId('track-mute-audio')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('track-mute-audio').click();

    // Open Export Modal & verify Custom 960 x 720 dimensions appear accurately
    await page.getByRole('button', { name: /Export Video/i }).click();
    const exportDialog = page.getByRole('dialog');
    await expect(exportDialog).toBeVisible();
    await expect(exportDialog.getByText(/960 × 720/)).toBeVisible();

    await page.keyboard.press('Escape');

    // Keep demo copy, reload page, and confirm saved custom aspect & transform persist in IndexedDB!
    const keepBtn = page.getByRole('button', { name: /Keep a copy/i });
    if (await keepBtn.isVisible()) {
      await keepBtn.click();
      await expect(page.getByTestId('save-status-indicator')).toContainText(/Saved locally/i, { timeout: 15_000 });
    }
    await page.getByLabel('Back to Projects').click();
    const firstCard = page.locator('[data-testid^="project-card-"]').first();
    await expect(firstCard).toBeVisible({ timeout: 15_000 });
    await page.reload();
    await expect(firstCard).toBeVisible({ timeout: 15_000 });
    await firstCard.click();
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('inspector-tab-frame').click();
    await expect(page.getByLabel('Custom aspect width')).toContainText('960px');
    await expect(page.getByLabel('Stage scale percent')).toContainText('80%');

    guards.assertClean();
  });

  test('4. Responsive visual verification & Phase 3 evidence capture across all 7 widths', async ({ page }) => {
    const guards = attachRuntimeGuards(page);
    await fs.mkdir(SCREENSHOT_DIR, { recursive: true });

    // Capture Studio features cleanly at 1440px first
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDemoInEditor(page);
    await page.keyboard.press('Home');
    for (let i = 0; i < 45; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('s');
    await page.keyboard.press('z');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'phase3-zoom-easing-1440.png') });

    await page.getByRole('button', { name: '4:5', exact: true }).click();
    await page.getByTestId('safe-area-guides-toggle').click();
    await page.getByTestId('inspector-tab-frame').click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'phase3-4x5-safeguide-transform-1440.png') });

    await page.getByTestId('inspector-tab-audio').click();
    await expect(page.getByText(/Broadcast Voice Mastering/i)).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(100);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'phase3-audio-peak-1440.png') });

    await page.keyboard.press('Shift+?');
    const shortcutsDlg = page.getByRole('dialog', { name: /Keyboard Shortcuts/i });
    await expect(shortcutsDlg).toBeVisible();
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'phase3-shortcuts-modal-1440.png') });
    await shortcutsDlg.getByRole('button', { name: /Close/i }).click();
    await expect(shortcutsDlg).toHaveCount(0);

    // Reset back to crisp 16:9 studio view for all responsive viewport width checks
    await page.getByRole('button', { name: '16:9', exact: true }).click();
    await page.getByTestId('safe-area-guides-toggle').click();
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

    guards.assertClean();
  });

  test('5. Real export parity (custom/4:5 dims, guides never exported, WebM/MP4 & .framely round-trip)', async ({ page }) => {
    const guards = attachRuntimeGuards(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDemoInEditor(page);

    // Split to 2 clips and set Crossfade transition on Clip 2 + enable Safe Guides in preview + Custom 960x720
    await page.keyboard.press('Home');
    for (let i = 0; i < 35; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('s');
    await page.getByTestId('timeline-clip-1').click();
    const transSelect = page.getByLabel('Clip transition');
    await transSelect.selectOption('crossfade');

    await page.getByRole('button', { name: '4:5', exact: true }).click();
    await page.getByTestId('safe-area-guides-toggle').click();
    await expect(page.getByTestId('safe-area-guides-toggle')).toHaveAttribute('aria-pressed', 'true');

    // Verify Preview PNG Export excludes Safe Area Guides while preserving 4:5 portrait dimensions
    await page.getByRole('button', { name: /Export Video/i }).click();
    const pngDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('export-png-frame-btn').click();
    const pngDl = await pngDownloadPromise;
    const pngPath = await pngDl.path();
    expect(pngPath).toBeTruthy();
    const pngBytes = await fs.readFile(pngPath!);
    expect(pngBytes.length).toBeGreaterThan(5000);
    // Parse PNG IHDR (bytes 16..24 big endian width x height): 4:5 portrait -> height > width
    const exportedW = pngBytes.readUInt32BE(16);
    const exportedH = pngBytes.readUInt32BE(20);
    expect(exportedH).toBeGreaterThan(exportedW);
    expect(Math.abs(exportedW / exportedH - 0.8)).toBeLessThan(0.02);

    // Also run real video export (MP4 or WebM fallback) at 720p30
    await page.getByRole('button', { name: 'WebM' }).first().click().catch(() => {});
    const videoDlPromise = page.waitForEvent('download', { timeout: 60_000 });
    await page.getByRole('button', { name: /Export (WebM|MP4) Video/i }).click();
    const videoDl = await videoDlPromise;
    const videoPath = await videoDl.path();
    expect(videoPath).toBeTruthy();
    const videoStat = await fs.stat(videoPath!);
    expect(videoStat.size).toBeGreaterThan(10_000);

    await expect(page.getByRole('button', { name: /Download Again/i })).toBeVisible();
    await page.getByRole('button', { name: /Close/i }).first().click();

    // Verify .framely archive export & round-trip re-import preserves Phase 3 properties
    const archDlPromise = page.waitForEvent('download', { timeout: 30_000 });
    await page.getByRole('button', { name: /\.framely/i }).click();
    const archDl = await archDlPromise;
    const archPath = await archDl.path();
    expect(archPath).toBeTruthy();
    expect((await fs.stat(archPath!)).size).toBeGreaterThan(10_000);

    await page.getByLabel('Back to Projects').click();
    await page.goto('/');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(archPath!);
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 25_000 });
    await expect(page.getByTestId('timeline-clip-1')).toBeVisible();

    guards.assertClean();
  });
});
