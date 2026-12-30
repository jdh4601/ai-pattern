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
