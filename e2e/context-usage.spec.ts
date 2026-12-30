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

test('shows reported context usage beside the send button, reveals details on hover/focus, and clears on new chat', async ({ desktop }) => {
  const { page } = desktop;
  await openPattern(desktop);
  const gauge = page.getByRole('button', { name: /컨텍스트/ });
  await expect(gauge).toHaveCount(0);

  await ask(page, '카라가 처져요');
  await expect(page.getByRole('list', { name: '진단 항목', exact: true })).toBeVisible();
  await expect(gauge).toBeVisible();
  await expect(gauge).toHaveText('컨텍스트 5%');

  // Gauge and send button sit on the same row without wrapping.
  const layout = await page.evaluate(() => {
    const g = document.querySelector('[data-context-gauge]')!.getBoundingClientRect();
    const s = document.querySelector('[aria-label="보내기"]')!.getBoundingClientRect();
    return {
      gaugeHeight: g.height,
      verticalDelta: Math.abs((g.top + g.bottom - s.top - s.bottom) / 2),
      gap: s.left - g.right,
    };
  });
  expect(layout.gaugeHeight).toBeLessThanOrEqual(28);
  expect(layout.verticalDelta).toBeLessThanOrEqual(4);
  expect(layout.gap).toBeGreaterThanOrEqual(0);

  // The tooltip stays only while the pointer is on the gauge. A window that another parallel test opens can
  // send the gauge a leave event, so the pointer is moved away and back until one hover shows everything.
  const tooltip = page.getByRole('tooltip');
  await expect(async () => {
    await page.mouse.move(0, 0);
    await gauge.hover();
    for (const text of ['마지막 답변에 사용한 양', 'gpt-6.2-sol', '12,920 토큰', '258,400 토큰']) {
      await expect(tooltip).toContainText(text, { timeout: 1000 });
    }
  }).toPass({ timeout: 15_000 });

  await page.getByRole('button', { name: '새 대화' }).click();
  await expect(gauge).toHaveCount(0);
});
