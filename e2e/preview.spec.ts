import { expect, test, type Locator } from '@playwright/test';

import { startApp } from './support/app';
import { ask, drawing, openPattern } from './support/drawing';

const pathList = (locator: Locator): Promise<string[]> =>
  locator.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('d') ?? ''));

test('overlays only changed parts in orange before apply and switches to normal style after apply', async () => {
  const desktop = await startApp();
  const { app, page } = desktop;
  try {
    await openPattern(desktop);
    const canvas = drawing(page);
    const baseOutlines = canvas.locator('[data-part="pattern-layer"] [data-part="outline"]');
    const overlay = canvas.locator('[data-part="preview-overlay"]');
    const orangeEdges = overlay.locator('[data-part="preview-after-edge"]');
    const stage = canvas.locator('[data-part="viewport-stage"]');

    const originalOutlines = await pathList(baseOutlines);
    expect(originalOutlines.length).toBeGreaterThan(0);
    await expect(overlay).toHaveCount(0);

    const panel = page.getByRole('complementary', { name: '도우미' });
    await ask(page, '카라가 처져요');
    await page.getByRole('button', { name: /달림선/ }).click();
    await expect(panel.getByText('1 / 3')).toBeVisible();
    await expect(page.getByText('주황색 선이 수정될 모양입니다. 적용을 누르면 바뀝니다')).toBeVisible();

    expect(await pathList(baseOutlines)).toEqual(originalOutlines);
    expect(await overlay.locator('[data-part="preview-before-edge"]').count()).toBeGreaterThan(0);
    const firstOverlay = await pathList(orangeEdges);
    expect(firstOverlay.length).toBeGreaterThan(0);

    await page.getByRole('button', { name: '다음 해결안' }).click();
    await expect(panel.getByText('2 / 3')).toBeVisible();
    expect(await pathList(baseOutlines)).toEqual(originalOutlines);
    expect(await pathList(orangeEdges)).not.toEqual(firstOverlay);

    await page.getByRole('group', { name: '선택한 해결안' }).getByRole('button', { name: '취소' }).click();
    await expect(overlay).toHaveCount(0);
    expect(await pathList(baseOutlines)).toEqual(originalOutlines);

    await page.getByRole('button', { name: /달림선/ }).click();
    await expect(panel.getByText('1 / 3')).toBeVisible();
    const transformBeforeApply = await stage.getAttribute('transform');

    await page.getByRole('group', { name: '선택한 해결안' }).getByRole('button', { name: '적용' }).click();
    await expect(overlay).toHaveCount(0);
    await expect(page.getByText('변경한 패턴이 적용되었습니다')).toBeVisible();
    expect(await pathList(baseOutlines)).not.toEqual(originalOutlines);
    expect(await stage.getAttribute('transform')).toBe(transformBeforeApply);
  } finally {
    await app.close();
  }
});
