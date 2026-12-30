import type { Adjustment } from '../shared/pattern';
import { patternEngine as engine } from './index';
import { unwrap } from './sample';
import { openTemplate } from './testing-templates';

const POLO = 'SS17_M_POLO_REG_ASTM.DXF', GMX = 'GMX1016S18_AAMA.DXF';
const match = (ratio: number): Adjustment => ({ kind: 'match-collar', ratio });

test.each([[POLO, 1], [POLO, 0.976], [GMX, 1], [GMX, 0.9]])('%s: the collar becomes %d of the neck', (file, ratio) => {
  const before = openTemplate(file);
  const old = unwrap(before.measurements);
  const result = unwrap(engine.preview(before, match(ratio)));
  const next = result.measurementsAfter!;
  expect(next.collarLength).toBeCloseTo(old.neckTotal * ratio, 1);
  expect(next.neckTotal).toBeCloseTo(old.neckTotal, 3);
  // The difference that was asked for is not a new problem.
  expect(result.seams!.find(({ pair }) => pair.kind === 'neck-collar')!.status).toBe('ok');
  expect(result.warnings.join(' ')).not.toMatch(/새로|모자라게|남게|일부러/);
  expect(result.warnings.join(' ')).toMatch(/재단선 기준/);
  expect(engine.exportDxf(result.after).ok).toBe(true);
});

test.each([[0.85, true], [1.05, true], [0.9, false], [1.02, false]])('ratio %d asks about a band: %s', (ratio, isAsked) => {
  const { warnings } = unwrap(engine.preview(openTemplate(POLO), match(ratio)));
  expect(/밴드나 특수 사양인지 확인해 주세요/.test(warnings.join(' '))).toBe(isAsked);
});

test.each([0.69, 1.11, 0, -1, Number.NaN, Number.POSITIVE_INFINITY])('ratio %d is refused', (ratio) => {
  expect(engine.preview(openTemplate(POLO), match(ratio))).toMatchObject({ ok: false, error: { code: 'invalid-adjustment', message: expect.stringMatching(/70~110%/) } });
});

test('a change of 1.5 mm or less is no solution, except in a record saved without a ratio', () => {
  const before = openTemplate(POLO);
  const { collarLength, neckTotal } = unwrap(before.measurements);
  expect(engine.preview(before, match((collarLength + 1.4) / neckTotal))).toMatchObject({ ok: false, error: { code: 'invalid-adjustment' } });
  expect(engine.preview(before, match((collarLength + 1.6) / neckTotal)).ok).toBe(true);
  const fitted = unwrap(engine.preview(before, { kind: 'match-collar' })).after;
  expect(engine.preview(fitted, { kind: 'match-collar' }).ok).toBe(true);
});
