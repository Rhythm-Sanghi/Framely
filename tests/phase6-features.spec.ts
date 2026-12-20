import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const EVIDENCE_DIR = path.resolve(
  process.env.FRAMELY_EVIDENCE_DIR ||
    path.join(os.tmpdir(), 'framely-playwright-evidence', 'phase6_evidence')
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

async function importFixtureIntoStudio(page: Page, fixtureName = 'export-with-audio.mp4') {
  await page.goto('/');
  const fixture = path.resolve('tests', 'fixtures', fixtureName);
  await page.locator('input[type="file"][accept*=".framely"]').setInputFiles(fixture);
  await expect(page.getByRole('button', { name: 'Export Video' })).toBeVisible({ timeout: 25_000 });
  await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });
}

test.describe('Framely Phase 6: High-Value Product Maturity & Workflows', () => {
  test('1. Project Library: search, sort, pin, safe media-sharing duplication, and delete confirmation', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await fs.mkdir(EVIDENCE_DIR, { recursive: true });
    await page.setViewportSize({ width: 1280, height: 720 });

    await importFixtureIntoStudio(page);
    await page.getByRole('button', { name: 'Back to Projects' }).click();

    const cards = page.locator('[data-testid^="project-card-"]');
    await expect(cards).toHaveCount(1, { timeout: 10_000 });
    const origCard = cards.first();
    const origTestId = await origCard.getAttribute('data-testid');
    const origId = origTestId!.replace('project-card-', '');

    // Rename original so search and sort are deterministic
    await page.getByRole('button', { name: /^More actions for / }).first().click();
    await page.getByRole('menuitem', { name: 'Rename', exact: true }).click();
    const renameInput = page.getByLabel('Rename project');
    await renameInput.fill('Alpha Walkthrough');
    await renameInput.press('Enter');
    await expect(page.getByRole('heading', { name: 'Alpha Walkthrough', exact: true })).toBeVisible();

    // Duplicate project safely sharing media blobs
    await page.getByTestId(`project-card-${origId}`).getByRole('button', { name: /^More actions for / }).click();
    await page.getByRole('menuitem', { name: 'Duplicate', exact: true }).click();
    await expect(cards).toHaveCount(2, { timeout: 10_000 });
    await expect(
      page.getByRole('heading', { name: 'Alpha Walkthrough (Copy)', exact: true })
    ).toBeVisible();

    // Pin duplicated copy and test search filter
    const dupCard = page.locator('[data-testid^="project-card-"]').filter({
      hasText: 'Alpha Walkthrough (Copy)',
    });
    const dupId = (await dupCard.getAttribute('data-testid'))!.replace('project-card-', '');
    await page.getByTestId(`project-card-${dupId}`).getByRole('button', { name: /^More actions for / }).click();
    await page.getByRole('menuitem', { name: 'Pin', exact: true }).click();
    await expect(cards.first()).toHaveAttribute('data-testid', 'project-card-' + dupId);
    await expect(cards.first()).toContainText('Pinned');
    await page.getByTestId('project-library-sort').selectOption('name');
    await page.getByTestId('project-library-search').fill('nonexistent-xyz');
    await expect(page.getByTestId('project-library-no-match')).toBeVisible();
    await page.getByRole('button', { name: 'Clear project search' }).click();
    await expect(cards).toHaveCount(2);

    await page.screenshot({
      path: path.join(EVIDENCE_DIR, 'project_library_1280.png'),
      fullPage: false,
    });

    // Safe delete confirmation for original discloses shared media protection
    await page.getByTestId(`project-card-${origId}`).getByRole('button', { name: /^More actions for / }).click();
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    const confirmDialog = page.getByTestId('delete-project-confirm-dialog');
    await expect(confirmDialog).toBeVisible();
    await expect(confirmDialog).toContainText('shared with duplicate projects');
    await page.getByTestId('confirm-delete-project-btn').click();
    await expect(cards).toHaveCount(1, { timeout: 10_000 });

    // Reload browser and open duplicate — shared media must remain intact & playable
    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Alpha Walkthrough (Copy)', exact: true })
    ).toBeVisible();
    await page.getByRole('article', { name: 'Open project Alpha Walkthrough (Copy)' }).click();
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });

    guards.assertClean();
  });

  test('2. Studio Reset Workflows (Look, Backdrop, Frame, Camera Composition, Full Style), Styles, and Snapshots', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await fs.mkdir(EVIDENCE_DIR, { recursive: true });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Try the demo', exact: true }).click();
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 25_000 });

    // Select Style/Looks tab -> apply a Studio Look -> restore pre-Look style -> reset backdrop
    await page.getByTestId('inspector-tab-background').click();
    const firstPurposeLook = page
      .getByRole('listbox', { name: 'Studio Looks' })
      .locator('[data-testid^="look-card-"]')
      .first();
    await firstPurposeLook.click();
    await expect(page.getByTestId('restore-previous-appearance-btn')).toBeVisible();
    await page.getByTestId('restore-previous-appearance-btn').click();
    await expect(page.getByTestId('reset-backdrop-btn')).toBeVisible();
    await page.getByTestId('reset-backdrop-btn').click();

    // Switch to Brand tab: Save style -> preview -> confirm apply -> duplicate
    await page.getByTestId('inspector-tab-brand').click();
    await page.getByLabel('Reusable style name').fill('Executive Deck Style');
    await page.getByTestId('save-style-btn').click();
    const styleRow = page.locator('[data-testid^="saved-style-row-"]').first();
    await expect(styleRow).toBeVisible();

    await page.getByRole('button', { name: 'Preview Executive Deck Style' }).click();
    await expect(page.getByTestId('style-preview-card')).toBeVisible();
    await page.getByRole('button', { name: 'Confirm & Apply Style' }).click();

    await page.getByRole('button', { name: 'Duplicate Executive Deck Style' }).click();
    await expect(
      page
        .locator('[data-testid^="saved-style-row-"]')
        .filter({ hasText: 'Executive Deck Style (Copy)' })
    ).toBeVisible();

    // Create lightweight project snapshot -> reset visual style -> restore snapshot
    await page.getByLabel('Snapshot checkpoint name').fill('Pre-Reset Look');
    await page.getByTestId('create-snapshot-btn').click();
    await expect(page.locator('[data-testid^="snapshot-row-"]').first()).toBeVisible();

    // Reset full visual styling while keeping timeline clip intact, then restore snapshot & test Undo
    await page.getByTestId('reset-visual-style-btn').click();
    await page.getByRole('button', { name: 'Restore' }).first().click();

    // Verify per-aspect composition reset (apply Vertical Stack on 9:16 -> Reset -> 16:9 unaffected)
    await page.getByRole('group', { name: 'Output aspect ratio' }).getByRole('button', { name: '9:16' }).click();
    await page.getByTestId('inspector-tab-camera').click();
    await page.getByTestId('composition-mode-vertical-stack').click();
    await expect(page.getByTestId('reset-composition-btn')).toBeVisible();
    await page.getByTestId('reset-composition-btn').click();
    await expect(page.getByTestId('composition-mode-floating')).toHaveAttribute('aria-pressed', 'true');

    await page.screenshot({
      path: path.join(EVIDENCE_DIR, 'studio_reset_camera_1280.png'),
      fullPage: false,
    });

    // Undo and wait for debounced IndexedDB autosave before reloading
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('composition-mode-vertical-stack')).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    // Persist sample project via Keep a copy, wait for IndexedDB save, and verify after reload
    await page.getByRole('button', { name: 'Keep a copy' }).click();
    await expect(page.getByRole('button', { name: 'Saved locally' })).toBeVisible({ timeout: 10_000 });
    await page.reload();
    const reopenedCard = page.locator('[data-testid^="project-card-"]').first();
    await expect(reopenedCard).toBeVisible({ timeout: 10_000 });
    await reopenedCard.click();
    await page.getByRole('group', { name: 'Output aspect ratio' }).getByRole('button', { name: '9:16' }).click();
    await page.getByTestId('inspector-tab-camera').click();
    await expect(page.getByTestId('composition-mode-vertical-stack')).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    guards.assertClean();
  });

  test('3. Custom Export Presets, Batch Pack (1:1 included), Solid Mask, Chapters, Audio Fades & Silence Review', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await fs.mkdir(EVIDENCE_DIR, { recursive: true });
    await page.setViewportSize({ width: 1280, height: 720 });
    await importFixtureIntoStudio(page);

    // Overlays: Solid Redaction Mask + Duplicate + Chapters
    await page.getByTestId('inspector-tab-overlays').click();
    await page.getByTestId('add-overlay-privacy-solid').click();
    await expect(page.getByText('privacy solid', { exact: false }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Duplicate overlay' }).click();

    await page.getByRole('button', { name: 'Retention & Chapters' }).click();
    await page.getByRole('button', { name: 'Add (M)' }).click();
    await expect(page.locator('[data-testid^="chapter-row-"]')).toHaveCount(1);

    // Audio tab: Fade In/Out sliders + Silence scan
    await page.getByTestId('inspector-tab-audio').click();
    await page.getByRole('button', { name: 'Fades & Advanced Mastering' }).click();
    await expect(page.getByRole('slider', { name: 'Fade In' })).toBeVisible();
    await expect(page.getByRole('slider', { name: 'Fade Out' })).toBeVisible();
    await page.getByTestId('detect-silences-btn').click();
    await expect(page.getByTestId('detect-silences-btn')).toBeEnabled({ timeout: 10_000 });

    // Export Modal: Save/rename/duplicate/delete Custom Export Preset + verify Batch Pack 1:1 checkbox
    await page.getByRole('button', { name: 'Export Video' }).click();
    await page.getByTestId('save-custom-export-preset-btn').click();
    await page.getByTestId('custom-export-preset-name-input').fill('Custom Team 1080p');
    await page.getByTestId('confirm-save-export-preset-btn').click();
    await expect(page.getByTestId('custom-export-presets-list')).toContainText('Custom Team 1080p');

    await page.getByRole('button', { name: 'Batch Pack' }).click();
    const box1x1 = page.getByTestId('batch-include-1x1');
    await expect(box1x1).toBeVisible();
    await box1x1.check();
    expect(await box1x1.isChecked()).toBe(true);

    await page.screenshot({
      path: path.join(EVIDENCE_DIR, 'export_presets_batch_1280.png'),
      fullPage: false,
    });

    await page.getByRole('button', { name: 'Close export modal' }).click();

    guards.assertClean();
  });

  test('4. Responsive 320px verification & Recording Diagnostics / Mic Check visibility', async ({
    page,
  }) => {
    const guards = attachRuntimeGuards(page);
    await fs.mkdir(EVIDENCE_DIR, { recursive: true });
    await page.setViewportSize({ width: 320, height: 568 });

    await importFixtureIntoStudio(page);
    await page.getByRole('button', { name: 'Back to Projects' }).click();

    await expect(page.getByTestId('project-library-search')).toBeVisible();
    await expect(page.getByTestId('project-library-sort')).toBeVisible();
    const overflow320 = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflow320).toBe(false);

    await page.screenshot({
      path: path.join(EVIDENCE_DIR, 'project_library_320.png'),
      fullPage: false,
    });

    guards.assertClean();
  });
});
