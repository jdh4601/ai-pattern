import { expect, test as base } from '@playwright/test';

import { startApp, type RunningApp } from './support/app';
import { ask, openPattern } from './support/drawing';

const test = base.extend<{ desktop: RunningApp }>({
  desktop: async ({}, use) => {
    const desktop = await startApp();
    try {
      await use(desktop);
    } finally {
      await desktop.app.close();
    }
  },
});

test('shows and navigates all 10 proposals from Codex without truncating to 3', async ({ desktop }) => {
  const { page } = desktop;
  await openPattern(desktop);
  await ask(page, '카라가 처져요. 카라는 목둘레와 똑같이, 수정안 10개 제안해 주세요');
  await page.getByRole('button', { name: /카라 달림선 길이 불일치로 인한 울음/ }).click();

  const panel = page.getByRole('complementary', { name: '도우미' });
  const prev = page.getByRole('button', { name: '이전 해결안', exact: true });
  const next = page.getByRole('button', { name: '다음 해결안', exact: true });
  await expect(panel.getByText('1 / 10', { exact: true })).toBeVisible();
  await expect(prev).toBeDisabled();
  await expect(next).toBeEnabled();

  await next.click();
  await next.click();
  await expect(panel.getByText('3 / 10', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '앞목 중심 3mm 올리고 카라 연동' })).toBeVisible();

  // Counter stays on a single line between the pager buttons.
  const counterBox = await panel.getByText('3 / 10', { exact: true }).boundingBox();
  expect(counterBox).not.toBeNull();
  expect(counterBox!.height).toBeLessThanOrEqual(28);

  for (let i = 3; i < 10; i++) await next.click();
  await expect(panel.getByText('10 / 10', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '옆목너비 5mm 줄여 목둘레 축소' })).toBeVisible();
  await expect(next).toBeDisabled();

  await prev.click();
  await expect(panel.getByText('9 / 10', { exact: true })).toBeVisible();
  await expect(next).toBeEnabled();
});
