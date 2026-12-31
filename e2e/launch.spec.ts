import { _electron as electron, expect, test } from '@playwright/test';

test('opens a sandboxed window directly on an empty grid workspace', async () => {
  const app = await electron.launch({ args: ['.'] });
  try {
    const page = await app.firstWindow();
    await expect(page.getByRole('img', { name: '패턴 도면' })).toBeVisible();
    await expect(page.locator('[data-part="grid"]')).toBeVisible();
    const start = page.getByRole('region', { name: '시작 화면' });
    await expect(start).toBeVisible();
    await expect(start.getByRole('button', { name: /DXF 열기/ })).toContainText('⌘O');
    await expect(start.getByRole('button', { name: /원형으로 시작/ })).toBeVisible();
    expect(await page.evaluate(() => typeof (globalThis as { require?: unknown }).require)).toBe('undefined');
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.fonts.check('600 13px "Gothic A1"', '도면'))).toBe(true);
    await page.screenshot({ path: 'test-results/launch.png' });
  } finally {
    await app.close();
  }
});
