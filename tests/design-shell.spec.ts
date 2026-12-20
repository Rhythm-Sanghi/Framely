import { test, expect } from '@playwright/test';

for (const theme of ['light', 'dark'] as const) {
  test(`footer links and keyboard controls in ${theme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto('/');
    const footer = page.getByRole('contentinfo');
    const resources = footer.getByRole('button', { name: 'Resources' });
    const links = footer.getByRole('navigation', { name: 'Resources' });
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 740 });
      await resources.press('Enter');
      await expect(links).toBeVisible();
      await expect(resources).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Tab');
      await expect(links.getByRole('link').first()).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.keyboard.press('Escape');
      await expect(resources).toBeFocused();
      await expect(links).toBeHidden();
    }
    await resources.click();
    const destinations = await links.locator('a').evaluateAll(nodes => nodes.map(a => a.getAttribute('href')!));
    for (const path of destinations.filter(href => href.startsWith('/'))) {
      expect((await page.request.get(path)).ok(), path).toBe(true);
    }
    await links.getByRole('link', { name: 'Features' }).click();
    await expect(page).toHaveURL(/#features$/);
    const tools = footer.getByRole('button', { name: /Studio tools/ });
    await tools.press('Enter');
    await expect(page.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(tools).toBeFocused();
    await tools.press('Enter');
    await page.getByRole('menuitem', { name: 'Tools & workflow guide' }).click();
    await expect(page).toHaveURL(/\/tools\/$/);
  });

  test(`saved ${theme} mode carries into the demo, inspector, timeline and Export`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme === 'light' ? 'dark' : 'light' });
    await page.goto('/');
    await page.getByRole('button', { name: 'Switch to ' + theme + ' mode' }).click();
    await page.reload();
    await page.getByRole('button', { name: 'Try the demo' }).click();
    await expect(page.locator('.studio-shell')).toHaveAttribute('data-theme', theme);
    const canvas = page.locator('canvas[data-media-ready=true]');
    await expect(canvas).toBeVisible();
    for (const [width, height] of [[1440, 950], [1280, 660], [740, 860]]) {
      await page.setViewportSize({ width, height });
      await expect(canvas).toBeInViewport();
      if (width === 1280) {
        const frame = page.getByTestId('preview-stage-frame');
        await expect.poll(async () => (await frame.boundingBox())!.height).toBeGreaterThan(270);
        const heightBefore = (await frame.boundingBox())!.height;
        const resize = page.getByTestId('timeline-resize-handle');
        const before = Number(await resize.getAttribute('aria-valuenow'));
        await resize.press('ArrowUp');
        await expect(resize).toHaveAttribute('aria-valuenow', String(before + 12));
        await expect.poll(async () => (await frame.boundingBox())!.height).toBeLessThan(heightBefore);
        await resize.press('ArrowDown');
        await expect(resize).toHaveAttribute('aria-valuenow', String(before));
        await expect.poll(async () => (await frame.boundingBox())!.height).toBe(heightBefore);
      }
      const ruler = page.getByTestId('timeline-ruler');
      const head = page.getByTestId('timeline-playhead');
      await expect(ruler).toBeVisible();
      await ruler.click({ position: { x: 48, y: 10 } });
      const start = (await head.boundingBox())!.x;
      await ruler.click({ position: { x: 192, y: 10 } });
      await expect.poll(async () => (await head.boundingBox())!.x).toBeGreaterThan(start + 70);
      await page.getByTestId('inspector-tab-frame').click();
      await expect(page.getByTestId('inspector-sidebar').getByText('Framing & Crop')).toBeVisible();
      if (width < 768) await page.getByTestId('close-inspector-btn').click();
      else await page.getByTestId('inspector-tab-background').click();
      await page.getByRole('button', { name: 'Export Video' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(canvas).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    await page.getByTitle('Back to Projects').click();
    await expect(page.locator('.home-page')).toHaveAttribute('data-theme', theme);
  });
}
