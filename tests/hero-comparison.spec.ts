import { expect, test, type Locator } from '@playwright/test';

// Windows WebKit reports the scaled playback surface once rendering starts.
// Record the dimensions at metadata load, before the first resize.
async function captureIntrinsicSize(clip: Locator) {
  await clip.evaluate((v: HTMLVideoElement) => {
    v.addEventListener('loadedmetadata', () => {
      v.dataset.nativeSize = v.videoWidth + 'x' + v.videoHeight;
    }, { once: true });
  });
}

test.describe('Simulated media responses', () => {
  // A controlling worker can satisfy requests outside Playwright's route handlers.
  test.use({ serviceWorkers: 'block' });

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
    expect(requests.filter(url => /\/(feature-review-mobile|studio-edit)\.webp$/.test(url))).toEqual([
      new URL('/media/showcase/campaign/feature-review-mobile.webp', page.url()).href,
    ]);
    expect(requests.filter(url => url.endsWith('.mp4'))).toEqual([]);
    await hero.getByRole('button').click();
    await expect(hero.getByRole('status')).toHaveText('Video unavailable');
    await expect(hero.locator('img')).toBeVisible();
  });

  test('the preview seeks on static hosts without byte ranges and reuses its download', async ({ page }) => {
    let downloads = 0;
    await page.route('**/studio-edit.mp4', route => {
      downloads++;
      return route.fulfill({
        status: 200,
        contentType: 'video/mp4',
        path: 'public/media/showcase/campaign/studio-edit.mp4',
      });
    });
    await page.goto('/');
    const hero = page.locator('.flagship');
    await expect(hero.locator('img')).toHaveAttribute('src', '/media/showcase/campaign/studio-edit.webp');
    expect(downloads).toBe(0);
    const button = hero.getByRole('button');
    await button.press('Enter');
    await expect(button).toHaveAccessibleName(/^Pause /);
    await button.press('Space');
    await hero.getByRole('slider').press('End');
    const media = hero.locator('video');
    await expect.poll(() => media.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(14);
    await hero.getByRole('slider').press('Home');
    await button.press('Enter');
    await expect(button).toHaveAccessibleName(/^Pause /);
    expect(downloads).toBe(1);
  });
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
      v.loop && v.muted && v.hasAttribute('playsinline') && (v.playsInline ?? true) && v.videoWidth > 0)).toBe(true);
    await button.press('Space');
    await expect(video).toHaveJSProperty('paused', true);
    await expect(button).toHaveAccessibleName(/^(Play|Watch the edit) /);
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

test('homepage follows system changes until a keyboard choice, then remembers both modes', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const home = page.locator('.home-page');
  await expect(home).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(home).toHaveAttribute('data-theme', 'dark');
  for (const theme of ['light', 'dark'] as const) {
    const toggle = page.getByRole('button', { name: 'Switch to ' + theme + ' mode' });
    await toggle.press('Enter');
    await page.emulateMedia({ colorScheme: theme === 'light' ? 'dark' : 'light' });
    await page.reload();
    await expect(home).toHaveAttribute('data-theme', theme);
  }
});

test('hero stays in reach and seeking works with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const play = page.getByRole('button', { name: /Watch the edit/ });
  for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1280, 600], [1440, 950]]) {
    await page.setViewportSize({ width, height });
    await expect(play).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.head-actions .record-action')).toBeInViewport({ ratio: 1 });
    const viewport = await page.evaluate(() => ({
      width: innerWidth,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }));
    expect(viewport).toEqual({ width, overflow: 0 });
  }
  const clip = page.locator('.flagship video');
  await captureIntrinsicSize(clip);
  await play.press('Enter');
  await expect(clip).toHaveJSProperty('duration', 15);
  await expect(clip).toHaveAttribute('data-native-size', '1280x720');
  await expect(page.locator('.flagship a')).toHaveAttribute('href', '/media/showcase/campaign/studio-edit.mp4');
  const pause = page.locator('.flagship button');
  await expect(pause).toHaveAccessibleName(/^Pause /);
  await pause.press('Space');
  await page.keyboard.press('Tab');
  const seek = page.getByRole('slider', { name: 'Seek preview' });
  await expect(seek).toBeFocused();
  await seek.press('End');
  await expect.poll(() => page.locator('.flagship video').evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(1);
});

test('the hero retries over HTTP if a browser cannot decode local MP4 URLs', async ({ page }) => {
  await page.addInitScript(() => {
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = source => create(source instanceof Blob && source.type === 'video/mp4'
      ? new Blob(['unreadable'], { type: 'video/mp4' })
      : source);
  });
  await page.goto('/');
  const hero = page.locator('.flagship');
  const button = hero.getByRole('button');
  const clip = hero.locator('video');
  await captureIntrinsicSize(clip);
  await button.press('Enter');
  await expect(button).toHaveAccessibleName(/^Pause /);
  await expect(clip).toHaveAttribute('src', '/media/showcase/campaign/studio-edit.mp4');
  await expect(clip).toHaveAttribute('data-native-size', '1280x720');
  await button.press('Space');
  await hero.getByRole('slider').press('End');
  await expect.poll(() => clip.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(14);
  await button.press('Enter');
  await expect(button).toHaveAccessibleName(/^Pause /);
  await expect(clip).toHaveAttribute('src', '/media/showcase/campaign/studio-edit.mp4');
});

test('the showcase continues across the loop boundary and respects a paused rewind', async ({ page }) => {
  await page.goto('/');
  const hero = page.locator('.flagship');
  const button = hero.getByRole('button');
  const clip = hero.locator('video');
  const seek = hero.getByRole('slider');
  await button.press('Enter');
  await expect(button).toHaveAccessibleName(/^Pause /);
  await button.press('Space');
  await seek.fill('14.1');
  await expect.poll(() => clip.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(14);
  await button.press('Enter');
  await expect.poll(() => clip.evaluate((v: HTMLVideoElement) =>
    !v.paused && v.currentTime > 0.25 && v.currentTime < 5), { timeout: 7000 }).toBe(true);
  await button.press('Space');
  await seek.press('End');
  await expect.poll(() => clip.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(14);
  await seek.press('Home');
  await expect.poll(() => clip.evaluate((v: HTMLVideoElement) => !v.seeking && v.currentTime < 0.1)).toBe(true);
  await expect(clip).toHaveJSProperty('paused', true);
  await expect(button).toHaveAccessibleName(/^Watch the edit /);
});
