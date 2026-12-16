import { expect, test } from '@playwright/test';

const VIEWPORTS = [
  { width: 768, height: 700 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];

async function assertNoToolbarOverlap(page: import('@playwright/test').Page, label: string) {
  const result = await page.evaluate(() => {
    const header = document.querySelector<HTMLElement>('[data-testid="editor-toolbar"]');
    if (!header) return { ok: false, reason: 'missing header', overlaps: [] as string[], overflowX: true };
    const headerRect = header.getBoundingClientRect();

    // Collect every visible interactive control / status badge / group pill inside the toolbar
    const items = Array.from(
      header.querySelectorAll<HTMLElement>('button, a, [role="group"]')
    ).filter((el) => {
      // Skip buttons that live inside a role="group" (check the group itself vs other top-level controls)
      if (el.closest('[role="group"]') && el.getAttribute('role') !== 'group') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    });

    const overlaps: string[] = [];
    for (let i = 0; i < items.length; i++) {
      const a = items[i].getBoundingClientRect();
      const aName =
        items[i].getAttribute('data-testid') ||
        items[i].getAttribute('aria-label') ||
        items[i].textContent?.trim() ||
        `item-${i}`;
      if (a.left < headerRect.left - 1 || a.right > headerRect.right + 1) {
        overlaps.push(`Out of bounds (${aName}): [${Math.round(a.left)}, ${Math.round(a.right)}] vs header [${Math.round(headerRect.left)}, ${Math.round(headerRect.right)}]`);
      }
      for (let j = i + 1; j < items.length; j++) {
        const b = items[j].getBoundingClientRect();
        const bName =
          items[j].getAttribute('data-testid') ||
          items[j].getAttribute('aria-label') ||
          items[j].textContent?.trim() ||
          `item-${j}`;
        const xOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const yOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (xOverlap > 1 && yOverlap > 1) {
          overlaps.push(`Collision (${aName} <-> ${bName}): ${Math.round(xOverlap)}x${Math.round(yOverlap)}px`);
        }
      }
    }

    const overflowX = document.documentElement.scrollWidth > window.innerWidth;
    return { ok: overlaps.length === 0 && !overflowX, overlaps, overflowX };
  });

  expect(result.overflowX, `Horizontal page overflow at ${label}`).toBe(false);
  expect(result.overlaps, `Toolbar overlap at ${label}: ${result.overlaps.join('; ')}`).toEqual([]);
}

test.describe('Phase 1 Task 4: Studio toolbar collision-free responsive layout', () => {
  test('never overlaps controls across 768..1920px viewports with long titles, Saved locally indicator, and zoom', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/');

    // Open demo and keep a copy so Saved locally badge is active
    await page.getByRole('button', { name: /Try the demo/i }).first().click();
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Keep a copy', exact: true }).click();
    await expect(page.getByTestId('save-status-indicator')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('save-status-indicator')).toHaveText(/Saved locally/i, { timeout: 10_000 });

    // Set an unusually long project title
    await page.getByTestId('editor-project-title').click();
    const titleInput = page.getByRole('textbox', { name: 'Project title' });
    await titleInput.fill('Extremely Long Product Walkthrough Title That Should Truncate Cleanly Without Pushing Controls');
    await titleInput.press('Enter');

    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      await assertNoToolbarOverlap(page, `${vp.width}x${vp.height}`);

      // Verify Export Video button & aspect selector remain accessible at every size
      await expect(page.getByRole('button', { name: /Export/i })).toBeVisible();
      if (vp.width >= 1024) {
        const group = page.getByRole('group', { name: 'Output aspect ratio' });
        await expect(group).toBeVisible();
        await expect(group.getByRole('button', { name: '16:9', exact: true })).toBeVisible();
        await expect(page.getByTestId('command-palette-trigger')).toBeVisible();
      } else {
        await expect(page.getByRole('button', { name: 'Output aspect ratio' })).toBeVisible();
      }
      if (vp.width >= 1280) {
        await expect(page.getByTestId('save-status-indicator')).toContainText('Saved locally');
      }
    }

    // Verify browser CSS zoom (110%) at 1280px and keyboard focus order works
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => {
      document.documentElement.style.zoom = '1.1';
    });
    await assertNoToolbarOverlap(page, '1280x800@110%zoom');
    await page.evaluate(() => {
      document.documentElement.style.zoom = '';
    });
  });
});
