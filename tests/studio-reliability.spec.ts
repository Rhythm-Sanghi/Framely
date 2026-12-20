import { expect, test, type Page } from '@playwright/test';

async function demo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try the demo' }).first().click();
  await expect(page.getByRole('button', { name: 'Export Video' })).toBeVisible();
}

async function portable(page: Page) {
  await page.keyboard.press('Control+k');
  const input = page.getByTestId('command-palette-input');
  await input.fill('Save Portable');
  await input.press('Enter');
}

test('M04 private project requires explicit consent from palette and toolbar', async ({ page }) => {
  await demo(page);
  const count: string[] = [];
  page.on('download', d => count.push(d.suggestedFilename()));
  await page.getByRole('button', { name: 'Overlays', exact: true }).click();
  const blur = page.getByTestId('add-overlay-privacy-blur');
  await blur.click();
  await blur.focus();
  await portable(page);
  const warning = page.getByTestId('unredacted-archive-disclosure-dialog');
  await expect(warning).toContainText('original, unredacted', { timeout: 5000 });
  await page.keyboard.press('Control+e');
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(blur).toBeFocused();
  const toolbar = page.getByRole('button', { name: '.framely', exact: true });
  await toolbar.click();
  await warning.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(warning).toBeHidden();
  expect(count).toHaveLength(0);
  await portable(page);
  const download = page.waitForEvent('download');
  await page.getByTestId('confirm-unredacted-archive-btn').evaluate((b: HTMLButtonElement) => {
    b.click();
    b.click();
  });
  const path = await (await download).path();
  await expect(warning).toBeHidden();
  expect(count).toHaveLength(1);
  await page.goto('/');
  await page.locator('input[type=file][accept*=".framely"]').first().setInputFiles(path);
  await expect(page.getByRole('button', { name: 'Export Video' })).toBeVisible();
  await toolbar.click();
  await expect(warning).toBeVisible();
});

test('M04 toolbar retry retains disclosure and clean palette saves directly', async ({ page }) => {
  await demo(page);
  const clean = page.waitForEvent('download');
  await portable(page);
  expect((await clean).suggestedFilename()).toMatch(/\.framely$/);
  await page.getByRole('button', { name: 'Overlays', exact: true }).click();
  await page.getByRole('button', { name: /Mosaic Box/i }).click();
  await page.getByRole('button', { name: '.framely', exact: true }).click();
  const confirm = page.getByTestId('confirm-unredacted-archive-btn');
  await page.evaluate(() => {
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (!this.download.endsWith('.framely')) return click.call(this);
      HTMLAnchorElement.prototype.click = click;
      throw new Error('Simulated download failure');
    };
  });
  await confirm.click();
  await expect(page.getByText('Simulated download failure')).toBeVisible();
  await expect(confirm).toBeEnabled();
  const retry = page.waitForEvent('download');
  await confirm.press('Enter');
  expect((await retry).suggestedFilename()).toMatch(/\.framely$/);
  await expect(confirm).toBeHidden();
});

test('M07 only one blocking dialog owns shortcuts', async ({ page }) => {
  await demo(page);
  await page.keyboard.press('Control+k');
  const input = page.getByTestId('command-palette-input');
  await expect(input).toBeFocused();
  await page.keyboard.press('Control+e');
  await expect(page.getByRole('dialog', { name: /Export Video/ })).not.toBeVisible();
  await input.fill('Zoom');
  await expect(input).toBeFocused({ timeout: 2500 });
  await expect(page.getByRole('dialog')).toHaveCount(1, { timeout: 2500 });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+e');
  const close = page.getByRole('button', { name: 'Close export modal' });
  await expect(close).toBeVisible();
  for (const key of ['Control+k', 'Control+e', 'Shift+E']) await page.keyboard.press(key);
  await expect(close).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('M07 text, help and running export retain keyboard ownership', async ({ page }) => {
  await demo(page);
  await page.getByTestId('editor-project-title').click();
  const title = page.getByRole('textbox', { name: 'Project title' });
  await title.fill('Disposable draft');
  await title.press('Control+k');
  await title.press('Control+e');
  await expect(title).toBeFocused();
  await title.press('Enter');
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.keyboard.press('Control+e');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+e');
  await page.getByRole('button', { name: /Export MP4 Video/i }).click();
  const cancel = page.getByRole('button', { name: 'Cancel Export' });
  await expect(cancel).toBeVisible();
  for (const key of ['Control+e', 'Control+k', 'Escape']) await page.keyboard.press(key);
  await expect(cancel).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await cancel.click();
  await expect(page.getByText('Export cancelled')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('editor-project-title')).toHaveText('Disposable draft');
});

test('caption corrections track undo and video cuts are explicit', async ({ page }) => {
  await demo(page);
  await page.getByTestId('inspector-tab-captions').click();
  const original = 'FramelyRecordingAndEditingWorkshopWithPracticalExamplesForBeginners';
  await page.getByTestId('srt-file-input').setInputFiles({
    name: 'editing.srt', mimeType: 'text/plain',
    buffer: Buffer.from('1\n00:00:00,200 --> 00:00:02,000\n' + original + '\n\n2\n00:00:02,100 --> 00:00:05,000\nKeep this section\n'),
  });
  const word = page.getByTestId('transcript-word').first();
  await word.click();
  const input = page.locator('#caption-word-text');
  await input.fill('Workshop');
  await input.press('Control+e');
  await input.press('Control+k');
  await expect(input).toBeFocused();
  await input.press('Enter');
  await expect(word).toHaveText('Workshop');
  await page.keyboard.press('Control+z');
  await expect(word).toHaveText(original);
  await expect(input).toHaveValue(original);
  expect(await word.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.keyboard.press('Control+y');
  await expect(input).toHaveValue('Workshop');
  const clock = page.getByTestId('transport-total-time');
  const before = await clock.innerText();
  await page.getByRole('button', { name: 'Cut from video' }).click();
  await expect(clock).not.toHaveText(before);
  await page.keyboard.press('Control+z');
  await expect(clock).toHaveText(before);
});

test.describe('compact consent', () => {
  test.use({ hasTouch: true, colorScheme: 'dark' });
  test('archive controls fit a narrow screen and touch cancellation keeps the edit', async ({ page }) => {
    await demo(page);
    await page.getByRole('button', { name: 'Overlays', exact: true }).click();
    await page.getByTestId('add-overlay-privacy-blur').click();
    await portable(page);
    await page.setViewportSize({ width: 320, height: 640 });
    const confirm = page.getByTestId('confirm-unredacted-archive-btn');
    const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
    await expect(confirm).toBeInViewport({ ratio: 0.99 });
    expect((await cancel.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect((await cancel.boundingBox())!.x).toBe((await confirm.boundingBox())!.x);
    await cancel.tap();
    await expect(confirm).toBeHidden();
    await portable(page);
    await expect(confirm).toBeVisible();
    await page.goto('/');
    await expect(confirm).toHaveCount(0);
  });
});
