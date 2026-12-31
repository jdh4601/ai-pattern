import { expect, test, type Page } from '@playwright/test';

import { startApp, type RunningApp } from './support/app';
import { ask, openPattern, openSavedConversation } from './support/drawing';

const first = '암홀이 좁아 팔이 당겨요';
const second = '기장을 3cm 줄여 주세요';
const conversation = (page: Page) => page.getByTestId('conversation');

async function createConversation(desktop: RunningApp) {
  const { page } = desktop;
  await openPattern(desktop, 'jacket');
  await ask(page, first);
  await expect(conversation(page)).toContainText('카라 심지 두께와 원단 탄성 회복률을 확인하세요.');
  await ask(page, second);
  await page.getByRole('button', { name: /몸판 기장 3cm 줄이기/ }).click();
  await page.getByRole('group', { name: '선택한 해결안' }).getByRole('button', { name: '적용' }).click();
  const thread = conversation(page);
  await expect(thread.getByRole('status')).toHaveText('패턴 적용 완료');
  await expect(thread.getByText('74.0', { exact: true })).toHaveCount(2);
  return thread.innerText();
}

async function readConversation(page: Page, original: string) {
  await openSavedConversation(page, /재킷 기장 줄이기/);
  const thread = conversation(page);
  // Compare the complete rendered transcript, including the summaries and all measurement rows.
  await expect(thread).toHaveText(original, { useInnerText: true });
  const messages = thread.getByRole('article', { name: /^(내 질문|이전 답변|답변)$/ });
  await expect(messages).toHaveCount(4);
  await expect(messages).toContainText([first, '카라 심지 두께', second, '몸판 기장 3cm 줄이기']);
  const applied = thread.getByRole('status').filter({ hasText: '패턴 적용 완료' });
  const dimensions = thread.getByRole('heading', { name: '적용된 치수 (cm)' });
  const front = thread.locator('dt').filter({ hasText: 'Body_Front 기장' });
  const height = front.locator('xpath=following-sibling::dd');
  await expect(height).toContainText('74.0');
  for (const item of [...await messages.all(), applied, dimensions, front, height, thread.locator('dd').last()]) {
    await item.scrollIntoViewIfNeeded();
    await expect(item).toBeVisible();
    await expect(item).toBeInViewport();
  }
}

test('both exchanges and applied measurements can be read with and without the original DXF', async () => {
  const desktop = await startApp();
  const { app, page, folder } = desktop;
  let original: string;
  try {
    original = await createConversation(desktop);
    await page.getByRole('button', { name: '새 대화' }).click();
    await expect(conversation(page).getByRole('article')).toHaveCount(0);
    await readConversation(page, original);
  } finally {
    await app.close();
  }

  const restarted = await startApp(folder);
  try {
    await expect(restarted.page.getByText('열린 파일 없음')).toBeVisible();
    await readConversation(restarted.page, original);
    await expect(restarted.page.getByRole('status').filter({ hasText: 'jacket.dxf' }))
      .toContainText('jacket.dxf에서 나눈 대화');
    await expect(restarted.page.getByText('열린 파일 없음')).toBeVisible();
  } finally {
    await restarted.app.close();
  }
});
