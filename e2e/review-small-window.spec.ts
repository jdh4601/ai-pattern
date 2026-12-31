import { resolve } from 'node:path';

import { expect, test as base, type Locator, type Page } from '@playwright/test';

import { answerOpenDialog, clickMenu, startApp, type RunningApp } from './support/app';
import { ask, dragArea, openPattern } from './support/drawing';

const test = base.extend<{ desktop: RunningApp }>({
  desktop: async ({}, use) => {
    const desktop = await startApp();
    try {
      await use(desktop);
    } finally {
      await desktop.app.close();
    }
  },
});

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const decision = (page: Page) => page.getByRole('region', { name: '해결안 결정' });
const original = (page: Page) => button(page, '원래 모양 보기');

async function resize({ app }: RunningApp, width: number, height: number) {
  await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]!.setContentSize(w!, h!), [width, height]);
}

async function openTemplate({ app, page }: RunningApp, file: string) {
  await answerOpenDialog(app, resolve('templates', file));
  await clickMenu(app, 'DXF 가져오기');
  await expect(page.locator('[data-part="pattern-layer"] [data-part="outline"]').first()).toBeAttached();
}

async function review(desktop: RunningApp) {
  await openPattern(desktop);
  await ask(desktop.page, '카라가 처져요');
  await desktop.page.getByRole('button', { name: /달림선/ }).click();
  await decision(desktop.page).waitFor();
}

/** The middle of the element is inside the window and receives the click itself. */
const isReachable = (locator: Locator) => locator.evaluate((node) => {
  const { x, y, width, height } = node.getBoundingClientRect();
  return node.contains(document.elementFromPoint(x + width / 2, y + height / 2))
    && node.contains(document.elementFromPoint(x + 2, y + height / 2))
    && node.contains(document.elementFromPoint(x + width - 3, y + height / 2));
});

for (const next of ['다음 안', '다음 해결안']) {
  test(`Enter on "${next}" stops at the last solution and does not apply it`, async ({ desktop }) => {
    const { page } = desktop;
    await review(desktop);
    await button(page, next).focus();
    for (let press = 0; press < 4; press++) await page.keyboard.press('Enter');
    await expect(button(page, next)).toBeDisabled();
    await expect(decision(page)).toBeVisible();
    await expect(page.getByText('패턴 적용 완료')).toHaveCount(0);
  });
}

test('the original shape stays on when the drawing changes its size, and the status bar says so', async ({ desktop }) => {
  const { app, page } = desktop;
  await review(desktop);
  await original(page).click();
  await expect(page.getByText('원래 모양입니다. 적용하면 선택한 수정안으로 바뀝니다')).toBeVisible();
  await resize(desktop, 1100, 700);
  await clickMenu(app, '수정 이력 보기/숨기기');
  await expect(page.getByRole('region', { name: '수정 이력' })).toBeVisible();
  await expect(original(page)).toHaveAttribute('aria-pressed', 'true');
  await button(page, '다음 안').click();
  await expect(original(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('주황색 선이 수정될 모양입니다. 적용을 누르면 바뀝니다')).toBeVisible();
});

test('a notice leaves the zoom buttons and the question box free', async ({ desktop }) => {
  const { page } = desktop;
  await resize(desktop, 1100, 700);
  await openTemplate(desktop, 'GMH2446F17_INCLALLOWANCE_AAMA.DXF');
  await expect(page.getByRole('status').getByRole('button', { name: '닫기' })).toBeVisible();
  for (const name of ['축소', '확대', '전체 보기', '첨부']) expect(await isReachable(button(page, name)), name).toBe(true);
});

test('all review buttons can be used between the history and the seam box', async ({ desktop }) => {
  const { app, page } = desktop;
  await resize(desktop, 1100, 700);
  await openTemplate(desktop, 'SS17_M_POLO_REG_ASTM.DXF');
  await ask(page, '[UI2:SS17-ARMHOLE] 암홀 깊이');
  await page.getByRole('button', { name: /암홀 깊이/ }).click();
  await decision(page).waitFor();
  await clickMenu(app, '수정 이력 보기/숨기기');
  await button(page, '봉제선 확인').click();
  const inBox = (name: string) => decision(page).getByRole('button', { name, exact: true });
  for (const target of [inBox('취소'), inBox('적용'), original(page), button(page, '축소'), button(page, '확대'), button(page, '전체 보기')]) {
    await expect.poll(() => isReachable(target)).toBe(true);
  }
  await expect(decision(page).getByText(/^암홀/)).toBeVisible();
});

test('direction marks of neighbouring pieces do not cover each other', async ({ desktop }) => {
  const { page } = desktop;
  await resize(desktop, 1100, 700);
  await openTemplate(desktop, 'clo-pattern.dxf');
  await page.getByRole('dialog').first().waitFor();
  await page.keyboard.press('Escape');
  await button(page, '전체 보기').click();
  const covered = () => page.locator('[data-part="up-mark"]').evaluateAll((marks) => {
    const boxes = marks.map((mark) => mark.getBoundingClientRect());
    return boxes.filter((a, i) => boxes.some((b, j) => j < i && a.left < b.right && a.right > b.left && a.top + 2 < b.bottom && a.bottom - 2 > b.top)).length;
  });
  await expect(page.locator('[data-part="up-mark"]').first()).toBeVisible();
  await expect.poll(covered).toBe(0);
  for (let i = 0; i < 5 && await button(page, '축소').isEnabled(); i++) await button(page, '축소').click();
  await expect.poll(covered).toBe(0);
});

test('a click on the label of a selected area puts the cursor into the question', async ({ desktop }) => {
  const { page } = desktop;
  await openPattern(desktop);
  await dragArea(page, 'front-neck');
  const input = page.getByRole('textbox', { name: '질문' });
  await input.blur();
  const label = (await page.locator('[data-selection-chip]').first().boundingBox())!;
  await page.mouse.click(label.x + 12, label.y + label.height / 2);
  await expect(input).toBeFocused();
});
