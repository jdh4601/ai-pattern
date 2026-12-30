import { expect, test as base, type Locator, type Page } from '@playwright/test';

import { startApp, type RunningApp } from './support/app';
import { dragArea, openPattern, question } from './support/drawing';
import { draftText } from './support/text-layout';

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

const send = (page: Page) => page.getByRole('button', { name: '보내기', exact: true });
const diagnosisList = (page: Page) => page.getByRole('list', { name: '진단 항목', exact: true });

interface RowBox { left: number; right: number; top: number; bottom: number }

async function measureBubble(bubble: Locator) {
  return bubble.evaluate(async (article) => {
    await document.fonts.ready;
    const body = article.querySelector('p')!;
    const bodyRect = body.getBoundingClientRect();
    const chips = [...article.querySelectorAll('[data-selection-chip]')].map((chip) => {
      const { left, right, top, bottom } = chip.getBoundingClientRect();
      return { text: chip.textContent ?? '', left, right, top, bottom };
    });
    const textEl = article.querySelector('[data-question-text]')!;
    const textStyle = getComputedStyle(textEl);
    const range = document.createRange();
    range.selectNodeContents(textEl);
    const rows = new Map<number, RowBox>();
    for (const rect of [...range.getClientRects()]) {
      if (rect.width <= 0 || rect.height <= 0) continue;
      const key = Math.round(rect.top);
      const row = rows.get(key);
      rows.set(key, {
        left: Math.min(rect.left, row?.left ?? rect.left),
        right: Math.max(rect.right, row?.right ?? rect.right),
        top: Math.min(rect.top, row?.top ?? rect.top),
        bottom: Math.max(rect.bottom, row?.bottom ?? rect.bottom),
      });
    }
    return {
      bodyLeft: bodyRect.left,
      bodyRight: bodyRect.right,
      chips,
      rows: [...rows.values()].sort((a, b) => a.top - b.top),
      userSelect: textStyle.userSelect,
      text: textEl.textContent ?? '',
    };
  });
}

function expectInlineWithLastChip(layout: Awaited<ReturnType<typeof measureBubble>>, expectedChips: readonly string[]) {
  expect(layout.chips.map((chip) => chip.text)).toEqual(expectedChips);
  expect(layout.rows.length).toBeGreaterThanOrEqual(1);
  const last = layout.chips.at(-1)!;
  const first = layout.rows[0]!;
  expect(Math.abs((first.top + first.bottom - last.top - last.bottom) / 2)).toBeLessThanOrEqual(4);
  expect(first.left - last.right).toBeGreaterThanOrEqual(1);
  expect(first.left - last.right).toBeLessThanOrEqual(12);
  for (const row of layout.rows.slice(1)) {
    expect(Math.abs(row.left - layout.bodyLeft)).toBeLessThanOrEqual(3);
  }
  for (const row of layout.rows) {
    for (const chip of layout.chips) {
      const overlapX = Math.min(row.right, chip.right) - Math.max(row.left, chip.left);
      const overlapY = Math.min(row.bottom, chip.bottom) - Math.max(row.top, chip.top);
      expect(Math.min(overlapX, overlapY), 'selection overlaps bubble text').toBeLessThanOrEqual(1);
    }
  }
}

test('sent bubble keeps 2 selection chips inline with text and stays the same in past conversation', async ({ desktop }) => {
  const { page } = desktop;
  await openPattern(desktop);
  await dragArea(page, 'front-shoulder');
  await dragArea(page, 'back-shoulder', true);
  await page.keyboard.insertText(draftText(20));
  await send(page).click();
  await expect(diagnosisList(page)).toBeVisible();

  const bubble = page.getByRole('article', { name: '내 질문' });
  const layout = await measureBubble(bubble);
  expectInlineWithLastChip(layout, ['선택 영역 1', '선택 영역 2']);
  expect(layout.rows.length).toBeGreaterThanOrEqual(2);
  expect(layout.userSelect).toBe('text');

  // A follow-up moves the first bubble into the earlier conversation list with the same layout.
  await question(page).fill('이어서 확인해 주세요');
  await send(page).click();
  await expect(page.getByRole('region', { name: '이전 대화' })).toBeVisible();
  const pastBubble = page.getByRole('region', { name: '이전 대화' }).getByRole('article', { name: '내 질문' }).first();
  const pastLayout = await measureBubble(pastBubble);
  expectInlineWithLastChip(pastLayout, ['선택 영역 1', '선택 영역 2']);
});

test('sent bubble keeps wrapped chips, inline first line, and explicit line breaks', async ({ desktop }) => {
  const { page } = desktop;
  await openPattern(desktop);
  // Select 6 areas so the chips wrap onto a second line even in the sent bubble (which has no remove buttons),
  // while leaving room on line 2 for the first line of text right beside the last chip.
  const targets = ['front-shoulder', 'back-shoulder', 'front-neck', 'back-neck',
    'front-armhole', 'back-armhole'] as const;
  for (const [i, edge] of targets.entries()) {
    await dragArea(page, edge, i > 0);
    await expect(page.getByRole('button', { name: /^선택 영역(?: \d+)? 삭제$/ })).toHaveCount(i + 1);
  }
  await page.keyboard.insertText('첫 줄');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.insertText('둘째 줄');
  await send(page).click();
  await expect(diagnosisList(page)).toBeVisible();

  const bubble = page.getByRole('article', { name: '내 질문' });
  const layout = await measureBubble(bubble);
  const expected = Array.from({ length: targets.length }, (_, i) => `선택 영역 ${i + 1}`);
  expectInlineWithLastChip(layout, expected);
  expect(layout.text).toBe('첫 줄\n둘째 줄');
  expect(layout.rows).toHaveLength(2);
  expect(layout.chips.at(-1)!.top).toBeGreaterThanOrEqual(layout.chips[0]!.bottom - 1);
});
