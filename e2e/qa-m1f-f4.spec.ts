import { chmod, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { _electron as electron, expect, test } from '@playwright/test';

import { patternEngine as engine } from '../src/core';
import { unwrap } from '../src/core/sample';
import { templateText } from '../src/core/testing-templates';
import { splitBlock } from '../src/qa/m0-dxf';
import type { ArmholeAdjustment } from '../src/shared/pattern';
import { answerOpenDialog, answerSaveDialog, clickMenu } from './support/app';
import { ask } from './support/drawing';

const CASES: readonly (readonly [string, ArmholeAdjustment])[] = [
  ['암홀 깊이 3mm(소매 연동)', { kind: 'change-armhole', basis: 'depth', mm: 3 }],
  ['암홀 깊이 5mm(소매 수동)', { kind: 'change-armhole', basis: 'depth', mm: 5 }],
];

const analysis = {
  conversationTitle: 'F4 암홀 시험', heading: '암홀 깊이 조정', intro: '암홀 깊이를 비교합니다.', evidence: [],
  symptoms: [{ id: 'armhole', title: '암홀 수정 안 보기', summary: '암홀을 깊게 합니다.', checkPoint: '소매 연동을 확인하세요.', canModify: true }],
};
const advice = {
  summary: '소매 연동 안과 수동 안내 안을 비교합니다.', evidence: [],
  proposals: CASES.map(([title, adjustment]) => ({
    adjustment, title, guide: '암홀을 고칩니다', description: ['도면과 경고를 확인하세요.'], appliedSummary: `${title}을 적용했습니다.`, reason: 'F4 비교용 안입니다.',
  })),
};

async function start() {
  const folder = await mkdtemp(join(tmpdir(), 'qa-m1f-f4-'));
  const script = (await readFile(resolve('e2e/support/fake-codex.mjs'), 'utf8')).replace(
    "import { replyTo } from './replies.mjs';",
    `const replyTo = (_prompt, schema) => (schema.includes('raise-front-neck') ? ${JSON.stringify(advice)} : ${JSON.stringify(analysis)});`,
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

test('F4 암홀: 소매 연동과 소매 미맞춤 경고를 화면에 보이고 적용·실행 취소·내보내기가 된다', async () => {
  test.setTimeout(90_000);
  const { app, page, folder } = await start();
  try {
    const source = templateText('SS17_M_POLO_REG_ASTM.DXF');
    const file = join(folder, 'polo.dxf');
    await writeFile(file, source, 'latin1');
    await answerOpenDialog(app, file);
    await clickMenu(app, 'DXF 가져오기');

    await page.getByRole('button', { name: /조각 상태/ }).click();
    const statusDialog = page.getByRole('dialog', { name: '조각 상태' });
    await expect(statusDialog.getByRole('listitem', { name: 'SS17_M POLO REG FR' })).toContainText('암홀');
    await expect(statusDialog.getByRole('listitem', { name: 'SS17_M POLO REG FR' })).toContainText('품');
    await expect(statusDialog.getByRole('listitem', { name: 'SS17_M POLO REG SL1' })).toContainText('소매통');
    await statusDialog.getByRole('button', { name: '닫기' }).click();

    await ask(page, '암홀을 깊게 해 주세요');
    await page.getByRole('button', { name: /암홀 수정 안 보기/ }).click();

    const outlines = () => page.locator('[data-part="pattern-layer"] [data-part="outline"]').evaluateAll(
      (nodes) => nodes.map((node) => node.getAttribute('d')).join('|'));
    const session = unwrap(engine.open(source));

    // Proposal 1: depth +3mm (sleeve auto-matched)
    await expect(page.getByText(/소매산 높이와 소매부리는 그대로 두고 소매통/).first()).toBeVisible();
    const original = await outlines();
    await page.getByRole('group', { name: '선택한 해결안' }).getByRole('button', { name: '적용' }).click();
    await expect(page.getByText('패턴 적용 완료')).toBeVisible();
    const applied3 = await outlines();
    expect(applied3).not.toBe(original);
    await clickMenu(app, '실행 취소');
    await expect(page.getByText('패턴 적용 완료')).toHaveCount(0);
    await expect.poll(outlines).toBe(original);
    await clickMenu(app, '다시 실행');
    await expect.poll(outlines).toBe(applied3);
    await clickMenu(app, '실행 취소');
    await expect.poll(outlines).toBe(original);

    // Proposal 2: depth +5mm (sleeve NOT matched -> warning shown on screen, sleeve block unchanged in export)
    await page.getByRole('button', { name: '모두 비교' }).click();
    const compare = page.getByRole('dialog', { name: '해결안 비교' });
    await compare.getByRole('button', { name: /^해결안 2/ }).click();
    await expect(compare).toHaveCount(0);
    await expect(page.getByText(/소매산은 함께 고치지 못했습니다/).first()).toBeVisible();
    await expect(page.getByText(/24\.0cm → 24\.5cm/).first()).toBeVisible();
    await page.getByRole('group', { name: '선택한 해결안' }).getByRole('button', { name: '적용' }).click();
    await expect(page.getByText('패턴 적용 완료')).toBeVisible();
    const applied5 = await outlines();
    expect(applied5).not.toBe(original);

    const saved = join(folder, 'depth5.dxf');
    await answerSaveDialog(app, saved);
    await clickMenu(app, 'DXF 내보내기');
    await page.getByRole('button', { name: '내보내기', exact: true }).click();
    await page.getByRole('button', { name: '완료', exact: true }).click();
    const exported = await readFile(saved, 'latin1');
    const expected = unwrap(engine.exportDxf(unwrap(engine.preview(session, CASES[1]![1])).after));
    expect(exported === expected).toBe(true);
    expect(splitBlock(exported, 'SS17_M POLO REG SL1_50').text === splitBlock(source, 'SS17_M POLO REG SL1_50').text).toBe(true);

    await clickMenu(app, '실행 취소');
    await expect.poll(outlines).toBe(original);
  } finally {
    await app.close();
  }
});
