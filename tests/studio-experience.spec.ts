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

test.describe('responsive editor', () => {
  test.use({ hasTouch: true });
  for (const colorScheme of ['light', 'dark'] as const) {
    test('landscape preview and framing controls remain reachable in ' + colorScheme, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await openStudio(page);
      await page.getByRole('button', { name: '9:16', exact: true }).click();
      for (const [width, height] of [[844, 390], [640, 400], [390, 844]]) {
        await page.setViewportSize({ width, height });
        const frame = page.getByTestId('preview-stage-frame');
        await expect(frame).toBeInViewport({ ratio: 0.98 });
        await expect(page.getByTestId('timeline-toolbar')).toBeInViewport({ ratio: 0.98 });
        await page.getByTestId('inspector-tab-frame').tap();
        const sheet = page.getByTestId('mobile-inspector-backdrop');
        await expect(sheet.getByText(/Fill zooms to 108%/)).toBeVisible();
        await sheet.getByRole('button', { name: 'Fit', exact: true }).tap();
        await expect(sheet.getByRole('slider', { name: 'Canvas Padding' })).toHaveValue('6.5');
        await sheet.getByRole('button', { name: 'Fill', exact: true }).tap();
        await expect(sheet.getByRole('slider', { name: 'Canvas Padding' })).toHaveValue('0');
        await sheet.getByTestId('close-inspector-btn').tap();
        await expect(frame).toBeInViewport({ ratio: 0.98 });
      }
    });
  }

  test('short clips keep their own hit area and wheel zoom follows slider bounds', async ({ page }) => {
    await openStudio(page);
    await page.keyboard.press('Home');
    for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('s');
    const first = page.getByTestId('timeline-clip-0');
    const next = page.getByTestId('timeline-clip-1');
    await expect(next).toBeVisible();
    const zoom = page.getByRole('slider', { name: 'Timeline horizontal zoom' });
    await zoom.press('Home');
    await expect(zoom).toHaveValue('20');
    const box = (await first.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual((await next.boundingBox())!.x + 0.1);
    await first.tap();
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'More timeline actions' }).tap();
    await page.getByText('Zoom in on selected clip', { exact: true }).tap();
    await expect.poll(async () => (await first.boundingBox())!.width).toBeGreaterThan(75);
    await expect(first).toBeInViewport();
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await page.setViewportSize({ width: 1366, height: 768 });
    await zoom.press('Home');
    await next.press('Enter');
    await expect(next).toHaveAttribute('aria-pressed', 'true');
    await first.dblclick();
    await expect.poll(async () => (await first.boundingBox())!.width).toBeGreaterThan(75);
    await zoom.press('End');
    await page.getByTestId('timeline-ruler').dispatchEvent('wheel', { deltaY: -100, ctrlKey: true });
    await expect(zoom).toHaveValue('360');
  });
});
