import { expect, test } from '@playwright/test';

test('hero switches on the same frame while paused and keeps playing through a switch', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The reset media is verified in Chromium.');
  const mp4: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/reset/') && request.url().endsWith('.mp4')) mp4.push(request.url());
  });
  await page.goto('/');
  const stage = page.getByTestId('hero-media-stage');
  const figure = page.locator('figure').filter({ has: stage });
  const raw = stage.locator('video[data-version=raw]');
  const finished = stage.locator('video[data-version=finished]');
  const rawButton = figure.getByRole('button', { name: 'Raw capture', exact: true });
  const finishButton = figure.getByRole('button', { name: 'Finished walkthrough', exact: true });
  const times = () => stage.locator('video').evaluateAll((items) => items.map((item) => (item as HTMLVideoElement).currentTime));
  await expect(figure.getByRole('button', { name: 'Play finished walkthrough' })).toBeVisible();
  expect(mp4).toEqual([]);
  const box = await stage.boundingBox();

  await figure.getByRole('button', { name: 'Play finished walkthrough' }).press('Enter');
  await figure.getByRole('button', { name: 'Pause finished walkthrough' }).press('Enter');
  const seek = figure.getByRole('slider', { name: 'Walkthrough position' });
  await seek.press('End');
  await seek.press('ArrowLeft');
  await rawButton.press('Enter');
  await expect(rawButton).toHaveAttribute('aria-pressed', 'true');
  // The two crops put the pointer in different places. Swap without blending them.
  expect(await raw.locator('..').evaluate((element) => parseFloat(getComputedStyle(element).transitionDuration)))
    .toBeLessThan(.001);
  await expect.poll(async () => {
    const [a, b] = await times();
    return Math.abs(a - b);
  }).toBeLessThanOrEqual(.05);
  await expect(raw).toHaveJSProperty('paused', true);
  expect(await raw.evaluate((video) => (video as HTMLVideoElement).currentTime)).toBeGreaterThan(5.4);
  expect(await stage.boundingBox()).toEqual(box);

  await seek.press('Home');
  await expect.poll(async () => raw.evaluate((video) => (video as HTMLVideoElement).currentTime)).toBeLessThan(.06);
  await figure.getByRole('button', { name: 'Play raw capture' }).press('Enter');
  await expect.poll(async () => raw.evaluate((video) => (video as HTMLVideoElement).currentTime)).toBeGreaterThan(.65);
  const before = await raw.evaluate((video) => (video as HTMLVideoElement).currentTime);
  await finishButton.press('Enter');
  await expect(finishButton).toHaveAttribute('aria-pressed', 'true');
  await expect(figure.getByRole('button', { name: 'Pause finished walkthrough' })).toBeVisible();
  expect(await finished.evaluate((video) => (video as HTMLVideoElement).currentTime)).toBeGreaterThanOrEqual(before - .05);
  await expect(finished).toHaveJSProperty('paused', false);
  expect(mp4).toHaveLength(2);
});

test('phone selects a dedicated portrait pair and swaps immediately under reduced motion', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The reset media is verified in Chromium.');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const stage = page.getByTestId('hero-media-stage');
  const figure = page.locator('figure').filter({ has: stage });
  const first = await stage.boundingBox();
  const raw = stage.locator('video[data-version=raw]');
  const rawLayer = raw.locator('..');
  const rawButton = figure.getByRole('button', { name: 'Raw capture', exact: true });
  await rawButton.press('Enter');
  await expect(rawButton).toHaveAttribute('aria-pressed', 'true');
  expect(await rawLayer.evaluate((element) => parseFloat(getComputedStyle(element).transitionDuration)))
    .toBeLessThan(.001);
  await figure.getByRole('button', { name: 'Play raw capture' }).press('Enter');
  await expect(figure.getByRole('button', { name: 'Pause raw capture' })).toBeVisible();
  await expect(raw).toHaveJSProperty('videoWidth', 1080);
  await expect(raw).toHaveJSProperty('videoHeight', 1920);
  expect(await stage.boundingBox()).toEqual(first);
});
