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
    await expect(page.getByText('기장·품 수정과 진단은 AI에 요청할 수 있습니다')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.getByRole('textbox', { name: '질문' }).fill('암홀이 좁아 팔이 당겨요');
    await page.getByRole('button', { name: '보내기' }).click();
    await expect(page.getByText('카라 심지 두께와 원단 탄성 회복률을 확인하세요.')).toBeVisible();
    await expect(page.getByText('자동 수정 미지원')).toHaveCount(0);
    expect(await readFile(logPath, 'utf8')).toContain('Body_Front 1번 선');

    await page.getByRole('textbox', { name: '질문' }).fill('기장을 3cm 줄여 주세요');
    await page.getByRole('button', { name: '보내기' }).click();
    await page.getByRole('button', { name: /몸판 기장 3cm 줄이기/ }).click();
    await expect(page.getByText('Body_Front 기장')).toBeVisible();
    await expect(page.getByText('74.0')).toHaveCount(2);
    await page.getByRole('button', { name: /적용/ }).click();
    await expect(page.getByText('패턴 적용 완료')).toBeVisible();

    const earlier = page.getByRole('region', { name: '이전 대화' });
    await expect(earlier).toContainText('암홀이 좁아 팔이 당겨요');
    await expect(earlier).toContainText('기장을 3cm 줄여 주세요');
    const first = earlier.getByText('암홀이 좁아 팔이 당겨요');
    await expect(first).not.toBeInViewport();
    await page.getByText('패턴 적용 완료').hover();
    await page.mouse.wheel(0, -5000);
    await expect(first).toBeInViewport();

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

test('the body of a jacket is widened by its whole girth and the new width is shown', async () => {
  const { app, page, folder } = await startApp();
  const original = join(folder, 'jacket.dxf');
  await writeFile(original, jacket(), 'latin1');
  try {
    await answerOpenDialog(app, original);
    await clickMenu(app, 'DXF 가져오기');
    await page.getByRole('textbox', { name: '질문' }).fill('품을 전체 4cm 늘려 주세요');
    await page.getByRole('button', { name: '보내기' }).click();
    await page.getByRole('button', { name: /몸판 품 4cm 늘리기/ }).click();
    await expect(page.getByText('전체 둘레')).toBeVisible();
    await expect(page.getByText('Body_Front 품 너비')).toBeVisible();
    await page.getByRole('button', { name: /적용/ }).click();
    await expect(page.getByText('패턴 적용 완료')).toBeVisible();
  } finally {
    await app.close();
  }
});

test('an unclear request is asked back and the picked answer is diagnosed again', async () => {
  const { app, page, folder, logPath } = await startApp();
  const original = join(folder, 'jacket.dxf');
  await writeFile(original, jacket(), 'latin1');
  try {
    await answerOpenDialog(app, original);
    await clickMenu(app, 'DXF 가져오기');
    await page.getByRole('textbox', { name: '질문' }).fill('암홀을 2cm 줄여 주세요');
    await page.getByRole('button', { name: '보내기' }).click();
    await page.getByRole('button', { name: '깊이를 줄입니다' }).click();
    await expect(page.getByText('→ 깊이를 줄입니다')).toBeVisible();
    await expect(page.getByRole('list', { name: '진단 항목', exact: true })).toBeVisible();
    const requests = (await readFile(logPath, 'utf8')).trim().split('\n');
    expect(requests).toHaveLength(2);
    expect(requests[1]).toContain('둘레와 깊이 중 무엇을 줄일까요?');
  } finally {
    await app.close();
  }
});

test('dragging over the drawing puts the cursor in the input, also when the panel was closed', async () => {
  const { app, page, folder } = await startApp();
  const original = join(folder, 'demo.dxf');
  await writeFile(original, garment(), 'latin1');
  const drag = async (): Promise<void> => {
    const box = (await page.getByRole('img', { name: '패턴 도면' }).boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + 20);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 20, box.y + box.height - 20, { steps: 5 });
    await page.mouse.up();
  };
  const input = page.getByRole('textbox', { name: '질문' });
  const chip = page.getByRole('button', { name: '선택 영역 삭제' });
  try {
    await answerOpenDialog(app, original);
    await clickMenu(app, 'DXF 가져오기');
    await expect(page.getByText('Demo').first()).toBeVisible();
    await drag();
    await expect(input).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(chip).toBeHidden();

    await clickMenu(app, '대화 패널 보기/숨기기');
    await expect(input).toBeHidden();
    await drag();
    await expect(chip).toBeVisible();
    await expect(input).toBeFocused();
    await page.keyboard.type('이 부분 이름이 뭐야');
    await expect(input).toHaveValue('이 부분 이름이 뭐야');
  } finally {
    await app.close();
  }
});

test('an earlier version is reached from the history, branched from, and still listed after opening the file again', async () => {
  const { app, page, folder } = await startApp();
  const original = join(folder, 'jacket.dxf');
  await writeFile(original, jacket(), 'latin1');
  const history = page.getByRole('region', { name: '수정 이력' });
  const row = (name: RegExp) => history.getByRole('button', { name });
  const change = async (question: string, card: RegExp) => {
    await page.getByRole('textbox', { name: '질문' }).fill(question);
    await page.getByRole('button', { name: '보내기' }).click();
    await page.getByRole('button', { name: card }).last().click();
    await page.getByRole('button', { name: /적용/ }).click();
    await expect(page.getByText('패턴 적용 완료').last()).toBeVisible();
  };
  try {
    await answerOpenDialog(app, original);
    await clickMenu(app, 'DXF 가져오기');
    await expect(history).toContainText('수정안을 적용하면 여기에 쌓입니다');
    await change('기장을 3cm 줄여 주세요', /몸판 기장 3cm 줄이기.*수정안 보기/);
    await expect(row(/몸판 기장 3cm 줄이기.*현재/)).toContainText('몸판 기장 -3.0cm');

    await row(/^원본/).click();
    await expect(row(/원본.*현재/)).toBeVisible();
    await expect(row(/몸판 기장 3cm 줄이기/)).toBeEnabled();
    await change('품을 전체 4cm 늘려 주세요', /몸판 품 4cm 늘리기.*수정안 보기/);
    await expect(row(/몸판 품 4cm 늘리기.*현재/)).toContainText('‘원본’에서 이어서 수정');
    await clickMenu(app, '실행 취소');
    await expect(row(/원본.*현재/)).toBeVisible();

    await clickMenu(app, 'DXF 가져오기');
    await expect(history.getByRole('button', { name: /줄이기|늘리기/ })).toHaveCount(2);
    await row(/몸판 기장 3cm 줄이기/).click();
    await expect(row(/몸판 기장 3cm 줄이기.*현재/)).toBeVisible();

    await history.getByRole('button', { name: '수정 이력 접기' }).click();
    await expect(history).toHaveCount(0);
    await clickMenu(app, '수정 이력 보기/숨기기');
    await expect(history).toBeVisible();
  } finally {
    await app.close();
  }
});

test('a work order dropped on the panel from outside the app is attached', async () => {
  const { app, page, folder, logPath } = await startApp();
  const order = join(folder, '작업지시서.txt');
  await writeFile(order, '총장 74');
  try {
    const box = (await page.getByRole('complementary', { name: '도우미' }).boundingBox())!;
    const browser = await page.context().newCDPSession(page);
    const drag = (type: 'dragEnter' | 'dragOver' | 'drop') => browser.send('Input.dispatchDragEvent', {
      type, x: box.x + box.width / 2, y: box.y + box.height / 2, data: { items: [], files: [order], dragOperationsMask: 1 },
    });
    await expect(page.getByText('도식화 이미지나 작업지시서를 드래그하여 넣어보세요')).toBeVisible();
    await drag('dragEnter');
    await drag('dragOver');
    await expect(page.getByText('여기에 놓으면 첨부합니다')).toBeVisible();
    await drag('drop');
    await expect(page.getByRole('button', { name: /작업지시서\.txt/ }).first()).toBeVisible();

    await answerOpenDialog(app, join(folder, 'demo.dxf'));
    await writeFile(join(folder, 'demo.dxf'), garment(), 'latin1');
    await clickMenu(app, 'DXF 가져오기');
    await expect(page.getByText('Demo').first()).toBeVisible();
    await page.getByRole('textbox', { name: '질문' }).fill('카라가 처져요');
    await page.getByRole('button', { name: '보내기' }).click();
    await expect(page.getByRole('button', { name: /달림선/ })).toBeVisible();
    expect(await readFile(logPath, 'utf8')).toContain('총장 74');
  } finally {
    await app.close();
  }
});

test('the page cannot attach a file that the user did not drop', async () => {
  const { app, page, folder } = await startApp();
  const secret = join(folder, 'secret.txt');
  await writeFile(secret, 'secret');
  try {
    const outcomes = await page.evaluate(async (path) => {
      const { desktop } = window as unknown as { desktop: { attachDropped(files: unknown): Promise<unknown> } };
      const attempts = [{ length: 1, map: () => [path] }, [path], [{ name: path, path }], [new File(['x'], path)]];
      return Promise.all(attempts.map(async (files) => {
        try { return JSON.stringify(await desktop.attachDropped(files)); } catch { return 'refused'; }
      }));
    }, secret);
    expect(outcomes).toEqual(['refused', 'refused', 'refused', 'refused']);
  } finally {
    await app.close();
  }
});
