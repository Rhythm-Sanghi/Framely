import { expect, test } from '@playwright/test';

test('homepage poster stays visible on slow mobile with reduced motion and failed playback', async ({ page, browserName }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  if (browserName === 'chromium') {
    const session = await page.context().newCDPSession(page);
    await session.send('Network.enable');
    await session.send('Network.emulateNetworkConditions', {
      offline: false, latency: 150, downloadThroughput: 180_000, uploadThroughput: 80_000,
    });
  }
  const requests: string[] = [];
  page.on('request', request => requests.push(request.url()));
  await page.route('**/*.mp4', route => route.abort());
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const hero = page.locator('.flagship');
  const box = await hero.boundingBox();
  await hero.locator('img').evaluate((img: HTMLImageElement) => img.decode());
  expect(await hero.boundingBox()).toEqual(box);
  expect(requests.some(url => url.endsWith('studio-review-phone.webp'))).toBe(true);
  expect(requests.filter(url => url.endsWith('.mp4'))).toEqual([]);
  await hero.getByRole('button').click();
  await expect(hero.getByRole('status')).toHaveText('Video unavailable');
  await expect(hero.locator('img')).toBeVisible();
});

test('showcase controls play and pause real muted inline clips with the keyboard', async ({ page }) => {
  await page.goto('/');
  const frames = page.locator('.product-frame');
  await expect(frames).toHaveCount(5);
  for (const frame of await frames.all()) {
    const button = frame.getByRole('button');
    const video = frame.locator('video');
    await button.press('Enter');
    await expect(button).toHaveAccessibleName(/^Pause /);
    expect(await video.evaluate((v: HTMLVideoElement) =>
      v.loop && v.muted && v.playsInline && v.videoWidth > 0)).toBe(true);
    await button.press('Space');
    await expect(video).toHaveJSProperty('paused', true);
    await expect(button).toHaveAccessibleName(/^Play /);
  }
});

test('homepage entry points and setup keep capture opt-in', async ({ page }) => {
  const calls: string[] = [];
  await page.exposeFunction('recordRequest', (key: string) => calls.push(key));
  await page.addInitScript(() => {
    for (const key of ['getUserMedia', 'getDisplayMedia'] as const) {
      if (navigator.mediaDevices?.[key]) navigator.mediaDevices[key] = async () => {
        await (window as Window & { recordRequest: (name: string) => Promise<void> }).recordRequest(key);
        throw new DOMException('Permission denied', 'NotAllowedError');
      };
    }
  });
  await page.goto('/');
  const footer = page.getByRole('contentinfo');
  await expect(footer.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy/');
  await expect(footer.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', /\/blob\/main\/LICENSE$/);
  await expect(footer.getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', 'https://github.com/Rhythm-Sanghi/Framely');
  if (await page.evaluate(() => Boolean(navigator.mediaDevices?.getDisplayMedia && window.MediaRecorder))) {
    for (const action of [page.getByRole('button', { name: 'Start recording' }), page.getByRole('link', { name: 'Start recording' })]) {
      await action.click();
      await expect(page.getByTestId('capture-mode-screen')).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(calls).toEqual([]);
      await page.getByRole('button', { name: /Back/ }).first().click();
    }
  }
  expect(calls).toEqual([]);
});
