import { expect, test } from '@playwright/test';

import { clickMenu, startApp } from './support/app';
import { ask, openPattern, openSavedConversation } from './support/drawing';

test('compares twenty proposals, chooses, applies, undoes and reopens the saved conversation', async () => {
  const desktop = await startApp();
  const { page, app } = desktop;
  try {
    await openPattern(desktop);
    await ask(page, '카라가 처져요. 카라는 목둘레와 똑같이, 수정안 20개 제안해 주세요');
    await page.getByRole('button', { name: /카라 달림선 길이 불일치로 인한 울음/ }).click();
    const panel = page.getByRole('complementary', { name: '도우미' });
    const compare = page.getByRole('button', { name: '모두 비교' });
    const dialog = page.getByRole('dialog', { name: '해결안 비교' });
    const cards = dialog.getByRole('button', { name: /^해결안 \d+/ });
    await expect(panel.getByText('1 / 20', { exact: true })).toBeVisible();
    await compare.click();
    await expect(cards).toHaveCount(20);
    await expect(dialog.getByRole('heading', { name: /10개 조정량/ })).toBeVisible();
    await expect(dialog.getByRole('heading', { name: /9개 조정량/ })).toBeVisible();
    await expect(cards.first()).toBeFocused();
    await expect(cards.first().locator('svg')).not.toHaveCount(0);
    // Off-screen drawings are mounted as they approach the visible scroll region.
    await expect(cards.last().locator('svg')).toHaveCount(0);
    await cards.last().scrollIntoViewIfNeeded();
    await expect(cards.last().locator('svg')).not.toHaveCount(0);
    await cards.last().focus();
    await page.keyboard.press('ArrowLeft');
    await expect(cards.nth(18)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(panel.getByText('19 / 20', { exact: true })).toBeVisible();
    await compare.click();
    await expect(cards.nth(18)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(compare).toBeFocused();
    await expect(dialog).toHaveCount(0);
    await page.getByRole('button', { name: '적용하기' }).click();
    await expect(page.getByText('패턴 적용 완료')).toBeVisible();
    await clickMenu(app, '실행 취소');
    await expect(panel.getByText('19 / 20', { exact: true })).toBeVisible();
    await compare.click();
    await dialog.getByRole('button', { name: '비교 닫기' }).click();
    await page.getByRole('button', { name: '새 대화' }).click();
    await openSavedConversation(page, /카라 처짐 진단/);
    await compare.click();
    await expect(cards).toHaveCount(20);
    await expect(cards.nth(18)).toBeFocused();
  } finally {
    await app.close();
  }
});
