import { chmod, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { _electron as electron, expect, test } from '@playwright/test';

import { patternEngine as engine } from '../src/core';
import { unwrap } from '../src/core/sample';
import { templateText } from '../src/core/testing-templates';
import type { Adjustment } from '../src/shared/pattern';
import { answerOpenDialog, answerSaveDialog, clickMenu } from './support/app';
import { ask, openSavedConversation } from './support/drawing';

const FR = 'SS17_M POLO REG FR', BK = 'SS17_M POLO REG BK';
const balance = { kind: 'change-body-balance', mm: 5, pieceNames: [FR] } as const;
const slope = { kind: 'change-shoulder-slope', mm: -3, pieceNames: [FR, BK] } as const;
const seam = { kind: 'shift-shoulder-seam', mm: 3, pieceNames: [FR, BK] } as const;
const CASES: readonly (readonly [string, Adjustment])[] = [
  ['어깨 경사 안', slope], ['어깨선 위치 안', seam], ['기장 밸런스 안', balance],
  ['묶음 안', { kind: 'compound', steps: [balance, slope, seam] }],
];

const analysis = {
  conversationTitle: '가봉 수정 시험', heading: '어깨와 앞길 확인', intro: '여러 안을 비교할 수 있습니다.', evidence: [],
  symptoms: [{ id: 'fit', title: '가봉 수정 안 보기', summary: '어깨를 확인합니다.', checkPoint: '가봉을 확인하세요.', canModify: true }],
};
const advice = {
  summary: '네 가지 안을 비교합니다.', evidence: [],
  proposals: CASES.map(([title, adjustment]) => ({
    adjustment, title, guide: '어깨를 고칩니다', description: ['도면을 확인하세요.'], appliedSummary: `${title}을 적용했습니다.`, reason: '비교용 안입니다.',
  })),
};

/** The shared fake CLI with other answers, written next to the profile so that no shared file changes. */
async function start(answer: object = advice) {
  const folder = await mkdtemp(join(tmpdir(), 'qa-m1f-'));
  const script = (await readFile(resolve('e2e/support/fake-codex.mjs'), 'utf8')).replace(
    "import { replyTo } from './replies.mjs';",
    `const replyTo = (_prompt, schema) => (schema.includes('raise-front-neck') ? ${JSON.stringify(answer)} : ${JSON.stringify(analysis)});`,
  );
  const codex = join(folder, 'codex.mjs');
  await writeFile(codex, script);
  await chmod(codex, 0o755);
  const { ANTHROPIC_API_KEY: _key, OPENAI_API_KEY: _openai, ...env } = process.env as Record<string, string>;
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${join(folder, 'profile')}`],
    env: { ...env, AI_PATTERN_CODEX_PATH: codex, AI_PATTERN_AGY_PATH: '' },
  });
  const page = await app.firstWindow();
  await page.getByRole('img', { name: '패턴 도면' }).waitFor();
  return { app, page, folder };
}

test('F1·F2·F3·F6 안을 화면에서 적용하고 한 번에 취소하며, 저장한 도면과 대화가 다시 열린다', async () => {
  test.setTimeout(90_000);
  const { app, page, folder } = await start();
  try {
    const source = templateText('SS17_M_POLO_REG_ASTM.DXF');
    const file = join(folder, 'polo.dxf');
    await writeFile(file, source, 'latin1');
    await answerOpenDialog(app, file);
    await clickMenu(app, 'DXF 가져오기');
    await ask(page, '가봉 수정안을 비교해 주세요');
    await page.getByRole('button', { name: /가봉 수정 안 보기/ }).click();
    const compare = page.getByRole('button', { name: '모두 비교' });
    const dialog = page.getByRole('dialog', { name: '해결안 비교' });
    const cards = dialog.getByRole('button', { name: /^해결안 \d+/ });
    const outlines = () => page.locator('[data-part="pattern-layer"] [data-part="outline"]').evaluateAll(
      (nodes) => nodes.map((node) => node.getAttribute('d')).join('|'));
    const session = unwrap(engine.open(source));
    for (const [i, [title, adjustment]] of CASES.entries()) {
      await compare.click();
      await expect(cards).toHaveCount(CASES.length);
      await cards.nth(i).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByRole('complementary', { name: '도우미' }).getByText(`${i + 1} / ${CASES.length}`, { exact: true }), title).toBeVisible();
      const original = await outlines();
      await page.getByRole('group', { name: '선택한 해결안' }).getByRole('button', { name: '적용' }).click();
      await expect(page.getByText('패턴 적용 완료'), title).toBeVisible();
      const applied = await outlines();
      expect(applied, title).not.toBe(original);
      await clickMenu(app, '실행 취소');
      await expect(page.getByText('패턴 적용 완료'), title).toHaveCount(0);
      await expect.poll(outlines, { message: title }).toBe(original);
      await clickMenu(app, '다시 실행');
      await expect.poll(outlines, { message: title }).toBe(applied);
      const saved = join(folder, `case-${i}.dxf`);
      await answerSaveDialog(app, saved);
      await clickMenu(app, 'DXF 내보내기');
      await page.getByRole('button', { name: '내보내기', exact: true }).click();
      await page.getByRole('button', { name: '완료', exact: true }).click();
      const expected = unwrap(engine.exportDxf(unwrap(engine.preview(session, adjustment)).after));
      expect((await readFile(saved, 'latin1')) === expected, `${title}: 저장 파일이 엔진 결과와 같음`).toBe(true);
      await clickMenu(app, '실행 취소');
      await expect.poll(outlines, { message: title }).toBe(original);
    }
    expect(await readFile(file, 'latin1') === source).toBe(true);
    await page.getByRole('button', { name: '새 대화' }).click();
    await openSavedConversation(page, /가봉 수정 시험/);
    await compare.click();
    await expect(cards).toHaveCount(CASES.length);
    await cards.nth(3).click();
    await page.getByRole('group', { name: '선택한 해결안' }).getByRole('button', { name: '적용' }).click();
    await expect(page.getByText('패턴 적용 완료')).toBeVisible();
  } finally {
    await app.close();
  }
});

test('한 단계라도 안 되는 묶음은 적용할 수 없고 도면이 그대로다', async () => {
  const steps = [balance, { ...slope, mm: 10, pieceNames: [FR] }] as const;
  const { app, page, folder } = await start({ ...advice, proposals: [{ ...advice.proposals[3], adjustment: { kind: 'compound', steps } }] });
  try {
    const file = join(folder, 'polo.dxf');
    await writeFile(file, templateText('SS17_M_POLO_REG_ASTM.DXF'), 'latin1');
    await answerOpenDialog(app, file);
    await clickMenu(app, 'DXF 가져오기');
    await ask(page, '가봉 수정안을 비교해 주세요');
    await page.getByRole('button', { name: /가봉 수정 안 보기/ }).click();
    await expect(page.getByText(/묶음 전체를 적용하지 않았습니다/).first()).toBeVisible();
    await expect(page.getByRole('group', { name: '선택한 해결안' }).getByRole('button', { name: '적용' })).toHaveCount(0);
  } finally {
    await app.close();
  }
});
