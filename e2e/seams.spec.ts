import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { patternEngine } from '../src/core';
import { templateText } from '../src/core/testing-templates';
import { answerOpenDialog, clickMenu, startApp, type RunningApp } from './support/app';
import { ask, drawing } from './support/drawing';

async function importTemplate({ app, page, folder }: RunningApp, name: string) {
  const path = join(folder, name);
  const text = templateText(name);
  const opened = patternEngine.open(text);
  if (!opened.ok) throw new Error(opened.error.message);
  await writeFile(path, text, 'latin1');
  await answerOpenDialog(app, path);
  await clickMenu(app, 'DXF 가져오기');
  // Until the title changes, the buttons and lines on the screen belong to the drawing before.
  await expect(page.getByText(opened.value.pattern.styleName, { exact: true })).toBeVisible();
  const skip = page.getByRole('button', { name: '지정하지 않고 질문하기' });
  await expect(drawing(page).locator('[data-part="edge"]').first()).toBeAttached();
  if (await skip.isVisible()) await skip.click();
}

/** How many lines each visible status takes: one box per line of its text. */
const linesOfStatus = (page: Page) => page.getByText(/^(✓ 맞음|✓ 원본 비율 유지|! 확인 필요|× 맞지 않음)$/)
  .evaluateAll((nodes) => nodes.filter((node) => (node as HTMLElement).offsetParent !== null).map((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top))).size;
  }));

test('봉제선의 상태 글자는 패널의 기본 폭과 가장 좁은 폭에서 한 줄이다', async () => {
  const desktop = await startApp();
  const { page, app } = desktop;
  try {
    await importTemplate(desktop, 'SS17_M_POLO_REG_ASTM.DXF');
    await ask(page, '카라가 처져요. 카라는 목둘레와 똑같이 맞춰 주세요');
    await page.getByRole('button', { name: /카라 달림선 길이 불일치로 인한 울음/ }).click();
    const seam = page.getByRole('listitem', { name: '목둘레·카라' });
    // The first proposal keeps every seam, so they are folded.
    await page.getByText(/^맞는 봉제선 \d+개$/).click({ timeout: 15_000 });
    await expect(seam).toContainText('원본 비율 유지');
    await seam.scrollIntoViewIfNeeded();
    for (const width of ['default', 'narrowest']) {
      if (width === 'narrowest') {
        await page.getByRole('separator').focus();
        for (let step = 0; step < 20; step += 1) await page.keyboard.press('ArrowRight');
        await expect(page.getByRole('separator')).toHaveAttribute('aria-valuenow', '360');
      }
      const lines = await linesOfStatus(page);
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.every((count) => count === 1)).toBe(true);
      await page.screenshot({ path: test.info().outputPath(`seams-${width}.png`) });
    }
  } finally {
    await app.close();
  }
});

/** Presses the middle of a drawn line. Shift adds it to the lines already selected. */
async function pickLine(page: Page, pieceId: string, edgeId: string, adds: boolean) {
  const line = drawing(page).locator(`[data-part="edge"][data-piece-id="${pieceId}"][data-edge-id="${edgeId}"]`);
  const middleOf = () => line.evaluate((node) => {
    const path = node as SVGPathElement;
    const middle = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM()!);
    return { x: middle.x, y: middle.y, isOnDrawing: path.ownerSVGElement === document.elementFromPoint(middle.x, middle.y)?.closest('svg') };
  });
  // A line outside the view is brought in by zooming out, as the user would.
  for (let step = 0; step < 10 && !(await middleOf()).isOnDrawing; step += 1) {
    await drawing(page).hover();
    await page.mouse.wheel(0, 200);
  }
  await expect.poll(async () => (await middleOf()).isOnDrawing).toBe(true);
  const point = await middleOf();
  if (adds) await page.keyboard.down('Shift');
  await page.mouse.move(point.x - 3, point.y - 3);
  await page.mouse.down();
  await page.mouse.move(point.x + 3, point.y + 3, { steps: 4 });
  await page.mouse.up();
  if (adds) await page.keyboard.up('Shift');
}

test('도면에서 고른 선으로 봉제선 짝을 확인하면 파일을 다시 열어도 남는다', async () => {
  const desktop = await startApp();
  const { page, app } = desktop;
  try {
    await importTemplate(desktop, 'MEN_CLASSIC_TEE.DXF');
    await page.getByRole('button', { name: '봉제선 확인 2개' }).click();
    const box = page.getByRole('dialog', { name: '봉제선 짝 확인' });
    // Front and back armholes against the cap of the sleeve.
    await pickLine(page, 'REGULAR TEEFR_50', '9', false);
    await pickLine(page, 'REGULAR TEEBK_50', '4', true);
    await box.getByRole('button', { name: '고른 선을 첫째 쪽에 담기' }).click();
    await pickLine(page, 'REGULAR TEESL1_50', '2', false);
    await box.getByRole('button', { name: '고른 선을 둘째 쪽에 담기' }).click();
    await box.getByRole('button', { name: '이 짝으로 확인' }).click();
    await expect(page.getByRole('button', { name: '봉제선 확인 1개' })).toBeVisible();
    await importTemplate(desktop, 'SS17_M_POLO_REG_ASTM.DXF');
    await importTemplate(desktop, 'MEN_CLASSIC_TEE.DXF');
    await expect(page.getByRole('button', { name: '봉제선 확인 1개' })).toBeVisible();
    // The answer can be taken back, and stays taken back.
    await expect(box).toBeHidden();
    await page.getByRole('button', { name: '봉제선 확인 1개' }).click();
    await box.getByRole('button', { name: '암홀·소매산 짝 지우기' }).click();
    await expect(page.getByRole('button', { name: '봉제선 확인 2개' })).toBeVisible();
    await importTemplate(desktop, 'SS17_M_POLO_REG_ASTM.DXF');
    await importTemplate(desktop, 'MEN_CLASSIC_TEE.DXF');
    await expect(page.getByRole('button', { name: '봉제선 확인 2개' })).toBeVisible();
  } finally {
    await app.close();
  }
});

test('방향을 확인해야 하는 봉제선은 그 사실을 먼저 알리고, 확인하면 질문이 나온다', async () => {
  const desktop = await startApp();
  const { page, app } = desktop;
  try {
    await importTemplate(desktop, 'ORILEGWB_AAMA.DXF');
    await page.getByRole('button', { name: '봉제선 확인은 방향 확인 뒤에' }).click();
    await page.getByRole('dialog', { name: '조각 상태' }).getByRole('button', { name: '닫기' }).click();
    await page.getByRole('button', { name: /^방향 확인/ }).click();
    const status = page.getByRole('dialog', { name: '조각 상태' });
    await status.getByRole('button', { name: /한 번에 선택|^추정한/ }).click();
    await status.getByRole('button', { name: '적용' }).click();
    await expect(page.getByRole('button', { name: '봉제선 확인 1개' })).toBeVisible();
  } finally {
    await app.close();
  }
});

test('원본에 있던 차이는 수정하기 전에 봉제선 확인 상자에서 볼 수 있다', async () => {
  const desktop = await startApp();
  const { page, app } = desktop;
  try {
    await importTemplate(desktop, 'SS17_M_POLO_REG_ASTM.DXF');
    await page.getByRole('button', { name: '봉제선 확인', exact: true }).click();
    const box = page.getByRole('dialog', { name: '봉제선 짝 확인' });
    await expect(box.getByRole('list', { name: '원본에 있던 차이' })).toContainText('3.1mm');
    await box.screenshot({ path: test.info().outputPath('originals.png') });
  } finally {
    await app.close();
  }
});

/** Makes the main process take long to save seam answers, as on a slow disk. */
const slowSeamSave = ({ app }: RunningApp) => app.evaluate(({ ipcMain }) => {
  type Handler = (...args: unknown[]) => unknown;
  const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })._invokeHandlers;
  const save = handlers.get('saveSeams')!;
  handlers.set('saveSeams', async (...args) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    return save(...args);
  });
});

test('저장이 느려도, 화면이 바뀐 뒤 바로 앱을 닫으면 확인한 짝이 남아 있다', async () => {
  const first = await startApp();
  try {
    await importTemplate(first, 'MEN_CLASSIC_TEE.DXF');
    await slowSeamSave(first);
    await first.page.getByRole('button', { name: '봉제선 확인 2개' }).click();
    const box = first.page.getByRole('dialog', { name: '봉제선 짝 확인' });
    await box.getByRole('radio').first().check();
    await box.getByRole('button', { name: '이 짝으로 확인' }).click();
    await expect(first.page.getByRole('button', { name: '봉제선 확인 1개' })).toBeVisible({ timeout: 15_000 });
  } finally {
    await first.app.close();
  }
  const second = await startApp(first.folder);
  try {
    await importTemplate(second, 'MEN_CLASSIC_TEE.DXF');
    await expect(second.page.getByRole('button', { name: '봉제선 확인 1개' })).toBeVisible();
  } finally {
    await second.app.close();
  }
});
