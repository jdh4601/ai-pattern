import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { seamEngine } from '../src/core';
import { openConfirmed, templateText } from '../src/core/testing-templates';
import { answerOpenDialog, clickMenu, startApp, type RunningApp } from './support/app';
import { drawing } from './support/drawing';

async function importTee({ app, page, folder }: RunningApp) {
  const path = join(folder, 'MEN_CLASSIC_TEE.DXF');
  await writeFile(path, templateText('MEN_CLASSIC_TEE.DXF'), 'latin1');
  await answerOpenDialog(app, path);
  await clickMenu(app, 'DXF 가져오기');
  await expect(drawing(page).locator('[data-part="edge"]').first()).toBeVisible();
  const skip = page.getByRole('button', { name: '지정하지 않고 질문하기' });
  if (await skip.isVisible()) await skip.click();
}

test('확인한 봉제선 짝은 앱을 다시 시작해도 남고, 저장 파일이 깨지면 다시 묻는다', async () => {
  const first = await startApp();
  const ask2 = (page: Page) => page.getByRole('button', { name: '봉제선 확인 2개' });
  const ask1 = (page: Page) => page.getByRole('button', { name: '봉제선 확인 1개' });
  try {
    await importTee(first);
    await ask2(first.page).click();
    const box = first.page.getByRole('dialog', { name: '봉제선 짝 확인' });
    await box.getByRole('radio', { name: /TEEFR \+ REGULAR TEEBK .*TEESL1/ }).check();
    await box.getByRole('button', { name: '이 짝으로 확인' }).click();
    await expect(ask1(first.page)).toBeVisible();
  } finally {
    await first.app.close();
  }

  const second = await startApp(first.folder);
  try {
    await importTee(second);
    await expect(ask1(second.page)).toBeVisible();
  } finally {
    await second.app.close();
  }

  const notes = join(first.folder, 'profile', 'file-notes');
  const saved = (await readdir(notes)).filter((name) => name.endsWith('.json'));
  expect(saved.length).toBeGreaterThan(0);
  await Promise.all(saved.map((name) => writeFile(join(notes, name), '{"version":1,"seamPairs":[')));
  const third = await startApp(first.folder);
  try {
    await importTee(third);
    await expect(ask2(third.page)).toBeVisible();
  } finally {
    await third.app.close();
  }
});

/** Selects the middle of a real outline edge, zooming out if another panel covers it. */
async function selectEdge(page: Page, pieceId: string, edgeId: string, adds: boolean) {
  const line = drawing(page).locator(`[data-part="edge"][data-piece-id="${pieceId}"][data-edge-id="${edgeId}"]`);
  const middle = () => line.evaluate(node => {
    const path = node as SVGPathElement;
    const point = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM()!);
    return { x: point.x, y: point.y, visible: path.ownerSVGElement === document.elementFromPoint(point.x, point.y)?.closest('svg') };
  });
  for (let i = 0; i < 10 && !(await middle()).visible; i++) {
    await drawing(page).hover();
    await page.mouse.wheel(0, 200);
  }
  await expect.poll(async () => (await middle()).visible).toBe(true);
  const { x, y } = await middle();
  if (adds) await page.keyboard.down('Shift');
  await page.mouse.move(x - 3, y - 3);
  await page.mouse.down();
  await page.mouse.move(x + 3, y + 3, { steps: 4 });
  await page.mouse.up();
  if (adds) await page.keyboard.up('Shift');
}

test('TEE 도면에서 이미 쓰인 옆선을 암홀에 담으면 재확인 전에는 짝을 저장하지 않는다', async () => {
  const desktop = await startApp();
  const { app, page } = desktop;
  try {
    await importTee(desktop);
    const session = openConfirmed(templateText('MEN_CLASSIC_TEE.DXF'));
    const side = seamEngine.measureSeams(session).seams.find(s => s.pair.kind === 'side')!.pair.a[0]!;
    await page.getByRole('button', { name: '봉제선 확인 2개' }).click();
    const box = page.getByRole('dialog', { name: '봉제선 짝 확인' });
    for (const [i, edge] of side.edgeIds.entries()) await selectEdge(page, side.pieceId, edge, i > 0);
    await box.getByRole('button', { name: '고른 선을 첫째 쪽에 담기' }).click();
    await selectEdge(page, 'REGULAR TEESL1_50', '2', false);
    await box.getByRole('button', { name: '고른 선을 둘째 쪽에 담기' }).click();
    await box.getByRole('button', { name: '이 짝으로 확인' }).click();
    await expect(box.getByRole('alert')).toContainText('이미 옆선');
    await expect(box.getByRole('alert')).toContainText(/길이가 \d+\.\d+mm\(/);
    await expect(page.getByRole('button', { name: '봉제선 확인 2개' })).toBeVisible();
    await expect(box.getByRole('button', { name: '그래도 확인' })).toBeVisible();
    await box.getByRole('button', { name: '닫기' }).click();
    await page.getByRole('button', { name: '봉제선 확인 2개' }).click();
    await expect(box.getByRole('list', { name: '확인한 짝' })).toHaveCount(0);
  } finally {
    await app.close();
  }
});
