import { _electron as electron, expect, test } from '@playwright/test';

test('opens a sandboxed window that asks for a pattern', async () => {
  const app = await electron.launch({ args: ['.'] });
  try {
    const page = await app.firstWindow();
    await expect(page.getByRole('heading', { name: '패턴을 열어 주세요' })).toBeVisible();
    expect(await page.evaluate(() => typeof (globalThis as { require?: unknown }).require)).toBe('undefined');
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.fonts.check('600 19px "Gothic A1"', '패턴'))).toBe(true);
    await page.screenshot({ path: 'test-results/launch.png' });
  } finally {
    await app.close();
  }
});
