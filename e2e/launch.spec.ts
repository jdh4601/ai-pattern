import { _electron as electron, expect, test } from '@playwright/test';

test('opens a sandboxed window directly on an empty grid workspace', async () => {
  const app = await electron.launch({ args: ['.'] });
  try {
    const page = await app.firstWindow();
    await expect(page.getByRole('img', { name: '패턴 도면' })).toBeVisible();
    await expect(page.locator('[data-part="grid"]')).toBeVisible();
    await expect(page.getByRole('button', { name: 'DXF 열기' })).toHaveCount(0);
    expect(await page.evaluate(() => typeof (globalThis as { require?: unknown }).require)).toBe('undefined');
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.fonts.check('600 13px "Gothic A1"', '도면'))).toBe(true);
    await page.screenshot({ path: 'test-results/launch.png' });
  } finally {
    await app.close();
  }
});
