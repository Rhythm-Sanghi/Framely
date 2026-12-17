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
  const getDocBox = async () => {
    const b = await stage.boundingBox();
    const scrollY = await page.evaluate(() => window.scrollY);
    return b ? { width: b.width, height: b.height, x: b.x, docY: Math.round(b.y + scrollY) } : null;
  };
  const first = await getDocBox();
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
  expect(await getDocBox()).toEqual(first);
});

test('syncs cleanly at start, middle, end/ended state in both directions and survives rapid toggles without errors', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The reset media is verified in Chromium.');
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');

  const stage = page.getByTestId('hero-media-stage');
  const figure = page.locator('figure').filter({ has: stage });
  const raw = stage.locator('video[data-version=raw]');
  const finished = stage.locator('video[data-version=finished]');
  const rawButton = figure.getByRole('button', { name: 'Raw capture', exact: true });
  const finishButton = figure.getByRole('button', { name: 'Finished walkthrough', exact: true });

  // Start playback then pause to load both video streams
  await figure.getByRole('button', { name: 'Play finished walkthrough' }).click();
  await expect(figure.getByRole('button', { name: 'Pause finished walkthrough' })).toBeVisible();
  await figure.getByRole('button', { name: 'Pause finished walkthrough' }).click();

  const seek = figure.getByRole('slider', { name: 'Walkthrough position' });
  await expect(seek).toBeVisible();

  // 1. Toggle at beginning (Home) in both directions
  await seek.press('Home');
  await rawButton.click();
  await expect(rawButton).toHaveAttribute('aria-pressed', 'true');
  await finishButton.click();
  await expect(finishButton).toHaveAttribute('aria-pressed', 'true');
  await expect(figure.getByText(/matching frame could not load/i)).toHaveCount(0);

  // 2. Toggle near middle (~2.5s)
  await raw.evaluate((v) => { (v as HTMLVideoElement).currentTime = 2.5; });
  await finished.evaluate((v) => { (v as HTMLVideoElement).currentTime = 2.5; });
  await rawButton.click();
  await expect(rawButton).toHaveAttribute('aria-pressed', 'true');
  await finishButton.click();
  await expect(finishButton).toHaveAttribute('aria-pressed', 'true');
  await expect(figure.getByText(/matching frame could not load/i)).toHaveCount(0);

  // 3. Drive finished video all the way to actual ended state and toggle back and forth
  await finished.evaluate((v) => {
    const vid = v as HTMLVideoElement;
    vid.currentTime = Math.max(0, vid.duration - 0.12);
    return vid.play();
  });
  await expect(finished).toHaveJSProperty('ended', true, { timeout: 5_000 });
  await rawButton.click();
  await expect(rawButton).toHaveAttribute('aria-pressed', 'true');
  await finishButton.click();
  await expect(finishButton).toHaveAttribute('aria-pressed', 'true');
  await expect(figure.getByText(/matching frame could not load/i)).toHaveCount(0);

  // 4. Rapid repeated toggles while playing must not lock or show errors
  await seek.press('Home');
  await figure.getByRole('button', { name: 'Replay finished walkthrough' }).or(figure.getByRole('button', { name: 'Play finished walkthrough' })).click();
  await rawButton.click();
  await finishButton.click();
  await rawButton.click();
  await finishButton.click();
  await rawButton.click();
  await expect(rawButton).toHaveAttribute('aria-pressed', 'true');
  await expect(figure.getByText(/matching frame could not load/i)).toHaveCount(0);
  // Controls stay responsive after rapid sequence
  await finishButton.click();
  await expect(finishButton).toHaveAttribute('aria-pressed', 'true');
});
