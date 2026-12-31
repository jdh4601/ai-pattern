import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { templateText } from '../src/core/testing-templates';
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
