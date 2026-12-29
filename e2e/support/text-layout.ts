import { expect, type Page } from '@playwright/test';

import { question } from './drawing';

export async function chipBoxes(page: Page) {
  const buttons = page.getByRole('button', { name: /^선택 영역(?: \d+)? 삭제$/ });
  return buttons.evaluateAll(nodes => nodes.map(button => {
    let chip = button;
    while (!chip.textContent?.includes('선택 영역')) chip = chip.parentElement!;
    const label = [...chip.querySelectorAll('*')].find(child => child.textContent?.includes('선택 영역')) ?? chip;
    const { fontSize, lineHeight } = getComputedStyle(label);
    const { left, right, top, bottom } = chip.getBoundingClientRect();
    return { left, right, top, bottom, fontSize, lineHeight };
  }));
}

// Chromium's line boxes include the native textarea editor, whose text isn't in the page DOM.
// Use a distinctive repeated word to identify the draft, even after automatic wrapping.
export const draftText = (words: number) => '가나 '.repeat(words).trim();

async function textRows(page: Page) {
  const scale = await page.evaluate(() => window.devicePixelRatio);
  const session = await page.context().newCDPSession(page);
  try {
    const { layoutTreeNodes } = await session.send('DOMSnapshot.getSnapshot', {
      computedStyleWhitelist: [], includeUserAgentShadowTree: true,
    });
    const boxes = layoutTreeNodes.filter(node => node.layoutText?.includes('가나'))
      .flatMap(node => node.inlineTextNodes ?? [])
      // Unlike getBoundingClientRect, the snapshot counts device pixels.
      .map(({ boundingBox: { x, y, width, height } }) => ({ x: x / scale, y: y / scale, width: width / scale, height: height / scale }));
    expect(boxes.length, 'rendered question fragments').toBeGreaterThan(1);
    const rows = new Map<number, { left: number; right: number; top: number; bottom: number }>();
    for (const { x, y, width, height } of boxes) {
      const row = rows.get(y);
      rows.set(y, {
        left: Math.min(x, row?.left ?? x), right: Math.max(x + width, row?.right ?? x),
        top: y, bottom: y + height,
      });
    }
    return [...rows.values()].sort((a, b) => a.top - b.top);
  } finally {
    await session.detach();
  }
}

type ScrollPosition = 'top' | 'one-line' | 'end';

async function scrollDraft(page: Page, position: ScrollPosition) {
  return question(page).evaluate(async (input, where) => {
    await document.fonts.ready;
    const { fontSize, lineHeight } = getComputedStyle(input);
    const step = parseFloat(lineHeight) || 1.2 * parseFloat(fontSize);
    let box = input;
    while (box.scrollHeight <= box.clientHeight || !/auto|scroll/.test(getComputedStyle(box).overflowY)) {
      if (!box.parentElement || box.parentElement.matches('aside')) break;
      box = box.parentElement;
    }
    box.scrollTop = where === 'end' ? box.scrollHeight : where === 'one-line' ? step : 0;
    await new Promise(requestAnimationFrame);
    const { top, bottom } = box.getBoundingClientRect();
    return { top, bottom, offset: box.scrollTop, fontSize, lineHeight };
  }, position);
}

export async function expectTextLayout(page: Page, left: number, position: ScrollPosition = 'top') {
  const view = await scrollDraft(page, position);
  if (position !== 'top') expect(view.offset, 'the draft actually scrolled').toBeGreaterThan(0);
  const chips = await chipBoxes(page);
  const rows = await textRows(page);
  const visible = rows.filter(row => row.bottom > view.top && row.top < view.bottom);
  expect(visible.length).toBeGreaterThanOrEqual(2);
  if (position === 'top') {
    expect(chips.length).toBeGreaterThan(0);
    for (const chip of chips) {
      expect(chip.fontSize).toBe(view.fontSize);
      expect(chip.lineHeight).toBe(view.lineHeight);
    }
    const last = chips.at(-1)!;
    const first = rows[0]!;
    expect(visible[0]).toEqual(first);
    expect(Math.abs((first.top + first.bottom - last.top - last.bottom) / 2)).toBeLessThanOrEqual(3);
    expect(first.left - last.right).toBeGreaterThanOrEqual(-1);
    expect(first.left - last.right).toBeLessThanOrEqual(12);
  } else if (position === 'end') {
    expect(visible.at(-1)).toEqual(rows.at(-1));
  }
  for (const row of visible) {
    if (position === 'end' || row !== rows[0]) expect(Math.abs(row.left - left)).toBeLessThanOrEqual(3);
    for (const chip of chips) {
      const overlapX = Math.min(row.right, chip.right) - Math.max(row.left, chip.left);
      const overlapY = Math.min(row.bottom, chip.bottom, view.bottom) - Math.max(row.top, chip.top, view.top);
      expect(Math.min(overlapX, overlapY), 'selection covers draft text').toBeLessThanOrEqual(1);
    }
  }
}
