import type { Adjustment, SingleAdjustment } from '../shared/pattern';
import { patternEngine as engine } from './index';
import { unwrap } from './sample';
import { openTemplate, pieceEnding } from './testing-templates';

const compound = (...steps: SingleAdjustment[]): Adjustment => ({ kind: 'compound', steps });

describe.each(['SS17_M_POLO_REG_ASTM.DXF', 'GMX1016S18_AAMA.DXF'])('%s', (file) => {
  const before = openTemplate(file);
  const [front, back] = ['FR', 'BK'].map((end) => pieceEnding(before, end).name) as [string, string];
  const balance: SingleAdjustment = { kind: 'change-body-balance', mm: 5, pieceNames: [front] };
  const slope: SingleAdjustment = { kind: 'change-shoulder-slope', mm: -5, pieceNames: [front, back] };
  const shift: SingleAdjustment = { kind: 'shift-shoulder-seam', mm: 5, pieceNames: [front, back] };

  test('the steps are applied one after the other and compared with the first drawing', () => {
    const steps = [balance, slope, shift];
    const result = unwrap(engine.preview(before, compound(...steps)));
    const single = steps.reduce((session, step) => unwrap(engine.preview(session, step)).after, before);
    expect(result.after.source).toBe(single.source);
    expect(result.before).toBe(before);
    expect(result.adjustment).toEqual(compound(...steps));
    expect(result.measurementsBefore).toEqual(unwrap(before.measurements));
    expect(result.measurementsAfter!.neckTotal).toBeCloseTo(result.measurementsBefore!.neckTotal, 0);
    for (const cap of result.seams!.filter(({ pair }) => pair.kind === 'armhole-cap')) expect(cap.newGap).toBeCloseTo(0, 0);
    expect(new Set(result.warnings).size).toBe(result.warnings.length);
    expect(engine.exportDxf(result.after).ok).toBe(true);
  });

  test('nothing is changed when one step fails, and the step is named', () => {
    const result = engine.preview(before, compound(balance, { ...slope, mm: 40 }));
    expect(result).toMatchObject({ ok: false, error: { message: expect.stringMatching(/2번째 수정\(어깨 경사\).*10mm.*전체를 적용하지 않았습니다/) } });
  });

  test('the lengths of the pieces are those of the whole change', () => {
    const shorter: SingleAdjustment = { kind: 'change-length', mm: -20, pieceNames: [front, back] };
    const { pieceLengths } = unwrap(engine.preview(before, compound(balance, shorter)));
    expect(pieceLengths.map(({ name }) => name)).toEqual([front, back]);
    expect(pieceLengths[0]!.after - pieceLengths[0]!.before).toBeCloseTo(-15, 1);
    expect(pieceLengths[1]!.after - pieceLengths[1]!.before).toBeCloseTo(-20, 1);
  });

  test.each<[string, SingleAdjustment[], RegExp]>([
    ['one step', [balance], /2~4개/],
    ['five steps', [balance, slope, shift, balance, slope], /2~4개/],
    ['the same change twice', [slope, { ...slope, mm: -4 }], /같은 부위/],
    ['the opposite change', [slope, { ...slope, mm: 5, pieceNames: [front] }], /같은 부위/],
  ])('%s is refused', (_, steps, message) => {
    expect(engine.preview(before, compound(...steps))).toMatchObject({ ok: false, error: { code: 'invalid-adjustment', message: expect.stringMatching(message) } });
  });

  test('the same change of the front and the back may differ', () => {
    expect(engine.preview(before, compound({ ...slope, mm: -4, pieceNames: [front] }, { ...slope, mm: -3, pieceNames: [back] })).ok).toBe(true);
  });
});

test('a deeper armhole is not combined with a higher sleeve cap', () => {
  const before = openTemplate('SS17_M_POLO_REG_ASTM.DXF');
  expect(engine.preview(before, compound({ kind: 'change-armhole', basis: 'depth', mm: 5 },
    { kind: 'change-sleeve-cap', mm: 5, pieceNames: [pieceEnding(before, 'SL1').name] }))).toMatchObject({ ok: false, error: { message: expect.stringMatching(/소매산을 함께 높이면/) } });
});

test('combining an armhole change with a sleeve cap change of the same purpose is refused, and shallow + lower warns', () => {
  const before = openTemplate('SS17_M_POLO_REG_ASTM.DXF');
  const sleeve = pieceEnding(before, 'SL1').name;
  // Deeper armhole + lower cap both widen the sleeve for ease of movement.
  expect(engine.preview(before, compound({ kind: 'change-armhole', basis: 'depth', mm: 3 },
    { kind: 'change-sleeve-cap', mm: -3, pieceNames: [sleeve] }))).toMatchObject({
    ok: false, error: { code: 'invalid-adjustment', message: expect.stringMatching(/암홀 수정.*소매산.*중복/) },
  });
  // Shallower armhole + higher cap both narrow the sleeve.
  expect(engine.preview(before, compound({ kind: 'change-armhole', basis: 'depth', mm: -3 },
    { kind: 'change-sleeve-cap', mm: 3, pieceNames: [sleeve] }))).toMatchObject({
    ok: false, error: { code: 'invalid-adjustment', message: expect.stringMatching(/암홀 수정.*소매산.*중복/) },
  });
  // Shallower armhole + lower cap (fit-rules-maker.md F6) is allowed with an explicit warning.
  const shallowLower = unwrap(engine.preview(before, compound({ kind: 'change-armhole', basis: 'depth', mm: -3 },
    { kind: 'change-sleeve-cap', mm: -3, pieceNames: [sleeve] })));
  expect(shallowLower.warnings.join(' ')).toMatch(/암홀 수정과 소매산 높이 수정을 함께 묶었습니다/);
});

const CUT_LINE = '재단선 기준으로 계산한 가봉용 안입니다. 시접을 확인하기 전에는 본재단에 쓰지 마세요.';
const TEE = 'MEN_CLASSIC_TEE.DXF', POLO = 'SS17_M_POLO_REG_ASTM.DXF';
const named = (file: string) => {
  const before = openTemplate(file);
  return { before, front: pieceEnding(before, file === TEE ? 'TEEFR' : 'FR').name, back: pieceEnding(before, file === TEE ? 'TEEBK' : 'BK').name };
};
const warningsOf = (file: string, ...steps: SingleAdjustment[]) => unwrap(engine.preview(openTemplate(file), compound(...steps))).warnings;

test('the armhole length is given once, from the first drawing to the last', () => {
  const { front } = named(TEE);
  const text = (...mm: [number, number]) => warningsOf(TEE, { kind: 'change-body-balance', mm: mm[0], pieceNames: [front] },
    { kind: 'change-shoulder-slope', mm: mm[1], pieceNames: [front] }).filter((warning) => warning.includes('소매산은 함께 고치지 못했습니다'));
  // The two steps undo each other's effect on the length, although not on the shape.
  expect(text(5, -5)).toEqual([expect.stringMatching(/암홀 길이는 거의 그대로이지만 모양이 바뀌었습니다/)]);
  expect(text(5, 3)).toEqual([expect.stringMatching(/‘REGULAR TEEFR’ 24\.6cm → 25\.3cm/)]);
});

test('the distance of an inner line is that of the last drawing', () => {
  const { front, back } = named(POLO);
  const steps: SingleAdjustment[] = [{ kind: 'shift-shoulder-seam', mm: 5, pieceNames: [front, back] }, { kind: 'change-body-balance', mm: 5, pieceNames: [back] }];
  for (const order of [steps, [...steps].reverse()]) {
    expect(warningsOf(POLO, ...order).filter((warning) => warning.includes('어깨선과의 간격'))).toEqual([expect.stringContaining('2.0cm에서 2.5cm로')]);
  }
});

test('a collar that later steps no longer match is reported with its last ratio', () => {
  const match: SingleAdjustment = { kind: 'match-collar', ratio: 1 }, narrow: SingleAdjustment = { kind: 'narrow-neck', mm: 5 };
  const early = warningsOf(POLO, narrow, match).join(' ');
  expect(early).toContain('카라 길이를 목둘레의 100.0%로 맞췄습니다');
  expect(early).not.toContain('원래 카라는'); // the user has chosen another ratio
  const late = warningsOf(POLO, match, narrow).join(' ');
  expect(late).not.toContain('맞췄습니다');
  expect(late).toMatch(/목둘레의 100\.0%.*다른 수정 때문에 마지막 비율은 .*%입니다/);
});

test('a compound says once that it is a draft on the cutting line', () => {
  const { front, back } = named(POLO);
  const warnings = warningsOf(POLO, { kind: 'change-length', mm: -20, pieceNames: [front, back] }, { kind: 'change-body-balance', mm: 5, pieceNames: [front] });
  expect(warnings[0]).toBe(CUT_LINE);
  expect(warnings.filter((warning) => /시접/.test(warning))).toEqual([CUT_LINE]);
});

test.each([POLO, 'GMX1016S18_AAMA.DXF'])('%s: a moved shoulder seam keeps its old neck corner in a compound, and the notes on the cap notch agree', (file) => {
  const { before, front, back } = named(file);
  const result = unwrap(engine.preview(before, compound({ kind: 'change-shoulder-slope', mm: -5, pieceNames: [front, back] }, { kind: 'shift-shoulder-seam', mm: 5, pieceNames: [front, back] })));
  const text = result.warnings.join(' ');
  expect(result.seams!.find(({ pair }) => pair.kind === 'shoulder')!.joints.map(({ status }) => status)).toEqual(['ok', 'ok']);
  expect(text).not.toContain('의도한 모양인지');
  expect(text).toMatch(/옆목점.*새로 생긴 꺾임이 아닙니다/);
  expect(text).toContain('몸판 노치에 맞춰 소매산 노치를 옮겼습니다');
  expect(text).not.toContain('옮기지 않았습니다. 소매산');
  expect(text).toContain('어깨선 위치를 바꾼 것 때문에 소매산 노치를 더 옮기지는 않았습니다');
});

test('the preview holds nothing but data', () => {
  const { front } = named(POLO);
  const result = unwrap(engine.preview(openTemplate(POLO), { kind: 'change-body-balance', mm: 5, pieceNames: [front] }));
  expect(result).not.toHaveProperty('measured');
  expect(result.warnings[0]).toBe(CUT_LINE);
});
