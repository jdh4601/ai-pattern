import { counts, fixture, privateTest } from '../src/core/private-fixtures';
import { block, dxf, garment, poly } from '../src/core/sample';
import { summarizeDxf } from './dxf-summary';

const square = poly(1, [[0, 0], [6, 0], [6, 6], [0, 6]]);
const summaryOf = (source: string): string => {
  const summary = summarizeDxf(source);
  if (!summary.ok) throw new Error(summary.error);
  return summary.value;
};

it('lists the style, size, pieces and measurements', () => {
  const summary = summaryOf(garment());
  for (const expected of ['Demo', 'Body FR', 'Band CO', '목둘레 전체', '카라 길이', 'mm']) expect(summary).toContain(expected);
  expect(summary).not.toContain('POLYLINE');
});

it('gives the pieces, sizes and the reason when there are no measurements', () => {
  const summary = summaryOf(dxf(block('Pocket', 'M', square)));
  for (const expected of ['Pocket', '"M"', '치수를 구하지 못했습니다']) expect(summary).toContain(expected);
  expect(summary).not.toContain('목둘레 전체');
});

it('does not guess measurements when the unit or the size is unknown', () => {
  const noUnits = summaryOf(garment(true, 'UNKNOWN'));
  expect(noUnits).toContain('Body FR');
  expect(noUnits).toContain('길이 단위');
  expect(noUnits).not.toContain('목둘레 전체');

  const noSize = summaryOf(dxf([...block('Body', 'S', square), ...block('Body', 'L', square)], ''));
  for (const expected of ['"S"', '"L"', '사이즈']) expect(noSize).toContain(expected);

  const noUnitsOrSize = summaryOf(dxf([...block('Body', 'S', square), ...block('Body', 'L', square)], '', 'UNKNOWN'));
  expect(noUnitsOrSize).toContain('길이 단위');
  expect(noUnitsOrSize).toContain('기준 사이즈');
  expect(noUnitsOrSize).not.toContain('목둘레 전체');
});

it('rejects a file whose names would make the summary too long', () => {
  expect(summarizeDxf(dxf(block('P'.repeat(200_000), 'M', square)))).toMatchObject({ ok: false });
});

it('rejects a file that is not a DXF', () => {
  expect(summarizeDxf('hello')).toMatchObject({ ok: false });
});

describe('real patterns', () => {
  privateTest('can all be summarized', () => {
    for (const prefix of Object.keys(counts)) expect(summarizeDxf(fixture(prefix)).ok).toBe(true);
  });
});
