import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { block, jacket, line, poly } from '../src/core/sample';
import { grainReversed, rotated, templateText } from '../src/core/testing-templates';
import { coordinates, mixedJacket, splitBlock } from '../src/qa/m0-dxf';
import { answerOpenDialog, answerSaveDialog, clickMenu, startApp, type RunningApp } from './support/app';
import { ask } from './support/drawing';

async function openFile({ app, folder }: RunningApp, name: string, source?: string) {
  const file = join(folder, name);
  if (source) await writeFile(file, source, 'latin1');
  await answerOpenDialog(app, file);
  await clickMenu(app, 'DXF 가져오기');
}

async function status(page: Page) {
  await page.getByRole('button', { name: /^(조각 상태|방향 확인)/ }).click();
  return page.getByRole('dialog', { name: '조각 상태' });
}

async function shorten({ app, page, folder }: RunningApp) {
  await ask(page, '기장을 3cm 줄여 주세요');
  await page.getByRole('button', { name: /몸판 기장 3cm 줄이기/ }).click();
  await expect(page.getByText('74.0')).toHaveCount(2);
  await page.getByRole('group', { name: '선택한 해결안' }).getByRole('button', { name: '적용' }).click();
  const applied = page.getByText('패턴 적용 완료');
  await expect(applied).toBeVisible();
  await clickMenu(app, '실행 취소');
  await expect(page.getByRole('group', { name: '선택한 해결안' }).getByRole('button', { name: '적용' })).toBeVisible();
  await clickMenu(app, '다시 실행');
  await expect(applied).toBeVisible();
  const saved = join(folder, 'new.dxf');
  await answerSaveDialog(app, saved);
  await clickMenu(app, 'DXF 내보내기');
  await page.getByRole('button', { name: '내보내기', exact: true }).click();
  await page.getByRole('button', { name: '완료', exact: true }).click();
  return readFile(saved, 'latin1');
}

for (const sideways of [true, false]) {
  test(`사용자가 뒤집은 앞판으로 저장하고 다시 열기 — ${sideways ? '가로' : '앞판만 거꾸로'}`, async () => {
    const desktop = await startApp();
    const { app, page, folder } = desktop;
    try {
      const source = sideways ? grainReversed(rotated(jacket(), 3)) : mixedJacket();
      await openFile(desktop, 'old.dxf', source);
      const dialog = await status(page);
      // Nothing is confirmed just by opening the dialog.
      await expect(dialog.getByRole('button', { name: '적용' })).toBeDisabled();
      for (const name of sideways ? ['Body_Front', 'Body_Back', 'Body_Panel'] : ['Body_Front']) {
        await dialog.getByRole('listitem', { name }).getByRole('combobox').selectOption('flip');
      }
      // Body_Panel has straight ends only, so its direction has to be confirmed as well.
      if (!sideways) await dialog.getByRole('listitem', { name: 'Body_Panel' }).getByRole('combobox').selectOption('keep');
      await dialog.getByRole('button', { name: '적용' }).click();
      await expect(dialog).toHaveCount(0);
      const front = page.locator('[data-part="pattern-layer"] > [data-piece-id="Body_Front_M"]').first();
      const axes = async () => (await front.getAttribute('transform'))?.split(' ').slice(0, 4);
      const chosen = await axes();
      const saved = await shorten(desktop);
      expect(await readFile(join(folder, 'old.dxf'), 'latin1')).toBe(source);
      const points = coordinates(splitBlock(saved, 'Body_Front_M').text, 1);
      expect(points[0]).toEqual(sideways ? { x: 740, y: 0 } : { x: 0, y: -740 });
      expect(points[10]).toEqual(sideways ? { x: 30, y: -110 } : { x: -110, y: -30 });
      await openFile(desktop, 'new.dxf');
      await expect(page.getByText('패턴 적용 완료')).toHaveCount(0);
      const reopened = await status(page);
      const row = reopened.getByRole('listitem', { name: 'Body_Front' });
      await expect(row).toBeVisible();
      const state = await row.textContent();
      await reopened.getByRole('button', { name: '닫기' }).click();
      expect({ axes: await axes(), state }).toEqual({ axes: chosen, state: expect.stringContaining('직접 지정') });
      // Shorten the reopened file once more: the neck must stay where it is.
      await ask(page, '기장을 3cm 줄여 주세요');
      await page.getByRole('button', { name: /몸판 기장 3cm 줄이기/ }).last().click();
      await page.getByRole('group', { name: '선택한 해결안' }).getByRole('button', { name: '적용' }).last().click();
      await expect(page.getByText('패턴 적용 완료')).toBeVisible();
      const second = join(folder, 'new2.dxf');
      await answerSaveDialog(app, second);
      await clickMenu(app, 'DXF 내보내기');
      await page.getByRole('button', { name: '내보내기', exact: true }).click();
      await page.getByRole('button', { name: '완료', exact: true }).click();
      const again = coordinates(splitBlock(await readFile(second, 'latin1'), 'Body_Front_M').text, 1);
      expect(again[0]).toEqual(sideways ? { x: 740, y: 0 } : { x: 0, y: -740 });
      expect(again[10]).toEqual(sideways ? { x: 60, y: -110 } : { x: -110, y: -60 });
    } finally {
      await app.close();
    }
  });
}

test('조각 상태에 깨진 두 외곽선과 정상 뒤판을 구분하고, 별도 완성선도 설명한다', async () => {
  const desktop = await startApp();
  const { app, page } = desktop;
  try {
    await openFile(desktop, 'broken.dxf', templateText('GMH1006F18_AAMA.DXF'));
    await page.getByRole('button', { name: '지정하지 않고 질문하기' }).click();
    const dialog = await status(page);
    for (const name of ['GMH1006FFR', 'GMH1006FLS']) {
      await expect(dialog.getByRole('listitem', { name })).toContainText(/수정할 수 없음.*외곽선.*정리/);
    }
    await expect(dialog.getByRole('listitem', { name: 'GMH1006FBK' })).toContainText('수정 가능: 기장');
    await dialog.getByRole('button', { name: '닫기' }).click();
    await openFile(desktop, 'seam.dxf', templateText('GMH2446F17_INCLALLOWANCE_AAMA.DXF'));
    await expect(page.getByText(/자동으로 수정할 수는 없지만.*완성선/)).toBeVisible();
    const seam = await status(page);
    await expect(seam.getByRole('listitem', { name: 'GMH2446F17FA' })).toContainText(/완성선.*시접/);
  } finally {
    await app.close();
  }
});

test('clo2는 단위 선택 전 열리지 않고 cm 선택 뒤 실제 도면 11번이 703.217mm이다', async () => {
  const desktop = await startApp();
  const { app, page } = desktop;
  try {
    await openFile(desktop, 'cm.dxf', templateText('clo2-pattern.dxf'));
    const units = page.getByRole('dialog', { name: '길이 단위 선택' });
    await expect(units.getByRole('button', { name: '열기' })).toBeDisabled();
    await units.getByRole('combobox').selectOption('cm');
    await units.getByRole('button', { name: '열기' }).click();
    await page.getByRole('button', { name: '지정하지 않고 질문하기' }).click();
    const outline = page.locator('[data-piece-id="11_M"] > [data-part="outline"]').first();
    const path = await outline.getAttribute('d');
    const ys = Array.from((path ?? '').matchAll(/[ML] \S+ (\S+)/g), match => Number(match[1]));
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(703.217, 3);
  } finally {
    await app.close();
  }
});

test('열린 소매 외곽선의 누락을 화면에서 알린다', async () => {
  const desktop = await startApp();
  const { app, page } = desktop;
  try {
    const sleeve = block('Sleeve', 'M', [
      ...poly(1, [[0, 0], [200, 0], [200, 300], [0, 300]], false), ...line(7, [50, 30], [50, 160]),
    ]).join('\r\n');
    await openFile(desktop, 'gap.dxf', jacket().replace('BLOCKS\r\n', 'BLOCKS\r\n' + sleeve + '\r\n'));
    const error = page.getByText(/Sleeve.*외곽선/).first();
    const button = page.getByRole('button', { name: /^(조각 상태|방향 확인)/ });
    await expect(button.or(error).first()).toBeVisible();
    if (await error.isVisible()) return;
    const dialog = await status(page);
    await expect(dialog).toContainText(/Sleeve.*외곽선/);
  } finally {
    await app.close();
  }
});
