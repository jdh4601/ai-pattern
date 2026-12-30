import { patternEngine as engine } from '../core';
import { unwrap } from '../core/sample';
import { rotated, templateText } from '../core/testing-templates';
import type { Adjustment, PatternSession, SingleAdjustment } from '../shared/pattern';
import { coordinates, splitBlock } from './m0-dxf';

// Everything here is measured again from the saved DXF text, not from the engine's own numbers.
// The upward direction of this file is tilted by 0.016 degrees from +X, which is 0.0014 mm over 5 mm.
const FR = 'SS17_M POLO REG FR', BK = 'SS17_M POLO REG BK', SLEEVE = 'SS17_M POLO REG SL1';
const source = templateText('SS17_M_POLO_REG_ASTM.DXF');
const open = (text = source) => unwrap(engine.open(text, { size: '50' }));
const save = (session: PatternSession, adjustment: Adjustment) =>
  unwrap(engine.exportDxf(unwrap(engine.preview(session, adjustment)).after));
const outline = (text: string, name: string) => coordinates(splitBlock(text, `${name}_50`).text, 1);

/** Movement of every outline point along the upward direction (+X in this file) and across it. */
function moves(saved: string, name: string) {
  const before = outline(source, name), after = outline(saved, name);
  expect(after).toHaveLength(before.length);
  return after.map((p, i) => ({ up: p.x - before[i]!.x, across: p.y - before[i]!.y, height: before[i]!.x }));
}

const perimeter = (points: readonly { x: number; y: number }[]) => points.reduce((sum, p, i) => {
  const next = points[(i + 1) % points.length]!;
  return sum + Math.hypot(next.x - p.x, next.y - p.y);
}, 0);

test.each([5, -5])('F1 %dmm: 어깨 끝은 그만큼만 위아래로 움직이고, 아랫부분은 고정된다', mm => {
  const all = moves(save(open(), { kind: 'change-shoulder-slope', mm, pieceNames: [FR] }), FR);
  const tip = all.filter(m => Math.abs(m.up - mm) < 0.001);
  expect(tip.length).toBeGreaterThan(0);
  for (const m of tip) expect(Math.abs(m.across)).toBeLessThan(0.002);
  for (const m of all) expect(Math.abs(m.up)).toBeLessThanOrEqual(Math.abs(mm) + 0.001);
  for (const m of all.filter(x => x.height < 498)) expect(Math.hypot(m.up, m.across)).toBeLessThan(0.001);
});

test.each([5, -5])('F3 %dmm: 옆으로는 움직이지 않고, 겨드랑이 아래는 고정된다. 소매산은 암홀만큼 변한다', mm => {
  const saved = save(open(), { kind: 'change-body-balance', mm, pieceNames: [FR] });
  const all = moves(saved, FR);
  expect(Math.max(...all.map(m => m.up * Math.sign(mm)))).toBeCloseTo(Math.abs(mm), 3);
  for (const m of all) expect(Math.abs(m.across)).toBeLessThan(0.002);
  for (const m of all.filter(x => x.height < 498)) expect(Math.abs(m.up)).toBeLessThan(0.001);
  const cap = perimeter(outline(saved, SLEEVE)) - perimeter(outline(source, SLEEVE));
  expect(cap).toBeCloseTo(4.96 * Math.sign(mm), 1);
});

test.each([5, -5])('F2 %dmm: 앞에서 뺀 둘레만큼 뒤에 더한다', mm => {
  const saved = save(open(), { kind: 'shift-shoulder-seam', mm, pieceNames: [FR, BK] });
  const change = (name: string) => perimeter(outline(saved, name)) - perimeter(outline(source, name));
  // Neck and armhole each give or take `mm`; the two shoulder lines change alike.
  expect(change(FR) + change(BK)).toBeCloseTo(2 * (change(FR) + 2 * mm), 1);
  expect(change(BK) - change(FR)).toBeCloseTo(4 * mm, 1);
});

test.each([5, -5])('F2 %dmm: 모양이 바뀌지 않은 소매 블록은 원본과 바이트까지 같다', mm => {
  const saved = save(open(), { kind: 'shift-shoulder-seam', mm, pieceNames: [FR, BK] });
  expect(splitBlock(saved, `${SLEEVE}_50`).text === splitBlock(source, `${SLEEVE}_50`).text).toBe(true);
});

const STEPS: readonly SingleAdjustment[] = [
  { kind: 'change-body-balance', mm: 5, pieceNames: [FR] },
  { kind: 'change-shoulder-slope', mm: -3, pieceNames: [FR, BK] },
  { kind: 'shift-shoulder-seam', mm: 3, pieceNames: [FR, BK] },
  { kind: 'change-length', mm: 10, pieceNames: [FR, BK] },
];

test.each([2, 3, 4])('F6 %d개 묶음은 저장하고 다시 열며 하나씩 적용한 결과와 바이트까지 같다', count => {
  const steps = STEPS.slice(0, count);
  const oneByOne = steps.reduce((text, step) => save(open(text), step), source);
  expect(save(open(), { kind: 'compound', steps }) === oneByOne).toBe(true);
});

test.each([0, 1, 2, 3])('F6 %d번째 단계가 안 되면 전체가 거절되고 단계와 이유를 알린다', bad => {
  const session = open();
  const steps = STEPS.map((step, i) => (i === bad ? { ...step, mm: 1000 } : step));
  expect(engine.preview(session, { kind: 'compound', steps })).toMatchObject({
    ok: false, error: { message: expect.stringMatching(new RegExp(`^${bad + 1}번째 수정.*묶음 전체를 적용하지 않았습니다`)) },
  });
  expect(session.source === source).toBe(true);
});

test.each(['change-shoulder-slope', 'change-body-balance', 'shift-shoulder-seam'] as const)(
  '%s — 가로 도면에서도 같은 결과이고, 0·NaN·10mm 초과는 거절한다', kind => {
    const adjustment = { kind, mm: 5, pieceNames: kind === 'shift-shoulder-seam' ? [FR, BK] : [FR] };
    const turned = save(open(rotated(source, 1)), adjustment);
    for (const name of [FR, BK, SLEEVE]) {
      const expected = outline(rotated(save(open(), adjustment), 1), name);
      outline(turned, name).forEach((p, i) => {
        expect(Math.hypot(p.x - expected[i]!.x, p.y - expected[i]!.y)).toBeLessThan(0.001);
      });
    }
    for (const mm of [0, NaN, Infinity, 10.001, -10.001]) {
      expect(engine.preview(open(), { ...adjustment, mm }).ok).toBe(false);
    }
  },
);
