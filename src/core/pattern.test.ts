import { parseDxf } from './dxf/document';
import { readPattern } from './pattern';
import { counts, fixture, privateTest } from './private-fixtures';
import { block, dxf, line, point, poly, unwrap } from './sample';

privateTest.each(Object.entries(counts))('%s sample size and units', (prefix, count) => {
  const pattern = unwrap(readPattern(unwrap(parseDxf(fixture(prefix)))));
  expect(pattern.pieces.length).toBe(count);
  expect(pattern.units).toBe(prefix === 'MEN_CLASSIC_TEE' ? 'inch' : 'mm');
  expect(pattern.pieces.every(p => p.outline.length >= 4 && p.edges.length > 0)).toBe(true);
  if (prefix === 'SS17') {
    expect(pattern.size).toBe('50');
    expect(pattern.sizes.length).toBe(15);
    expect(pattern.placements.slice(0, 3).map(place =>
      pattern.pieces.find(p => p.id === place.pieceId)?.role)).toEqual(['front', 'back', 'collar']);
  }
});

const shape = poly(1, [[0, 0], [2, 0], [2, 1], [0, 1]]);
const blocks = [...block('Test', 'S', shape), ...block('Test', 'M', [
  ...shape, ...line(7, [0, 0], [1, 0]), ...point(4, [2, 0]), ...line(8, [1, 0], [1, 1]),
])];

test('inch geometry and user roles are applied to the selected size only', () => {
  const doc = unwrap(parseDxf(dxf(blocks, 'S', 'ENGLISH')));
  const pattern = unwrap(readPattern(doc, { size: 'M', pieceRoles: { Test_M: 'front' } }));
  expect(pattern).toMatchObject({ size: 'M', styleName: 'Demo', sizes: ['S', 'M'] });
  const p = pattern.pieces[0]!;
  expect(p.role).toBe('front');
  expect(p.edges.length).toBe(4);
  expect(p.notches).toEqual([{ x: 50.8, y: 0 }]);
  expect(p.grainline?.[1].x).toBe(25.4);
  expect(p.internalLines[0]?.[1]?.y).toBe(25.4);
});

test('requests missing metadata and rejects unknown sizes', () => {
  const doc = unwrap(parseDxf(dxf(blocks, '', '???')));
  expect(readPattern(doc)).toMatchObject({ error: { code: 'unknown-units' } });
  expect(readPattern(doc, { units: 'mm' })).toMatchObject({
    error: { code: 'size-required', sizes: ['S', 'M'] },
  });
  expect(readPattern(doc, { units: 'mm', size: 'L' })).toMatchObject({ error: { code: 'size-not-found' } });
  expect(unwrap(readPattern(doc, { units: 'mm', size: 'S' })).pieces[0]?.role).toBeNull();
});

test('duplicate role suffixes need a user decision', () => {
  const doc = unwrap(parseDxf(dxf([...block('A FR', 'M', shape), ...block('B FR', 'M', shape)])));
  expect(unwrap(readPattern(doc)).pieces.map(p => p.role)).toEqual([null, null]);
});
