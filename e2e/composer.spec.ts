import { readFile } from 'node:fs/promises';

import { expect, test as base, type Page } from '@playwright/test';

import { startApp, type RunningApp } from './support/app';
import { dragArea, drawing, expectDraft, openPattern, question, removeArea } from './support/drawing';
import { chipBoxes, draftText, expectTextLayout } from './support/text-layout';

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

const toolbar = (page: Page) => page.getByLabel('도구 막대', { exact: true });
const panel = (page: Page) => page.getByRole('complementary', { name: '도우미' });
const selectedRoles = (page: Page) => drawing(page).locator('[data-part="edge"][data-selected="true"]')
  .evaluateAll(edges => [...new Set(edges.map(edge => edge.getAttribute('data-edge-role')))].sort());
const expectSelected = (page: Page, ...roles: string[]) => expect.poll(() => selectedRoles(page)).toEqual(roles);
const send = (page: Page) => page.getByRole('button', { name: '보내기', exact: true });

async function expectAreas(page: Page, count: number) {
  const buttons = panel(page).getByRole('button', { name: /^선택 영역(?: \d+)? 삭제$/ });
  const labels = panel(page).getByText(/^선택 영역(?: \d+)?$/);
  await expect(buttons).toHaveCount(count);
  await expect(labels).toHaveCount(count);
  for (let i = 1; i <= count; i++) {
    await expect(labels.nth(i - 1)).toBeVisible();
    await expect(removeArea(page, count === 1 ? undefined : i)).toBeVisible();
  }
}

test('selection is active at launch and works without clicking a tool', async ({ desktop }) => {
  const { page } = desktop;
  const askTool = page.getByRole('button', { name: '묻기', exact: true });
  await expect(askTool).toHaveCount(0);
  const select = page.getByRole('button', { name: '선택', exact: true });
  await expect(select).toHaveAttribute('aria-pressed', 'true');
  await openPattern(desktop);
  await expect(askTool).toHaveCount(0);
  await expect(select).toHaveAttribute('aria-pressed', 'true');
  await dragArea(page, 'front-shoulder');
  await expectAreas(page, 1);
  await expectSelected(page, 'front-shoulder');
  // The panel names the area but does not list the lengths of its lines.
  await expect(panel(page).getByRole('definition')).toHaveCount(0);
  await expect(panel(page).getByText('선택한 부분')).toHaveCount(0);
});

test('the attach button lights up under the pointer, sinks while pressed and stays lit while its menu is open', async ({ desktop }) => {
  const { page } = desktop;
  const button = panel(page).getByRole('button', { name: '첨부', exact: true });
  const background = () => button.evaluate((node) => getComputedStyle(node).backgroundColor);
  const width = async () => (await button.boundingBox())!.width;
  const [restingColor, restingWidth] = [await background(), await width()];

  await button.hover();
  await expect.poll(background).not.toBe(restingColor);
  await page.mouse.down();
  await expect.poll(width).toBeLessThan(restingWidth);
  await page.mouse.up();
  await expect.poll(width).toBe(restingWidth);

  await expect(page.getByRole('menu', { name: '첨부' })).toBeVisible();
  await page.mouse.move(10, 10);
  await expect.poll(background).not.toBe(restingColor);
  await page.keyboard.press('Escape');
  await expect.poll(background).toBe(restingColor);
});

test('the history button in the toolbar toggles the panel without a floating button', async ({ desktop }) => {
  const { page } = desktop;
  await openPattern(desktop);
  const history = page.getByRole('region', { name: '수정 이력' });
  const toggle = toolbar(page).getByRole('button', { name: '수정 이력', exact: true });
  await expect(history).toBeHidden();
  await toggle.click();
  await expect(history).toBeVisible();
  await toggle.click();
  await expect(history).toBeHidden();
  await expect(page.getByRole('button', { name: /수정 이력/ })).toHaveCount(1);
  const canvas = await drawing(page).boundingBox();
  expect(canvas).not.toBeNull();
  const floating = await page.getByRole('button').evaluateAll((buttons, box) =>
    buttons.filter(button => {
      const rect = button.getBoundingClientRect();
      return rect.right > box.x && rect.left < box.x + box.width &&
        rect.bottom > box.y && rect.top < box.y + box.height;
    }).map(button => button.ariaLabel || button.textContent), canvas!);
  expect(floating).toEqual(['축소', '확대', '전체 보기']);
  await toggle.click();
  await expect(history).toBeVisible();
});

async function expectToolbarSpacing(page: Page, collapsed: boolean) {
  const bar = toolbar(page);
  await expect(bar.getByRole('button', { name: '수정 이력' })).toBeVisible();
  await expect(bar.getByRole('button', { name: '원형' })).toBeVisible();
  const reopen = page.getByRole('button', { name: '대화 열기' });
  await expect(reopen).toBeVisible({ visible: collapsed });
  const tools = bar.getByRole('button');
  const buttons = await tools.or(reopen).evaluateAll(nodes => nodes.map(node => {
    const { left, right, top, bottom } = node.getBoundingClientRect();
    return { name: node.ariaLabel || node.textContent, left, right, top, bottom };
  }));
  const bounds = (await bar.boundingBox())!;
  const windowWidth = await page.evaluate(() => window.innerWidth);
  for (const [i, a] of buttons.entries()) {
    expect(a.right - a.left, a.name).toBeGreaterThan(0);
    expect(a.bottom - a.top, a.name).toBeGreaterThan(0);
    expect(a.left, a.name).toBeGreaterThanOrEqual(bounds.x);
    const right = a.name === '대화 열기' ? windowWidth : bounds.x + bounds.width;
    expect(a.right, a.name).toBeLessThanOrEqual(right);
    for (const b of buttons.slice(i + 1)) {
      const overlap = Math.min(a.right, b.right) > Math.max(a.left, b.left) &&
        Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
      expect(overlap, `${a.name} / ${b.name}`).toBe(false);
    }
  }
}

test('toolbar buttons fit the minimum window width with the chat open and closed', async ({ desktop }) => {
  const { app, page } = desktop;
  await openPattern(desktop);
  const width = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]!;
    const [minimum] = win.getMinimumSize();
    win.setSize(minimum!, win.getSize()[1]!);
    return minimum;
  });
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
  await expectToolbarSpacing(page, false);
  await panel(page).getByRole('button', { name: '창 접기' }).click();
  await expectToolbarSpacing(page, true);
});

async function selectShoulders(page: Page) {
  await dragArea(page, 'front-shoulder');
  await expectAreas(page, 1);
  await dragArea(page, 'back-shoulder', true);
  await expectAreas(page, 2);
}

for (const index of [1, 2]) {
  test(`removing area ${index} leaves just the other shoulder, which can also be removed`, async ({ desktop }) => {
    const { page } = desktop;
    await openPattern(desktop);
    await selectShoulders(page);
    await removeArea(page, index).click();
    await expectAreas(page, 1);
    await expectSelected(page, index === 1 ? 'back-shoulder' : 'front-shoulder');
    await removeArea(page).click();
    await expectAreas(page, 0);
    await expectSelected(page);
  });
}

test('a plain drag replaces both areas', async ({ desktop }) => {
  const { page } = desktop;
  await openPattern(desktop);
  await selectShoulders(page);
  await dragArea(page, 'front-neck');
  await expectAreas(page, 1);
  await expectSelected(page, 'front-neck');
});

test('Shift drag and Shift click in empty space preserve both selections', async ({ desktop }) => {
  const { page } = desktop;
  await openPattern(desktop);
  await selectShoulders(page);
  await dragArea(page, 'empty', true);
  await expectAreas(page, 2);
  await expectSelected(page, 'back-shoulder', 'front-shoulder');
  await drawing(page).click({ modifiers: ['Shift'], position: { x: 12, y: 12 } });
  await expectAreas(page, 2);
  await expectSelected(page, 'back-shoulder', 'front-shoulder');
});

test('Shift drag keeps the draft and sends both selected lines to Codex', async ({ desktop }) => {
  const { page, logPath } = desktop;
  await openPattern(desktop);
  const text = '두 어깨선을 비교해 주세요';
  await dragArea(page, 'front-shoulder');
  await expectAreas(page, 1);
  await page.keyboard.insertText(text);
  await dragArea(page, 'back-shoulder', true);
  await expectAreas(page, 2);
  await expectDraft(page, text);
  await send(page).click();
  await expect(page.getByRole('list', { name: '진단 항목', exact: true })).toBeVisible();

  const { text: prompt } = JSON.parse((await readFile(logPath, 'utf8')).trim()) as { text: string };
  expect(prompt).toContain(`사용자의 질문\n${text}`);
  // The complete measurements also contain both shoulders, even with no selection.
  const pattern = prompt.match(/패턴 정보\n(\{[\s\S]*?\n\})\n/);
  expect(pattern).not.toBeNull();
  const selected = JSON.parse(pattern![1]!)['사용자가 선택한 선'] as { 이름: string }[];
  expect(selected.map(row => row.이름).filter(name => name.startsWith('선택한 선: ')).sort())
    .toEqual(['선택한 선: 뒤어깨선', '선택한 선: 앞어깨선']);
});

/** The space below the box that holds the question and the send button. */
async function position(page: Page) {
  return question(page).evaluate(async input => {
    await document.fonts.ready;
    const aside = input.closest('aside')!;
    const bottom = aside.getBoundingClientRect().bottom;
    let box = input;
    while (!box.querySelector('[aria-label="보내기"]')) box = box.parentElement!;
    return { gap: bottom - box.getBoundingClientRect().bottom };
  });
}

test('the composer stays at the bottom before, during and after a conversation', async ({ desktop }) => {
  const { page } = desktop;
  const expectAtBottom = async () => {
    await expect.poll(async () => (await position(page)).gap).toBeLessThanOrEqual(24);
    expect((await position(page)).gap).toBeGreaterThanOrEqual(0);
  };
  await expectAtBottom();
  await openPattern(desktop);
  await expectAtBottom();
  await dragArea(page, 'front-shoulder');
  await expectAreas(page, 1);
  await expectAtBottom();
  await page.keyboard.insertText('어깨선이 맞나요?');
  await send(page).click();
  await expect(page.getByRole('list', { name: '진단 항목', exact: true })).toBeVisible();
  await expectAtBottom();
  await panel(page).getByRole('button', { name: '새 대화' }).click();
  await expectAtBottom();
});

// Establish the left margin before a selection can change the text field's width or indentation.
const textLeft = (page: Page) => question(page).evaluate(input => {
  const style = getComputedStyle(input);
  return input.getBoundingClientRect().left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
});

test('text follows a single area on line one and wraps to the left edge', async ({ desktop }) => {
  const { page } = desktop;
  await openPattern(desktop);
  const left = await textLeft(page);
  await dragArea(page, 'front-shoulder');
  await expectAreas(page, 1);
  await page.keyboard.insertText(draftText(36));
  await expectTextLayout(page, left);
});

test('wrapped areas and a scrolling draft share the same text layout', async ({ desktop }) => {
  const { page } = desktop;
  await openPattern(desktop);
  const left = await textLeft(page);
  const targets = ['front-shoulder', 'back-shoulder', 'front-neck', 'back-neck',
    'front-armhole', 'back-armhole', 'collar-attach'] as const;
  // Stop on the first wrap so the final chip has room for the first word beside it.
  for (const [i, edge] of targets.entries()) {
    await dragArea(page, edge, i > 0);
    await expectAreas(page, i + 1);
    const chips = await chipBoxes(page);
    if (chips.at(-1)!.top >= chips[0]!.bottom - 1) break;
  }
  const chips = await chipBoxes(page);
  expect(chips.at(-1)!.top).toBeGreaterThanOrEqual(chips[0]!.bottom - 1);
  await page.keyboard.insertText(draftText(360));
  await expectTextLayout(page, left);
  await expectTextLayout(page, left, 'one-line');
  await expectTextLayout(page, left, 'end');
  await expectTextLayout(page, left);
});
