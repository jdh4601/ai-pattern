import { patternEngine as engine } from '../core';
import { unwrap } from '../core/sample';
import { openConfirmed, rotated, templateText } from '../core/testing-templates';
import type { Adjustment } from '../shared/pattern';
import { coordinates, splitBlock } from './m0-dxf';
import { dist, GMX, POLO } from './m1f-f5-sleeve';

test.each([[POLO, 'SS17_M POLO REG SL1'], [GMX, 'GMX1016S18SS']])('%s — 전체를 90° 돌려 그려도 같은 결과다', (file, name) => {
  const source = templateText(file), turned = rotated(source, 3);
  for (const mm of [3, -3]) {
    const adjustment: Adjustment = { kind: 'change-sleeve-cap', mm, pieceNames: [name] };
    const out = unwrap(engine.exportDxf(unwrap(engine.preview(openConfirmed(source), adjustment)).after));
    const other = unwrap(engine.exportDxf(unwrap(engine.preview(openConfirmed(turned), adjustment)).after));
    const id = openConfirmed(source).pattern.pieces.find(p => p.name === name)!.id;
    const expected = coordinates(splitBlock(rotated(out, 3), id).text, 1), actual = coordinates(splitBlock(other, id).text, 1);
    expect(Math.max(...expected.map((p, i) => dist(p, actual[i]!)))).toBeLessThan(0.002);
  }
});

test('경계값과 잘못된 입력은 한국어 이유와 함께 거절한다', () => {
  const session = openConfirmed(templateText(POLO)), name = 'SS17_M POLO REG SL1';
  const refusal = (mm: number, pieceNames: readonly string[] = [name]) => {
    const result = engine.preview(session, { kind: 'change-sleeve-cap', mm, pieceNames });
    return result.ok ? 'ok' : result.error.message;
  };
  for (const mm of [0, Number.NaN, Number.POSITIVE_INFINITY]) expect(refusal(mm)).toContain('조정량');
  for (const mm of [10.001, -10.001]) expect(refusal(mm)).toContain('10mm까지만');
  expect(refusal(0.01)).toBe('ok');
  expect(refusal(2, [])).toContain('소매');
  expect(refusal(2, [name, name])).toContain('소매');
  expect(refusal(2, ['없는 조각'])).toContain('찾을 수 없습니다');
  expect(refusal(2, ['SS17_M POLO REG FR'])).not.toBe('ok');
});

const arm = (mm: number): Adjustment => ({ kind: 'change-armhole', basis: 'depth', mm });
const capOf = (mm: number, name = 'SS17_M POLO REG SL1'): Adjustment => ({ kind: 'change-sleeve-cap', mm, pieceNames: [name] });
const compound = (...steps: Adjustment[]): Adjustment => ({ kind: 'compound', steps } as Adjustment);

test.each([[POLO, 'SS17_M POLO REG SL1'], [GMX, 'GMX1016S18SS']])('%s — 암홀과 묶을 때의 거절과 경고', (file, name) => {
  const session = openConfirmed(templateText(file));
  const run = (a: Adjustment) => engine.preview(session, a);
  // M1F-maker-2.md allows a deeper armhole with a lower cap; the other two pairs stay refused.
  for (const [a, c] of [[2, 2], [-2, 2]] as const) {
    for (const adjustment of [compound(arm(a), capOf(c, name)), compound(capOf(c, name), arm(a))]) {
      const result = run(adjustment);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.message).toContain('묶을 수 없습니다');
    }
  }
  for (const adjustment of [compound(arm(2), capOf(-2, name)), compound(arm(-2), capOf(-2, name)), compound(capOf(-2, name), arm(-2))]) {
    const result = run(adjustment);
    console.log(name, JSON.stringify((adjustment as unknown as { steps: { kind: string; mm: number }[] }).steps.map(s => [s.kind, s.mm])), result.ok ? result.value.warnings.join('\n') : result.error.message);
  }
});
