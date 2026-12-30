import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, type Page } from '@playwright/test';

import { garment, jacket } from '../../src/core/sample';
import { answerOpenDialog, clickMenu, type RunningApp } from './app';

export const drawing = (page: Page) => page.getByRole('img', { name: '패턴 도면' });
export const question = (page: Page) => page.getByRole('textbox', { name: '질문' });
export const removeArea = (page: Page, index?: number) => page.getByRole('button', {
  name: index === undefined ? '선택 영역 삭제' : `선택 영역 ${index} 삭제`, exact: true,
});

/** The front and the side panel do not prove which end is up. Every suggested direction is confirmed in one step. */
export async function confirmDirections(page: Page) {
  await page.getByRole('button', { name: /^방향 확인/ }).click();
  const dialog = page.getByRole('dialog', { name: '조각 상태' });
  await dialog.getByRole('button', { name: /^추정한/ }).click();
  await dialog.getByRole('button', { name: '적용' }).click();
  await expect(dialog).toHaveCount(0);
}

export async function openPattern({ app, page, folder }: RunningApp, sample: 'demo' | 'jacket' = 'demo') {
  const path = join(folder, sample + '.dxf');
  await writeFile(path, sample === 'demo' ? garment() : jacket(), 'latin1');
  await answerOpenDialog(app, path);
  await clickMenu(app, 'DXF 가져오기');
  await expect(page.getByText('Demo', { exact: true }).first()).toBeVisible();
  if (sample === 'jacket') await confirmDirections(page);
  return path;
}

export async function ask(page: Page, text: string) {
  await question(page).fill(text);
  await page.getByRole('button', { name: '보내기', exact: true }).click();
}

export async function openSavedConversation(page: Page, title: RegExp) {
  await page.getByRole('button', { name: '대화 기록' }).click();
  const history = page.getByRole('group', { name: '대화 기록' });
  await history.getByRole('button', { name: title }).click();
}

export async function expectDraft(page: Page, text: string) {
  const input = question(page);
  if (await input.evaluate(node => node instanceof HTMLTextAreaElement)) {
    await expect(input).toHaveValue(text);
  } else {
    await expect(input).toContainText(text);
  }
}

type Target = 'front-shoulder' | 'back-shoulder' | 'front-neck' | 'back-neck'
  | 'front-armhole' | 'back-armhole' | 'collar-attach' | 'empty';

// Target the displayed curve itself, including all SVG transforms and the current panel widths.
export async function dragArea(page: Page, target: Target, shift = false) {
  const canvas = drawing(page);
  const { x, y } = target === 'empty'
    ? await canvas.evaluate(node => {
        const { left, bottom } = node.getBoundingClientRect();
        return { x: left + 20, y: bottom - 20 };
      })
    : await canvas.locator(`[data-part="edge"][data-edge-role="${target}"]`).evaluate(node => {
        if (!(node instanceof SVGPathElement)) throw new Error('Expected a drawn edge');
        const point = node.getPointAtLength(node.getTotalLength() / 2).matrixTransform(node.getScreenCTM()!);
        return { x: point.x, y: point.y };
      });

  if (shift) await page.keyboard.down('Shift');
  try {
    await page.mouse.move(x - 4, y - 4);
    await page.mouse.down();
    await page.mouse.move(x + 4, y + 4, { steps: 5 });
    await page.mouse.up();
  } finally {
    if (shift) await page.keyboard.up('Shift');
  }
}
