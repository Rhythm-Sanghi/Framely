import { test, expect, type Page } from '@playwright/test';

async function openStudio(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try the demo' }).first().click();
  await expect(page.getByTestId('timeline-clip-0')).toBeVisible();
}

test('individual and queued downloads follow the actual framing and respect custom names', async ({ page }) => {
  test.setTimeout(180000);
  await page.goto('/');
  await page.locator('input[type=file][accept*=".framely"]').first().setInputFiles('tests/fixtures/export-with-audio.mp4');
  await page.getByTestId('editor-project-title').click();
  const title = page.getByLabel('Project title', { exact: true });
  await title.fill('Meridian Lines');
  await title.press('Enter');
  await page.getByTestId('inspector-tab-captions').click();
  await page.getByTestId('srt-file-input').setInputFiles({
    name: 'sample.srt', mimeType: 'text/plain', buffer: Buffer.from('1\n00:00:00,100 --> 00:00:01,100\n東京 नमस्ते café\n'),
  });
  await expect(page.getByTestId('transcript-word').first()).toBeVisible();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('16:9').click();
  await button('Export Video').click();
  const field = page.getByTestId('export-filename-input');
  await button('720p').click();
  await expect(field).toHaveAttribute('placeholder', 'Meridian-Lines-16x9-720p');
  await button('Draft').click();
  const single = page.waitForEvent('download');
  await button('Export MP4 Video').click();
  expect((await single).suggestedFilename()).toBe('Meridian-Lines-16x9-720p.mp4');
  await button('New Export').click();
  await page.getByTestId('export-category-queue').click();
  await page.getByTestId('queue-add-portrait-btn').click();
  await page.getByTestId('queue-add-wav-btn').click();
  await page.getByTestId('queue-add-srt-btn').click();
  const names: string[] = [];
  page.on('download', d => names.push(d.suggestedFilename()));
  await page.getByTestId('run-export-queue-btn').click();
  await expect.poll(() => names.length, { timeout: 85000 }).toBe(3);
  expect(names).toEqual(['Meridian-Lines-9x16-720p.mp4', 'Meridian-Lines-audio.wav', 'Meridian-Lines.srt']);
  await button('Close export modal').click();
  await button('Export Video').click();
  await page.getByTestId('export-category-image').click();
  await page.getByTestId('image-format-png').click();
  await field.fill('東京 final.png');
  const picture = page.waitForEvent('download');
  await button('Export PNG Image').click();
  expect((await picture).suggestedFilename()).toBe('東京-final.png');
});
