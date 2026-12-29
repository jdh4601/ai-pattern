import { readFile } from 'node:fs/promises';

import { expect, test } from '@playwright/test';

import { startApp } from './support/app';
import { openPattern } from './support/drawing';

test('the answer appears while it is written and can be cancelled', async () => {
  const desktop = await startApp();
  const { app, page, logPath } = desktop;
  const input = page.getByRole('complementary', { name: '도우미' }).getByRole('textbox');
  const writing = page.getByRole('article', { name: '작성 중인 답변' });
  try {
    await openPattern(desktop);
    await input.fill('카라가 처져요. 천천히 설명해 주세요');
    await input.press('Enter');
    await expect(writing).toContainText('현재 목둘레가 카라 길이보다');
    await expect(page.getByRole('status').filter({ hasText: '답변을 쓰는 중' })).toBeVisible();
    await expect(page.getByRole('button', { name: /달림선/ })).toBeHidden();
    await page.getByRole('button', { name: '취소' }).click();
    await expect(writing).toBeHidden();
    await expect(input).toHaveValue('카라가 처져요. 천천히 설명해 주세요');

    await input.press('Enter');
    await expect(writing).toContainText('현재 목둘레가 카라 길이보다');
    await expect(page.getByRole('button', { name: /달림선/ })).toBeVisible({ timeout: 20_000 });
    await expect(writing).toBeHidden();
    const requests = (await readFile(logPath, 'utf8')).trim().split('\n');
    for (const request of requests) expect(request).toContain('"way":"app-server"');
  } finally {
    await app.close();
  }
});
