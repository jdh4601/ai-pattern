import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';

import { jacket } from '../src/core/sample';
import { rotated } from '../src/core/testing-templates';
import { answerOpenDialog, answerSaveDialog, clickMenu, startApp } from './support/app';
import { ask } from './support/drawing';

const xsOf = (dxf: string) => dxf.split('\r\n').flatMap((value, i, lines) => (lines[i - 1]?.trim() === '10' ? [Number(value)] : []));

test('a sideways drawing is shortened, a direction is confirmed and the file keeps its orientation', async () => {
  const { app, page, folder } = await startApp();
  try {
    // A quarter turn clockwise, so that up in the garment is to the right in the file.
    const source = rotated(jacket(), 3);
    const original = join(folder, 'sideways.dxf');
    await writeFile(original, source, 'latin1');
    await answerOpenDialog(app, original);
    await clickMenu(app, 'DXF 가져오기');
    const unknown = page.getByRole('button', { name: /방향 (확인|미확인)|^조각 상태/ });
    const confirm = async (...names: string[]) => {
      await unknown.click();
      const dialog = page.getByRole('dialog', { name: '조각 상태' });
      for (const name of names) {
        const piece = dialog.getByRole('listitem', { name });
        await expect(piece).toContainText('방향 확인 필요');
        await piece.getByRole('combobox').selectOption('keep');
      }
      await dialog.getByRole('button', { name: '적용' }).click();
      await expect(dialog).toHaveCount(0);
    };
    // The rounded hem of the front and the plain side panel do not prove which end is up.
    await confirm('Body_Front', 'Body_Panel');

    await ask(page, '기장을 3cm 줄여 주세요');
    await page.getByRole('button', { name: /몸판 기장 3cm 줄이기/ }).click();
    await expect(page.getByText('74.0')).toHaveCount(2);
    await page.getByRole('group', { name: '선택한 해결안' }).getByRole('button', { name: '적용' }).click();
    await expect(page.getByText('패턴 적용 완료')).toBeVisible();

    await confirm('Pocket');

    // The change made before the direction was confirmed is still there.
    const exported = join(folder, 'sideways_v2.dxf');
    await answerSaveDialog(app, exported);
    await clickMenu(app, 'DXF 내보내기');
    await page.getByRole('button', { name: '내보내기', exact: true }).click();
    await expect(page.getByText('DXF로 내보냈습니다')).toBeVisible();
    expect(await readFile(original, 'latin1')).toBe(source);
    const [before, after] = [xsOf(source), xsOf(await readFile(exported, 'latin1'))];
    expect(after).toHaveLength(before.length);
    const moved = after.map((x, i) => x - before[i]!).filter((change) => change !== 0);
    expect(moved.length).toBeGreaterThan(0);
    expect(Math.min(...moved)).toBeGreaterThan(0);
    expect(Math.max(...moved)).toBeCloseTo(30, 2);
  } finally {
    await app.close();
  }
});

test('a real sideways pattern shows which directions are unknown and a file in centimetres asks for its units', async () => {
  const { app, page, folder } = await startApp();
  try {
    const open = async (name: string) => {
      const path = join(folder, name);
      await copyFile(join('templates', name), path);
      await answerOpenDialog(app, path);
      await clickMenu(app, 'DXF 가져오기');
    };
    await open('GMX1016S18_AAMA.DXF');
    await page.getByRole('button', { name: '조각 상태 (부속 5개 방향 미확인)' }).click();
    await expect(page.getByRole('dialog', { name: '조각 상태' }).getByRole('listitem')).toHaveCount(10);
    await page.screenshot({ path: 'test-results/piece-status.png' });
    await page.getByRole('button', { name: '닫기' }).click();
    await page.screenshot({ path: 'test-results/up-marks.png' });

    await open('clo2-pattern.dxf');
    const units = page.getByRole('dialog', { name: '길이 단위 선택' });
    await expect(units).toContainText('729mm');
    await expect(units.getByRole('button', { name: '열기' })).toBeDisabled();
    await units.getByRole('combobox').selectOption('cm');
    await units.getByRole('button', { name: '열기' }).click();
    await expect(units).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^(조각 상태|방향 확인)/ })).toBeVisible();
  } finally {
    await app.close();
  }
});
