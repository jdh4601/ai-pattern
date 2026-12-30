import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';

import { templateText } from '../src/core/testing-templates';
import { answerOpenDialog, clickMenu, startApp } from './support/app';

test('clo를 열고 단추 한 번과 적용으로 아홉 조각을 확인하면 다시 묻지 않는다', async () => {
  const { app, page, folder } = await startApp();
  try {
    const file = join(folder, 'clo.dxf');
    await writeFile(file, templateText('clo-pattern.dxf'), 'latin1');
    const open = async () => {
      await answerOpenDialog(app, file);
      await clickMenu(app, 'DXF 가져오기');
    };
    await open();
    const later = page.getByRole('button', { name: '지정하지 않고 질문하기' });
    const ask = page.getByRole('button', { name: /^방향 확인/ });
    await expect(later.or(ask).first()).toBeVisible();
    if (await later.isVisible()) await later.click();
    await ask.click();
    const dialog = page.getByRole('dialog', { name: '조각 상태' });
    const apply = dialog.getByRole('button', { name: '적용' });
    await expect(apply).toBeDisabled();
    await expect(dialog.getByText('방향 확인 필요', { exact: true })).toHaveCount(9);
    await dialog.getByRole('button', { name: /9개를 한 번에 선택/ }).click();
    await expect(dialog.getByText('적용을 누르면 9개 조각의 방향을 확정합니다.')).toBeVisible();
    await apply.click();
    await expect(dialog).toHaveCount(0);
    await open();
    await expect(page.getByRole('button', { name: /^방향 확인/ })).toHaveCount(0);
  } finally {
    await app.close();
  }
});
