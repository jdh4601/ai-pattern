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

test('shows how full the context is as a pie beside the send button and clears it on new chat', async ({ desktop }) => {
  const { page } = desktop;
  await openPattern(desktop);
  const gauge = page.getByRole('img', { name: /대화 용량/ });
  await expect(gauge).toHaveCount(0);

  await ask(page, '카라가 처져요');
  await expect(page.getByRole('list', { name: '진단 항목', exact: true })).toBeVisible();
  await expect(gauge).toBeVisible();
  await expect(gauge).toHaveAccessibleName('대화 용량 5% 사용');
  await expect(gauge).toHaveText('');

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

  await page.getByRole('button', { name: '새 대화' }).click();
  await expect(gauge).toHaveCount(0);
});
