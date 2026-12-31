import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';

import { garment, jacket } from '../src/core/sample';
import { answerSaveDialog, clickMenu, startApp } from './support/app';
import { ask, confirmDirections } from './support/drawing';

test('a pattern is started from a template, changed and exported without touching the template', async () => {
  const desktop = await startApp();
  const { app, page, folder } = desktop;
  const templates = join(folder, 'profile', 'templates');
  const bar = page.getByLabel('도구 막대', { exact: true });
  const picker = page.getByRole('dialog', { name: '원형으로 시작' });
  try {
    await bar.getByRole('button', { name: '원형' }).click();
    await expect(picker.getByRole('radio').first()).toBeVisible();
    const bundled = await picker.getByRole('radio').count();
    await picker.getByRole('button', { name: '취소' }).click();

    await mkdir(templates, { recursive: true });
    await writeFile(join(templates, 'a-tee.dxf'), garment().replace('Style Name: Demo', 'Style Name: Tee'), 'latin1');
    await writeFile(join(templates, 'b-jacket.dxf'), jacket().replace('Style Name: Demo', 'Style Name: Jacket'), 'latin1');
    await bar.getByRole('button', { name: '원형' }).click();
    await expect(picker.getByRole('radio')).toHaveCount(bundled + 2);
    await picker.getByText('Jacket', { exact: true }).click();
    await picker.getByRole('button', { name: '시작하기' }).click();
    await expect(picker).toHaveCount(0);
    await expect(bar).toContainText('Jacket');

    await confirmDirections(page);
    await ask(page, '기장을 3cm 줄여 주세요');
    await page.getByRole('button', { name: /몸판 기장 3cm 줄이기.*수정안 보기/ }).last().click();
    await page.getByRole('group', { name: '선택한 해결안' }).getByRole('button', { name: '적용' }).click();
    await expect(page.getByText('패턴 적용 완료').last()).toBeVisible();
    await answerSaveDialog(app, join(folder, 'result.dxf'));
    await clickMenu(app, 'DXF 내보내기');
    await page.getByRole('dialog').getByRole('button', { name: /내보내기/ }).click();
    await expect(page.getByRole('dialog')).toContainText('result.dxf');
    expect((await readdir(templates)).sort()).toEqual(['a-tee.dxf', 'b-jacket.dxf']);
  } finally {
    await app.close();
  }
});
