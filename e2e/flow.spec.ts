import { existsSync } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';

import { garment, jacket } from '../src/core/sample';
import { answerOpenDialog, answerSaveDialog, clickMenu, startApp } from './support/app';

test('opens a pattern, asks with an attachment, applies, undoes and exports a new file', async () => {
  const { app, page, folder, logPath } = await startApp();
  const original = join(folder, 'demo.dxf');
  const memo = join(folder, 'memo.txt');
  await writeFile(original, garment(), 'latin1');
  await writeFile(memo, '카라 달림선이 웁니다');
  try {
    await answerOpenDialog(app, original);
    await clickMenu(app, 'DXF 가져오기');
    await expect(page.getByText('Demo').first()).toBeVisible();

    await answerOpenDialog(app, memo);
    await page.getByRole('button', { name: /넣기|추가|첨부/ }).first().click();
    await page.getByRole('menuitem', { name: /파일/ }).first().click();
    await expect(page.getByText('memo.txt')).toBeVisible();

    await page.getByRole('textbox', { name: '질문' }).fill('카라가 처져요');
    await page.getByRole('button', { name: '보내기' }).click();
    await page.getByRole('button', { name: /달림선/ }).click();
    await expect(page.getByText('1 / 3')).toBeVisible();
    const requests = (await readFile(logPath, 'utf8')).trim().split('\n');
    expect(requests).toHaveLength(2);
    for (const request of requests) expect(request).toContain('카라 달림선이 웁니다');

    await page.getByRole('button', { name: /적용/ }).click();
    await expect(page.getByText('1 / 3')).toBeHidden();
    await clickMenu(app, '실행 취소');
    await expect(page.getByText('1 / 3')).toBeVisible();
    await clickMenu(app, '다시 실행');
    await expect(page.getByText('1 / 3')).toBeHidden();

    const exported = join(folder, 'demo_v2.dxf');
    await answerSaveDialog(app, exported);
    await clickMenu(app, 'DXF 내보내기');
    await expect(page.getByRole('dialog')).toContainText('demo_v2.dxf');
    await page.getByRole('button', { name: '내보내기', exact: true }).click();
    await expect(page.getByText('DXF로 내보냈습니다')).toBeVisible();
    expect(await readFile(original, 'latin1')).toBe(garment());
    const [before, after] = [garment(), await readFile(exported, 'latin1')].map((text) => text.split('\r\n'));
    expect(after).toHaveLength(before!.length);
    expect(after).not.toEqual(before);
    expect((await stat(exported)).size).toBeGreaterThan(0);
  } finally {
    await app.close();
  }
});

test('a connection failure is shown and the question stays in the input', async () => {
  const { app, page, folder } = await startApp();
  const original = join(folder, 'demo.dxf');
  await writeFile(original, garment(), 'latin1');
  try {
    await answerOpenDialog(app, original);
    await clickMenu(app, 'DXF 가져오기');
    await page.getByRole('textbox', { name: '질문' }).fill('연결을 끊어 주세요');
    await page.getByRole('button', { name: '보내기' }).click();
    await expect(page.getByRole('alert')).toContainText('연결 실패');
    await expect(page.getByRole('textbox', { name: '질문' })).toHaveValue('연결을 끊어 주세요');
    expect(existsSync(join(folder, 'demo_v2.dxf'))).toBe(false);
  } finally {
    await app.close();
  }
});

test('Gemini answers without access to files when the GPT usage limit is reached', async () => {
  const { app, page, folder, agyLogPath } = await startApp();
  const original = join(folder, 'demo.dxf');
  await writeFile(original, garment(), 'latin1');
  try {
    await answerOpenDialog(app, original);
    await clickMenu(app, 'DXF 가져오기');
    await page.getByRole('textbox', { name: '질문' }).fill('한도를 넘겨 주세요');
    await page.getByRole('button', { name: '보내기' }).click();
    await page.getByRole('button', { name: /달림선/ }).click();
    await expect(page.getByText('1 / 3')).toBeVisible();
    await expect(page.getByRole('alert')).toBeHidden();
    const requests = (await readFile(agyLogPath, 'utf8')).trim().split('\n');
    expect(requests).toHaveLength(2);
    for (const request of requests) {
      const { permissions } = (JSON.parse(request) as { settings: { permissions: { allow: string[]; deny: string[] } } }).settings;
      expect(permissions.allow).toEqual([]);
      expect(permissions.deny).toEqual(expect.arrayContaining(['read_file(*)', 'command(*)', 'read_url(*)']));
    }
  } finally {
    await app.close();
  }
});

test('a saved conversation can be reopened with its solutions', async () => {
  const { app, page, folder } = await startApp();
  const original = join(folder, 'demo.dxf');
  await writeFile(original, garment(), 'latin1');
  try {
    await answerOpenDialog(app, original);
    await clickMenu(app, 'DXF 가져오기');
    await page.getByRole('textbox', { name: '질문' }).fill('카라가 처져요');
    await page.getByRole('button', { name: '보내기' }).click();
    await page.getByRole('button', { name: /달림선/ }).click();
    await expect(page.getByText('1 / 3')).toBeVisible();
    await page.getByRole('button', { name: '새 대화' }).click();
    await expect(page.getByText('1 / 3')).toBeHidden();
    await page.getByRole('button', { name: '대화 기록' }).click();
    await page.getByRole('button', { name: /카라 처짐 진단/ }).click();
    await expect(page.getByText('1 / 3')).toBeVisible();
    await expect(page.getByText('카라가 처져요')).toBeVisible();
  } finally {
    await app.close();
  }
});

test('a jacket that cannot be measured is asked about and shortened without choosing any line', async () => {
  const { app, page, folder, logPath } = await startApp();
  const original = join(folder, 'jacket.dxf');
  await writeFile(original, jacket(), 'latin1');
  try {
    await answerOpenDialog(app, original);
    await clickMenu(app, 'DXF 가져오기');
    await expect(page.getByText('기장 수정과 진단은 AI에 요청할 수 있습니다')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.getByRole('textbox', { name: '질문' }).fill('암홀이 좁아 팔이 당겨요');
    await page.getByRole('button', { name: '보내기' }).click();
    await expect(page.getByText('자동 수정 미지원').first()).toBeVisible();
    expect(await readFile(logPath, 'utf8')).toContain('Body_Front 1번 선');

    await page.getByRole('textbox', { name: '질문' }).fill('기장을 3cm 줄여 주세요');
    await page.getByRole('button', { name: '보내기' }).click();
    await page.getByRole('button', { name: /몸판 기장 3cm 줄이기/ }).click();
    await expect(page.getByText('Body_Front 기장')).toBeVisible();
    await expect(page.getByText('74.0')).toHaveCount(2);
    await page.getByRole('button', { name: /적용/ }).click();
    await expect(page.getByText('패턴 적용 완료')).toBeVisible();

    const exported = join(folder, 'jacket_v2.dxf');
    await answerSaveDialog(app, exported);
    await clickMenu(app, 'DXF 내보내기');
    await page.getByRole('button', { name: '내보내기', exact: true }).click();
    await expect(page.getByText('DXF로 내보냈습니다')).toBeVisible();
    expect(await readFile(original, 'latin1')).toBe(jacket());
    expect(await readFile(exported, 'latin1')).not.toBe(jacket());
  } finally {
    await app.close();
  }
});
