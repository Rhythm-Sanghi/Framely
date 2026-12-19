import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';

const archive = path.resolve('public/media/showcase/release-polished.framely');

async function importFromLibrary(page: Page, file: string) {
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#local-projects').getByRole('button', { name: 'Import', exact: true }).click();
  await (await chooser).setFiles(file);
  await expect(page.locator('canvas[data-media-ready=true]').first()).toBeVisible();
}

async function checkWidth(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
}

test.describe('Project library', () => {
  test.use({ hasTouch: true });

  for (const mode of ['camera', 'voice', 'import']) {
    test('empty mobile library offers ' + mode + ' when display capture is unavailable', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 568 });
      await page.addInitScript(mode => {
        Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { value: undefined });
        if (mode === 'import') Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: undefined });
        if (mode === 'voice') MediaRecorder.isTypeSupported = type => type.startsWith('audio/');
      }, mode);
      await page.goto('/');
      await page.getByRole('button', { name: 'Open navigation menu' }).tap();
      await page.getByRole('link', { name: 'Projects', exact: true }).tap();
      const empty = page.getByTestId('project-library-empty');
      const label = mode === 'import' ? 'Import' : 'Record ' + mode;
      const primary = empty.getByRole('button', { name: label, exact: true });
      await expect(primary).toBeInViewport({ ratio: 1 });
      await expect(empty.getByRole('button', { name: 'Import', exact: true })).toBeInViewport({ ratio: 1 });
      await expect(empty.getByRole('button', { name: 'Start recording' })).toHaveCount(0);
      await checkWidth(page);
      if (mode === 'import') {
        await empty.getByRole('button', { name: 'Try the demo' }).tap();
        await expect(page.getByRole('button', { name: 'Keep a copy' })).toBeVisible();
      } else {
        await primary.tap();
        await expect(page.getByTestId('recording-setup-back')).toBeVisible();
      }
    });
  }

  for (const theme of ['light', 'dark']) {
    test(theme + ' menu, long name, keyboard return and archive round trip', async ({ page }, testInfo) => {
      await page.emulateMedia({ colorScheme: theme === 'light' ? 'dark' : 'light' });
      await page.goto('/');
      await page.getByRole('button', { name: 'Switch to ' + theme + ' mode' }).click();
      await page.getByRole('link', { name: 'Projects', exact: true }).click();
      await expect(page.getByTestId('project-library-empty')).toBeInViewport();
      await importFromLibrary(page, archive);
      await expect(page.locator('.studio-shell')).toHaveAttribute('data-theme', theme);
      const title = await page.getByTestId('editor-project-title').innerText();
      await page.getByTitle('Back to Projects').click();

      const library = page.locator('#local-projects');
      const more = library.getByRole('button', { name: /^More actions for / });
      const menu = page.getByRole('menu');
      const open = library.getByRole('button', { name: /^Open project / });
      await expect(open).toBeFocused();
      await expect(open).toBeInViewport();
      await more.press('Enter');
      await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeFocused();
      await page.keyboard.press('End');
      await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(more).toBeFocused();

      const rename = page.getByRole('textbox', { name: 'Rename project' });
      await more.press('Space');
      await page.keyboard.press('Enter');
      await rename.fill('Temporary');
      await rename.press('Escape');
      await expect(more).toBeFocused();
      await expect(library.getByRole('heading', { name: title })).toBeVisible();

      const longName = 'Review ' + 'December'.repeat(25);
      await more.tap();
      await page.getByRole('menuitem', { name: 'Rename' }).tap();
      await rename.fill(longName);
      await rename.press('Enter');
      await expect(more).toBeFocused();
      await expect(library.getByRole('heading', { name: longName })).toBeVisible();

      for (const [width, height] of [[320, 568], [667, 320], [390, 844], [768, 900]]) {
        await page.setViewportSize({ width, height });
        await more.tap();
        await expect(menu).toBeInViewport({ ratio: 1 });
        await checkWidth(page);
        await page.keyboard.press('Escape');
        await expect(more).toBeFocused();
      }
      await page.setViewportSize({ width: 320, height: 568 });
      await more.tap();
      await page.getByRole('menuitem', { name: 'Delete' }).tap();
      await expect(page.getByTestId('confirm-delete-project-btn')).toBeInViewport();
      await checkWidth(page);
      await page.keyboard.press('Escape');
      await expect(more).toBeFocused();

      await page.setViewportSize({ width: 1280, height: 800 });
      await more.click();
      await page.getByRole('menuitem', { name: 'Pin' }).click();
      await expect(library.getByText('Pinned')).toBeVisible();
      const search = page.getByTestId('project-library-search');
      const sort = page.getByTestId('project-library-sort');
      await sort.selectOption('name');
      await search.fill('Review');
      await open.press('Enter');
      await expect(page.getByTestId('editor-project-title')).toHaveText(longName);
      await expect(page.locator('canvas[data-media-ready=true]').first()).toBeVisible();
      await page.getByTitle('Back to Projects').click();
      await expect(open).toBeFocused();
      await expect(search).toHaveValue('Review');
      await expect(sort).toHaveValue('name');
      await expect(library.getByText('Pinned')).toBeVisible();
      await expect(page.locator('.home-page')).toHaveAttribute('data-theme', theme);

      await more.click();
      await page.getByRole('menuitem', { name: 'Unpin' }).click();
      await expect(library.getByText('Pinned')).toHaveCount(0);
      await more.click();
      const download = page.waitForEvent('download');
      await page.getByRole('menuitem', { name: 'Export .framely' }).click();
      const file = testInfo.outputPath('backup.framely');
      await (await download).saveAs(file);
      await importFromLibrary(page, file);
      await expect(page.getByTestId('editor-project-title')).toContainText('Review');
      await page.getByTitle('Back to Projects').click();
      await expect(library.getByRole('article')).toHaveCount(2);
    });
  }

  test('archive warning over delete keeps focus inside the top dialog', async ({ page }) => {
    await page.goto('/#local-projects');
    await importFromLibrary(page, path.resolve('tests/fixtures/export-with-audio.mp4'));
    await page.getByRole('button', { name: 'Overlays', exact: true }).click();
    await page.getByTestId('add-overlay-privacy-solid').click();
    await page.getByTitle('Back to Projects').click();
    await page.setViewportSize({ width: 320, height: 568 });
    const more = page.getByRole('button', { name: /^More actions for / });
    await more.click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    const backup = page.getByRole('button', { name: 'Backup .framely first' });
    await backup.press('Enter');
    await expect(page.getByTestId('unredacted-archive-disclosure-dialog')).toBeVisible();
    await checkWidth(page);
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByTestId('confirm-unredacted-archive-btn')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(backup).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
  });
});
