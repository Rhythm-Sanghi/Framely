import { expect, test } from '@playwright/test';

for (const theme of ['light', 'dark'] as const) {
  test('command palette focus, selection and compact layout in ' + theme, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto('/');
    await page.getByRole('button', { name: 'Try the demo' }).first().click();
    const launch = page.getByRole('button', { name: 'Open Command Palette' });
    await launch.focus();
    await launch.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Command Palette' });
    const input = dialog.getByRole('combobox', { name: 'Search commands' });
    const close = dialog.getByRole('button', { name: 'Close command palette' });
    await expect(input).toBeFocused();
    await expect(page.getByTestId('command-palette-overlay')).toHaveAttribute('data-theme', theme);
    await input.press('Shift+Tab');
    await expect(close).toBeFocused();
    await close.press('Tab');
    await expect(input).toBeFocused();
    for (const [width, height] of [[1440, 900], [390, 844], [320, 640], [740, 320]]) {
      await page.setViewportSize({ width, height });
      await expect(dialog).toBeInViewport({ ratio: 0.99 });
      for (const key of ['End', 'ArrowDown', 'ArrowUp', 'Home']) {
        await input.press(key);
        const selected = dialog.getByRole('option', { selected: true });
        const options = dialog.getByRole('option');
        const target = key === 'End' || key === 'ArrowUp' ? options.last() : options.first();
        await expect(target).toHaveAttribute('aria-selected', 'true');
        await expect(selected).toBeInViewport({ ratio: 0.98 });
        expect(await input.getAttribute('aria-activedescendant')).toBe(await selected.getAttribute('id'));
      }
      expect(await dialog.locator('[role=option] span:first-child').evaluateAll(nodes =>
        nodes.length > 0 && nodes.every(node => node.scrollWidth <= node.clientWidth + 1)
      )).toBe(true);
    }
    await input.fill('zzzzzz');
    await expect(dialog.getByRole('status')).toContainText('No matching commands');
    await input.fill('Freeze');
    await expect(dialog.getByRole('option', { selected: true })).toContainText('Freeze');
    await input.press('Tab');
    await close.press('Escape');
    await expect(dialog).toBeHidden();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.keyboard.press('Control+k');
    await expect(input).toBeFocused();
    await close.click();
    await expect(dialog).toBeHidden();
    await launch.focus();
    await launch.press('Enter');
    await expect(input).toBeFocused();
    await input.press('Escape');
    await expect(launch).toBeFocused();
  });
}
