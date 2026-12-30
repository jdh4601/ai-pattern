import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';

import { templateText } from '../src/core/testing-templates';
import { answerOpenDialog, clickMenu, startApp } from './support/app';
import { ask } from './support/drawing';

test('어깨 수정이 안 되는 뒤판과 원형의 이유를 조각 상태에 보이고 AI에도 전달한다', async () => {
  const { app, page, folder, logPath } = await startApp();
  try {
    const tee = join(folder, 'tee.dxf');
    await writeFile(tee, templateText('MEN_CLASSIC_TEE.DXF'), 'latin1');
    await answerOpenDialog(app, tee);
    await clickMenu(app, 'DXF 가져오기');
    await page.getByRole('button', { name: '지정하지 않고 질문하기' }).click();
    await page.getByRole('button', { name: /조각 상태|방향 확인/ }).click();
    const dialog = page.getByRole('dialog', { name: '조각 상태' });
    const back = dialog.getByRole('listitem', { name: 'REGULAR TEEBK' });
    await expect(back).toContainText('할 수 없는 수정: 어깨 경사');
    await expect(back).toContainText('내부선의 용도를 알 수 없어');
    await expect(back).toContainText('앞뒤 기장 밸런스');
    await dialog.getByRole('button', { name: '닫기' }).click();
    await ask(page, '뒤판 어깨 경사를 바꿔 주세요');
    await expect.poll(async () => readFile(logPath, 'utf8').catch(() => '')).toContain('할 수 없는 수정과 이유');
    const teeLog = await readFile(logPath, 'utf8');
    expect(teeLog).toContain('내부선의 용도를 알 수 없어');
    expect(teeLog).toContain('앞뒤 기장 밸런스');

    const gmx = join(folder, 'gmx1416.dxf');
    await writeFile(gmx, templateText('GMX1416S18_AAMA.DXF'), 'latin1');
    await answerOpenDialog(app, gmx);
    await clickMenu(app, 'DXF 가져오기');
    await page.getByRole('button', { name: /조각 상태|방향 확인/ }).click();
    const gmxDialog = page.getByRole('dialog', { name: '조각 상태' });
    for (const name of ['GMX1416S18FR', 'GMX1416S18BK']) {
      const row = gmxDialog.getByRole('listitem', { name });
      await expect(row).toContainText('할 수 없는 수정: 어깨 경사, 어깨선 위치, 앞뒤 기장 밸런스');
      await expect(row).toContainText('어깨선과 암홀을 구분할 수 없습니다');
    }
    await gmxDialog.getByRole('button', { name: '닫기' }).click();
    await ask(page, '어깨 경사를 바꿔 주세요');
    await expect.poll(async () => readFile(logPath, 'utf8').catch(() => '')).toContain('어깨선과 암홀을 구분할 수 없습니다');
  } finally {
    await app.close();
  }
});
