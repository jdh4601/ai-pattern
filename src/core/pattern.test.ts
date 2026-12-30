import { parseDxf } from './dxf/document';
import { readPattern } from './pattern';
import { counts, fixture, openAnswered, privateTest } from './private-fixtures';
import { block, dxf, line, point, poly, unwrap } from './sample';

privateTest.each(Object.entries(counts))('%s sample size and units', (prefix, count) => {
  const { pattern } = openAnswered(fixture(prefix));
  expect(pattern.pieces.length).toBe(count);
  expect(pattern.units).toBe({ MEN_CLASSIC_TEE: 'inch', 'clo2-': 'cm' }[prefix] ?? 'mm');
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

test('auto-matches underscore/hyphen names and marks panels, pockets, sleeves and stands as other', () => {
  const names = [
    'Body_Front', 'Body_Back', 'Body_Back_Panel', 'Sleeves',
    'Sleeves_Panel', 'Body_Front_Pocket', 'Collar', 'Collar_Stand',
  ];
  const doc = unwrap(parseDxf(dxf(names.flatMap(name => block(name, 'M', shape)))));
  expect(unwrap(readPattern(doc)).pieces.map(p => [p.name, p.role])).toEqual([
    ['Body_Front', 'front'],
    ['Body_Back', 'back'],
    ['Body_Back_Panel', 'other'],
    ['Sleeves', 'other'],
    ['Sleeves_Panel', 'other'],
    ['Body_Front_Pocket', 'other'],
    ['Collar', 'collar'],
    ['Collar_Stand', 'other'],
  ]);
});

test('auto-matches Front_Body, Korean variants and CLO selffabric suffixes while ignoring sleeve front/back', () => {
  const names = ['Front_Body', 'Back_Body', '칼라', 'Sleeve_Front', 'Sleeve_Back'];
  const doc = unwrap(parseDxf(dxf(names.flatMap(name => block(name, 'M', shape)))));
  expect(unwrap(readPattern(doc)).pieces.map(p => [p.name, p.role])).toEqual([
    ['Front_Body', 'front'],
    ['Back_Body', 'back'],
    ['칼라', 'collar'],
    ['Sleeve_Front', 'other'],
    ['Sleeve_Back', 'other'],
  ]);

  const clo = ['L-100-FR_selffabric_1', 'L-100-BK_selffabric_1', 'Collar_selffabric_1', 'L-100-SL_selffabric_1'];
  const cloDoc = unwrap(parseDxf(dxf(clo.flatMap(name => block(name, 'M', shape)))));
  expect(unwrap(readPattern(cloDoc)).pieces.map(p => p.role)).toEqual(['front', 'back', 'collar', 'other']);
});

test.each(['LOGO_DECO', 'DISCO', 'VELCRO'])('does not misidentify %s as collar when no collar exists', (part) => {
  const doc = unwrap(parseDxf(dxf(['Body FR', 'Body BK', part].flatMap(name => block(name, 'M', shape)))));
  expect(unwrap(readPattern(doc)).pieces.map(p => [p.name, p.role])).toEqual([
    ['Body FR', 'front'],
    ['Body BK', 'back'],
    [part, null],
  ]);
});

test('matches Korean, bodice, alphanumeric, self-fabric, and lowercase names while excluding secondary parts', () => {
  const cases: readonly [string, string, string][] = [
    ['앞몸판', '뒤몸판', '에리'],
    ['FRONT_BODICE', 'BACK-BODY', '3CCO'],
    ['1AFR', '2BBK', 'collar_self_2'],
    ['body_fr', 'body_bk', 'body_co'],
  ];
  for (const [fr, bk, co] of cases) {
    const doc = unwrap(parseDxf(dxf([fr, bk, co].flatMap((n) => block(n, 'M', shape)))));
    expect(unwrap(readPattern(doc)).pieces.map((p) => p.role)).toEqual(['front', 'back', 'collar']);
  }

  const secondary = [
    'FRONT_PLACKET', 'BACK_YOKE', 'COLLAR_FACING', 'FRONT_CUFF', 'BACK_TAB', 'FRONT_HOOD', 'COLLAR_STAND',
  ];
  const doc = unwrap(parseDxf(dxf(secondary.flatMap((n) => block(n, 'M', shape)))));
  expect(unwrap(readPattern(doc)).pieces.map((p) => p.role)).toEqual(secondary.map(() => null));
});

test('marks duplicate back or collar candidates as null for user confirmation', () => {
  for (const pair of [['A BK', 'B BK'], ['A CO', 'B CO']] as const) {
    const doc = unwrap(parseDxf(dxf(pair.flatMap((n) => block(n, 'M', shape)))));
    expect(unwrap(readPattern(doc)).pieces.map((p) => p.role)).toEqual([null, null]);
  }
});

test('accepts MM and INCH unit labels in addition to METRIC and ENGLISH', () => {
  expect(unwrap(readPattern(unwrap(parseDxf(dxf(block('P', 'M', shape), 'M', 'MM'))))).units).toBe('mm');
  expect(unwrap(readPattern(unwrap(parseDxf(dxf(block('P', 'M', shape), 'M', 'INCH'))))).units).toBe('inch');
});

test('rejects duplicate block ids for core pieces, skips them for accessories, and rejects when no piece has a valid outline', () => {
  const dupCore = dxf([...block('Body FR', 'M', shape), ...block('Body FR', 'M', shape)]);
  expect(readPattern(unwrap(parseDxf(dupCore)), { pieceRoles: { 'Body FR_M': 'front' } }))
    .toMatchObject({ ok: false, error: { code: 'invalid-geometry' } });

  const dupOther = dxf([
    ...block('Body FR', 'M', shape), ...block('Body BK', 'M', shape), ...block('Band CO', 'M', shape),
    ...block('Pocket', 'M', shape), ...block('Pocket', 'M', shape),
  ]);
  const pattern = unwrap(readPattern(unwrap(parseDxf(dupOther))));
  expect(pattern.pieces.map((p) => p.name)).toEqual(['Body FR', 'Body BK', 'Band CO']);

  const allBroken = dxf(block('Only', 'M', poly(1, [[0, 0], [5, 0]], false)));
  expect(readPattern(unwrap(parseDxf(allBroken)))).toMatchObject({ ok: false, error: { code: 'invalid-geometry' } });
});
