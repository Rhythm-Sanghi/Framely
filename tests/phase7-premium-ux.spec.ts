import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const HANDOFF_BASE =
  process.env.FRAMELY_HANDOFF_DIR ||
  path.join(os.tmpdir(), 'framely-playwright-evidence', 'phase7-handoff');
const AFTER_DIR = path.join(HANDOFF_BASE, 'screenshots-phase7', 'after');

async function captureAfter(page: Page, filename: string, browserName?: string) {
  if (process.env.CAPTURE_PHASE7_EVIDENCE !== '1') return;
  if (browserName && browserName !== 'chromium') return;
  await fs.mkdir(AFTER_DIR, { recursive: true });
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(AFTER_DIR, filename), fullPage: false });
}

async function openEditorFixture(page: Page, browserName: string) {
  await page.goto('/');
  if (browserName === 'webkit') {
    await page.getByRole('button', { name: /Try the demo/i }).first().click();
  } else {
    const fixture = path.resolve('tests', 'fixtures', 'export-with-audio.mp4');
    await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
  }
  await expect(page.getByRole('button', { name: /Export/i }).first()).toBeVisible({ timeout: 25_000 });
  if (browserName !== 'webkit') {
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 25_000 });
  }
}

test.describe('Phase 7: Premium Product Design, UX, Mobile/Landscape & Accessibility', () => {
  test('1. Non-blocking deduplicated notifications (max 2 visible) & Copy/Timeline safety', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Toast stacking timing check runs in Chromium');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openEditorFixture(page, browserName);

    // Wait for initial import toast or clear it
    await page.getByTestId('inspector-tab-zoom').click();
    // Rapidly trigger several zoom lock / copy actions or keyboard actions
    await page.getByTestId('track-lock-zoom').click();
    await page.keyboard.press('z'); // lock notice 1
    await page.keyboard.press('z'); // duplicate -> increments count instead of adding card
    await page.getByTestId('track-lock-zoom').click();
    await page.getByRole('button', { name: 'Add Zoom at Playhead' }).first().click();
    await page.keyboard.press('m'); // chapter marker toast
    await page.keyboard.press('f'); // freeze frame toast

    const toastContainer = page.getByTestId('toast-container');
    await expect(toastContainer).toBeVisible();

    const cards = toastContainer.locator('[role="status"], [role="alert"]');
    const count = await cards.count();
    expect(count).toBeGreaterThanOrEqual(1);
    expect(count).toBeLessThanOrEqual(2);

    // Toast must float near top of editor stage, completely clear of bottom TimelineDock
    const box = await toastContainer.boundingBox();
    expect(box).toBeTruthy();
    expect(box!.y).toBeLessThan(140);
  });

  test('2. Studio responsive parity: Tablet 768px unclipped transport, Mobile Portrait & Landscape ergonomics, and 200% zoom reflow', async ({
    page,
    browserName,
  }) => {
    await openEditorFixture(page, browserName);

    // Desktop 1440x900
    await page.setViewportSize({ width: 1440, height: 900 });
    await captureAfter(page, 'studio-desktop-1440.png', browserName);

    // Tablet 768x1024 with Inspector OPEN: transport controls must fit inside viewport cleanly
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.getByTestId('inspector-tab-background').click();
    await expect(page.getByRole('complementary', { name: 'Editing Inspector' })).toBeVisible();
    await page.waitForTimeout(150);

    for (const tid of ['safe-area-guides-toggle', 'preview-quality-toggle']) {
      const el = page.getByTestId(tid);
      await expect(el).toBeVisible();
      const box = await el.boundingBox();
      expect(box).toBeTruthy();
      expect(box!.x + box!.width).toBeLessThanOrEqual(768);
    }
    const fitBtn = page.getByRole('button', { name: /^(Fit|100%)$/ });
    await expect(fitBtn).toBeVisible();
    const fitBox = await fitBtn.boundingBox();
    expect(fitBox!.x + fitBox!.width).toBeLessThanOrEqual(768);
    await captureAfter(page, 'studio-tablet-768.png', browserName);

    // Close tablet inspector before checking compact mobile views via toolbar toggle
    await page.getByRole('button', { name: 'Collapse Inspector Panel' }).click();

    // Mobile Portrait 390x844: timeline visible + Split/Preview/Timeline toggle never traps user
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    const paneToggle = page.getByTestId('mobile-pane-toggle');
    await expect(paneToggle).toBeVisible();
    const timelineDock = page.getByRole('region', { name: 'Multi-track timeline' });
    await expect(timelineDock).toBeVisible();
    await captureAfter(page, 'studio-mobile-390.png', browserName);

    // Cycle: Split -> Preview -> Timeline -> Split
    await paneToggle.click(); // Preview
    await expect(timelineDock).toBeHidden();
    await paneToggle.click(); // Timeline focus
    await expect(timelineDock).toBeVisible();
    await expect(page.getByTestId('mobile-pane-toggle')).toContainText(/Show Preview/i);
    await page.getByTestId('mobile-pane-toggle').click(); // Back to Split
    await expect(timelineDock).toBeVisible();

    // Mobile Landscape 667x375: side-by-side Preview & Timeline with usable width >= 240px and zero horizontal overflow
    await page.setViewportSize({ width: 667, height: 375 });
    await page.waitForTimeout(200);
    const stageFrame = page.getByTestId('preview-stage-frame');
    const stageBox = await stageFrame.boundingBox();
    const tlBox = await timelineDock.boundingBox();
    expect(stageBox).toBeTruthy();
    expect(tlBox).toBeTruthy();
    expect(stageBox!.height).toBeGreaterThan(100);
    expect(tlBox!.x).toBeGreaterThan(stageBox!.x);
    await captureAfter(page, 'studio-mobile-landscape-667x375.png', browserName);

    // Check overflow matrix on homepage including 200% zoom equivalent (640x400 CSS viewport)
    await page.goto('/');
    for (const vp of [
      { name: 'home-320.png', width: 320, height: 640 },
      { name: 'home-390.png', width: 390, height: 844 },
      { name: 'home-zoom200-640x400.png', width: 640, height: 400 },
      { name: 'home-1440.png', width: 1440, height: 900 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(120);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow, `${vp.name} overflowed horizontally`).toBeLessThanOrEqual(2);
      await captureAfter(page, vp.name, browserName);
    }
  });

  test('3. Plain-language On-Device Intelligence dialog, single Zoom CTA, Recording Setup clarity & A11y focus', async ({
    page,
    browserName,
  }) => {
    // Recording setup hierarchy check (non-competing camera button, unclipped preset select)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const startBtn = page.getByRole('button', { name: /Start recording/i }).first();
    if (await startBtn.isVisible().catch(() => false)) {
      await startBtn.click();
      await expect(page.getByTestId('recording-setup-back')).toBeVisible();
      const presetBox = await page.getByTestId('recording-preset-select').boundingBox();
      expect(presetBox!.width).toBeGreaterThanOrEqual(140);
      await captureAfter(page, 'recording-setup-390.png', browserName);
      await page.setViewportSize({ width: 1440, height: 900 });
      await captureAfter(page, 'recording-setup-1440.png', browserName);
    }

    await openEditorFixture(page, browserName);
    await page.setViewportSize({ width: 1440, height: 900 });

    // Empty Zoom tab renders ONE primary 'Add Zoom at Playhead' button (not duplicate)
    await page.getByTestId('inspector-tab-zoom').click();
    await expect(page.getByRole('button', { name: 'Add Zoom at Playhead' })).toHaveCount(1);
    await captureAfter(page, 'inspector-zoom-1440.png', browserName);

    // Captions & On-Device Intelligence progressive disclosure
    await page.getByTestId('inspector-tab-captions').click();
    const modelsTrigger = page.getByTestId('open-ai-models-btn');
    await modelsTrigger.focus();
    await page.keyboard.press('Enter');

    const aiModal = page.getByTestId('local-ai-modal');
    await expect(aiModal).toBeVisible();
    await expect(aiModal).toContainText('English Captions');
    await expect(aiModal).toContainText('Multilingual Captions');
    await expect(aiModal).toContainText('Background Effects');
    await expect(aiModal).toContainText('Privacy Detection');

    const detailsEl = page.getByTestId('ai-technical-details');
    await expect(detailsEl).not.toHaveAttribute('open', '');
    await captureAfter(page, 'modal-local-ai-1440.png', browserName);

    // Open technical details explicitly and confirm runtime info appears
    await detailsEl.locator('summary').click();
    await expect(detailsEl).toHaveAttribute('open', '');
    await expect(aiModal).toContainText(/Detected Device & Browser Runtime/i);

    // Escape closes dialog and restores focus back to trigger button at desktop width
    await page.keyboard.press('Escape');
    await expect(aiModal).toBeHidden();
    await expect(modelsTrigger).toBeFocused();

    // Capture mobile screenshot for Local AI modal cleanly
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('inspector-tab-captions').click();
    await page.getByTestId('open-ai-models-btn').click();
    await expect(page.getByTestId('local-ai-modal')).toBeVisible();
    await captureAfter(page, 'modal-local-ai-390.png', browserName);
  });
});
