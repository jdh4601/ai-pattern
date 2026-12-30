import type { Adjustment, Measurements, Pattern } from '../shared/pattern';
import { formatCm, formatNeckCollarDifference } from '../shared/measure';
import { neckEngine as engine } from './testing';
import { block, garment, poly, unwrap } from './sample';
import { fixture, privateTest } from './private-fixtures';
import { parseDxf, type Block } from './dxf/document';
import { paths } from './geometry';
import { mismatchWarning } from './measured-notes';
import { changes } from './solutions';
import { isSimple } from './validation';

const raise: Adjustment = { kind: 'raise-front-neck', mm: 5 };
const narrow: Adjustment = { kind: 'narrow-neck', mm: 5 };
const match: Adjustment = { kind: 'match-collar' };

const cases: [Adjustment, number, string[]][] = [
  [raise, 454.73, ['2.2', '45.5', '43.3', '7.6', '7.8', '8.9', '14.6', '14.6', '51.5']],
  [narrow, 449.33, ['0.9', '44.9', '44.0', '7.3', '8.4', '15.2', '15.1', '51.5']],
  [match, 461.53, ['0.0', '46.2', '46.2', '8.1', '7.8', '8.9', '14.6', '14.6', '51.5']],
];

function display(m: Measurements, adjustment: Adjustment) {
  return [formatNeckCollarDifference(m), ...[m.neckTotal, m.collarLength,
    ...(adjustment.kind === 'narrow-neck' ? [] : [m.frontNeckDepth]),
    m.frontNeckWidth, m.backNeckWidth, m.frontShoulder, m.backShoulder, m.armholeTotal].map(formatCm)];
}

function blockText(text: string) {
  return text.match(/^ *0\r?\nBLOCK\r?\n[\s\S]*?^ *0\r?\nENDBLK\r?\n/gm) ?? [];
}

privateTest.each(cases)('polo %j survives export', (adjustment, neck, expected) => {
  const source = fixture('SS17');
  const original = unwrap(engine.open(source));
  const preview = unwrap(engine.preview(original, adjustment));
  const m = preview.measurementsAfter;
  expect(display(m, adjustment)).toEqual(expected);
  expect(m.neckTotal).toBeCloseTo(neck, 2);
  if (adjustment.kind === 'narrow-neck') {
    expect(m.frontShoulder).toBeCloseTo(151.61, 2);
    expect(m.backShoulder).toBeCloseTo(150.91, 2);
  }
  const text = unwrap(engine.exportDxf(preview.after));
  expect(unwrap(unwrap(engine.open(text)).measurements)).toEqual(m);
  const before = blockText(source), after = blockText(text);
  const blocks = unwrap(parseDxf(source)).blocks;
  expect(after.length).toBe(120);
  expect(blocks.filter(b => b.size !== '50').length).toBe(14 * 8);
  expect(blocks.every((b, i) => b.size === '50' || before[i] === after[i])).toBe(true);
  const lines = text.split('\n');
  const old = source.split('\n');
  expect(lines.length).toBe(old.length);
  expect(lines.every((line, i) => line === old[i] ||
    (i % 2 === 1 && /^(10|11|20|21)$/.test(lines[i - 1]!.trim()) &&
      /^ *-?\d+\.\d{4}$/.test(line)))).toBe(true);
});

function front(text: string): Block {
  return unwrap(parseDxf(text)).blocks.find(b => b.id === 'Body FR_M')!;
}

test('moves linked layers up to and including 2 mm away, leaving the grainline fixed', () => {
  const source = garment();
  const before = unwrap(engine.open(source));
  const solution = unwrap(engine.preview(before, raise));
  const b = front(solution.after.source);
  const layer = (n: number) => paths(b, n, 1)[0]!;
  expect(layer(1)).toEqual(layer(84));
  expect(layer(6)[1]?.y).toBe(105);
  expect(layer(7)[0]?.y).toBe(100);
  expect(layer(8)).toEqual([{ x: 0, y: 103 }, { x: 1, y: 60 }]);
  expect(layer(85)).toEqual(layer(8));
  expect(layer(2)[0]).toEqual(layer(1)[1]);
  expect(layer(3)[0]?.y).toBe(105);
  expect(paths(b, 4, 1).flat().map(p => p.y)).toEqual([105, 97]);
  expect(solution.warnings.join(' ')).toMatch(/노치/);
  expect(solution.changedEdges.some(e => e.pieceId === 'Body FR_M')).toBe(true);
  expect(solution.changedEdges.some(e => e.pieceId === 'Body BK_M')).toBe(false);
  expect(before.source).toBe(source);
  const { measurementsBefore: a, measurementsAfter: z } = solution;
  expect(a.neckTotal - a.collarLength).toBeCloseTo(z.neckTotal - z.collarLength, 3);
});

test('inch export keeps file units and subtracts the requested width in mm', () => {
  const before = unwrap(engine.open(garment(true, 'ENGLISH')));
  const { after, measurementsAfter: m } = unwrap(engine.preview(before, narrow));
  expect(m.frontNeckWidth).toBeCloseTo(20 * 25.4 - 5, 2);
  expect(m.backNeckWidth).toBeCloseTo(m.frontNeckWidth);
  expect(unwrap(engine.open(unwrap(engine.exportDxf(after)))).pattern.units).toBe('inch');
});

test('collar length changes symmetrically while its width stays fixed', () => {
  const { after, measurementsAfter: m } = unwrap(engine.preview(unwrap(engine.open(garment())), match));
  const outline = after.pattern.pieces.find(p => p.role === 'collar')!.outline;
  expect(outline[0]!.x + outline[1]!.x).toBeCloseTo(90);
  expect(outline[3]).toEqual({ x: 45, y: 14 });
  expect(m.neckTotal).toBeCloseTo(m.collarLength, 3);
});

test.each([NaN, Infinity, -1, 0])('invalid adjustment %s', mm => {
  expect(engine.preview(unwrap(engine.open(garment())), { kind: 'narrow-neck', mm }))
    .toMatchObject({ error: { code: 'invalid-adjustment' } });
});

test('rejects a reversed neck and intersecting or disconnected contours', () => {
  const session = unwrap(engine.open(garment()));
  expect(engine.preview(session, { kind: 'narrow-neck', mm: 21 }))
    .toMatchObject({ error: { code: 'invalid-geometry' } });
  const a = { x: 0, y: 0 }, b = { x: 4, y: 3 }, c = { x: 0, y: 3 }, d = { x: 4, y: 0 };
  expect(isSimple([a, b, c, d, a])).toBe(false);
  expect(isSimple([a, d, b, c])).toBe(false);
  expect(isSimple([a, d, b, c, a])).toBe(true);
});

test('export verifies measurements and the dense outline independently', () => {
  const original = unwrap(engine.open(garment()));
  const m = unwrap(original.measurements);
  const wrong = { ...original, measurements: { ok: true as const, value: { ...m, neckTotal: m.neckTotal + 0.11 } } };
  expect(engine.exportDxf(wrong)).toMatchObject({ error: { code: 'verification-failed' } });
  const source = original.source.replace('84\r\n70\r\n1', '84\r\n70\r\n0');
  expect(engine.exportDxf({ ...original, source })).toMatchObject({ error: { code: 'verification-failed' } });
});

test('rejects a disconnected internal copy even if the measurements still match', () => {
  const original = unwrap(engine.open(garment()));
  const source = original.source.replace('85\r\n10\r\n0.0000\r\n20\r\n98.0000',
    '85\r\n10\r\n0.0000\r\n20\r\n82.0000');
  expect(source === original.source).toBe(false);
  expect(engine.exportDxf({ ...original, source })).toMatchObject({ error: { code: 'verification-failed' } });
});

test('selects the size even if block identifiers are reused in other grades', () => {
  const text = garment();
  const blocks = blockText(text);
  // The small fixture uses CRLF without indentation.
  const other = blocks.at(-1)!.replace('FR_L', 'FR_M');
  const source = text.replace(blocks.at(-1)!, '').replace(blocks[0]!, other + blocks[0]!);
  const result = unwrap(engine.preview(unwrap(engine.open(source)), raise));
  expect(blockText(result.after.source)[0]).toBe(other);
  expect(result.measurementsAfter.frontNeckDepth).toBeCloseTo(7);
});

test('there is no preset adjustment limit for large valid geometry', () => {
  const session = unwrap(engine.open(garment(true, 'ENGLISH')));
  const result = unwrap(engine.preview(session, { kind: 'raise-front-neck', mm: 100 }));
  expect(result.measurementsAfter.frontNeckDepth).toBeCloseTo(12 * 25.4 - 100, 2);
});

test('isSimple rejects a long nearly-180-degree spike regardless of coordinate scale', () => {
  // u = (1000, 0), v = (-999, 1e-4): |cross(u, v)| = 0.1 >> 1e-9, yet angle is ~180° (sin θ ≈ 1e-7).
  const spike = [
    { x: 0, y: 0 },
    { x: 1000, y: 0 },
    { x: 1, y: 1e-4 },
    { x: 0, y: 100 },
    { x: 0, y: 0 },
  ];
  expect(isSimple(spike)).toBe(false);
});

test('rejects an unfolded collar whose attach edge has zero span instead of producing NaN', () => {
  const n = 24;
  const circle = Array.from({ length: n }, (_, i) => [
    Math.round(40 * Math.cos((2 * Math.PI * i) / n) * 1000) / 1000,
    Math.round(40 * Math.sin((2 * Math.PI * i) / n) * 1000) / 1000,
  ] as const);
  const base = garment();
  const start = base.indexOf('0\r\nBLOCK\r\n2\r\nBand CO_M');
  const end = base.indexOf('ENDBLK', start) + 'ENDBLK'.length;
  const source = base.slice(0, start) + block('Band CO', 'M', poly(1, circle)).join('\r\n') + base.slice(end);
  const opened = unwrap(engine.open(source, { edgeRoles: { 'Band CO_M/0': 'collar-attach' } }));
  expect(opened.measurements).toMatchObject({ ok: false, error: { code: 'edges-unidentified' } });
});

test('reverse pattern (collar longer than neck) warns when narrow-neck widens the mismatch without rejecting', () => {
  const reverse = garment().replaceAll('90.0000', '120.0000').replaceAll('45.0000', '60.0000');
  const session = unwrap(engine.open(reverse));
  const m0 = unwrap(session.measurements);
  expect(m0.collarLength).toBeGreaterThan(m0.neckTotal);

  const narrowed = unwrap(engine.preview(session, narrow));
  const warning = narrowed.warnings.find((w) => w.includes('카라') && w.includes('남'));
  expect(warning).toBeDefined();
  expect(warning).toContain(`${formatNeckCollarDifference(m0)}cm`);
  expect(warning).toContain(`${formatNeckCollarDifference(narrowed.measurementsAfter)}cm`);
  expect(engine.exportDxf(narrowed.after).ok).toBe(true);

  const matched = unwrap(engine.preview(session, match));
  expect(matched.measurementsAfter.collarLength).toBeCloseTo(m0.neckTotal, 2);
  expect(matched.warnings.some((w) => w.includes('남') || w.includes('모자'))).toBe(false);
  expect(engine.exportDxf(matched.after).ok).toBe(true);
});

test('raise-front-neck placket warning is conditional for garments with a placket', () => {
  const solution = unwrap(engine.preview(unwrap(engine.open(garment())), raise));
  const placket = solution.warnings.find((w) => w.includes('앞트임'));
  expect(placket).toMatch(/있는.*앞트임|앞트임.*있/);
});

test('mismatchWarning distinguishes collar excess vs shortage and respects the 0.1mm threshold', () => {
  const m = (neckTotal: number, collarLength: number) => ({ neckTotal, collarLength }) as Measurements;
  expect(mismatchWarning(m(450, 440), m(450.1, 440))).toBeNull();
  expect(mismatchWarning(m(450, 440), m(445, 440))).toBeNull();

  // A change that the table cannot show would only confuse.
  expect(mismatchWarning(m(450, 440), m(450.2, 440))).toBeNull();
  // Crossing display rounding boundary (1.0cm -> 1.1cm) with <=0.1mm real growth stays silent; >0.1mm warns.
  expect(mismatchWarning(m(450.45, 440), m(450.54, 440))).toBeNull();
  expect(mismatchWarning(m(450.45, 440), m(450.56, 440))).toContain('1.0cm → 1.1cm');

  expect(mismatchWarning(m(445, 440), m(425, 440))).toContain('목둘레보다 남게 됩니다');
  const excess = mismatchWarning(m(440, 460), m(430, 460));
  expect(excess).toContain('남게 됩니다');
  expect(excess).toContain('-2.0cm → -3.0cm');

  const shortage = mismatchWarning(m(460, 440), m(470, 440));
  expect(shortage).toContain('모자라게 됩니다');
  expect(shortage).toContain('2.0cm → 3.0cm');
});

test('forward-to-reverse crossover narrow-neck warns when |neck - collar| grows', () => {
  // garment() neckTotal ≈ 93.72mm. Collar 92mm starts at +1.72mm; narrow 5mm drops neck to ~76.9mm => -15.1mm.
  const crossover = garment().replaceAll('90.0000', '92.0000').replaceAll('45.0000', '46.0000');
  const session = unwrap(engine.open(crossover));
  const narrowed = unwrap(engine.preview(session, narrow));
  const warning = narrowed.warnings.find((w) => w.includes('남게 됩니다'));
  expect(warning).toBeDefined();
  expect(warning).toContain(`${formatNeckCollarDifference(narrowed.measurementsBefore)}cm`);
  expect(warning).toContain(`${formatNeckCollarDifference(narrowed.measurementsAfter)}cm`);
});

test('changes matches pieces by id even when array order or piece count differs', () => {
  const a = { id: 'A', name: 'A', role: 'front', outline: [], internalLines: [], grainline: null, notches: [],
    edges: [{ id: 'e1', role: 'front-neck', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }] }] };
  const b = { id: 'B', name: 'B', role: 'back', outline: [], internalLines: [], grainline: null, notches: [],
    edges: [{ id: 'e1', role: 'back-neck', points: [{ x: 0, y: 0 }, { x: 5, y: 0 }] }] };
  const before = { styleName: '', units: 'mm', size: 'M', sizes: ['M'], pieces: [a, b], placements: [] } as unknown as Pattern;
  const after = { ...before, pieces: [{ ...b, edges: [{ ...b.edges[0]!, points: [{ x: 0, y: 0 }, { x: 6, y: 0 }] }] }, a] } as unknown as Pattern;
  expect(changes(before, after)).toEqual([{ pieceId: 'B', edgeId: 'e1' }]);
});

test.each<Adjustment>([
  { kind: 'raise-front-neck', mm: Number.NaN },
  { kind: 'raise-front-neck', mm: Number.POSITIVE_INFINITY },
  { kind: 'raise-front-neck', mm: Number.NEGATIVE_INFINITY },
  { kind: 'raise-front-neck', mm: -0 },
  { kind: 'raise-front-neck', mm: 0 },
  { kind: 'raise-front-neck', mm: -0.001 },
  { kind: 'narrow-neck', mm: Number.NEGATIVE_INFINITY },
  { kind: 'narrow-neck', mm: -0 },
  null as unknown as Adjustment,
  { kind: 'widen-neck', mm: 5 } as unknown as Adjustment,
])('rejects invalid adjustment %j', (bad) => {
  expect(engine.preview(unwrap(engine.open(garment())), bad))
    .toMatchObject({ ok: false, error: { code: 'invalid-adjustment' } });
});

test('handles tiny mm, exact physical boundaries, huge mm, and zero collar target safely', () => {
  const session = unwrap(engine.open(garment()));
  const m0 = unwrap(session.measurements);

  for (const mm of [0.01, 0.1]) {
    const r = unwrap(engine.preview(session, { kind: 'raise-front-neck', mm }));
    expect(engine.exportDxf(r.after).ok).toBe(true);
    const n = unwrap(engine.preview(session, { kind: 'narrow-neck', mm }));
    expect(engine.exportDxf(n.after).ok).toBe(true);
  }

  expect(engine.preview(session, { kind: 'raise-front-neck', mm: m0.frontNeckDepth }))
    .toMatchObject({ ok: false, error: { code: 'invalid-geometry' } });
  expect(engine.preview(session, { kind: 'narrow-neck', mm: Math.min(m0.frontNeckWidth, m0.backNeckWidth) }))
    .toMatchObject({ ok: false, error: { code: 'invalid-geometry' } });
  expect(engine.preview(session, { kind: 'raise-front-neck', mm: 1e9 }))
    .toMatchObject({ ok: false, error: { code: 'invalid-geometry' } });
  expect(engine.preview(session, { kind: 'narrow-neck', mm: Number.MAX_SAFE_INTEGER }))
    .toMatchObject({ ok: false, error: { code: 'invalid-geometry' } });

  // Collar shorter than the neck reduction caused by raising front neck => collar target <= 0.
  const base = garment();
  const start = base.indexOf('0\r\nBLOCK\r\n2\r\nBand CO_M');
  const end = base.indexOf('ENDBLK', start) + 'ENDBLK'.length;
  const tinyCollar = base.slice(0, start)
    + block('Band CO', 'M', poly(1, [[0, 0], [5, 0], [5, 1], [2.5, 1.5], [0, 1]])).join('\r\n')
    + base.slice(end);
  const tinySession = unwrap(engine.open(tinyCollar));
  expect(engine.preview(tinySession, { kind: 'raise-front-neck', mm: 8 }))
    .toMatchObject({ ok: false, error: { code: 'invalid-geometry' } });
});

test('equal-length collar match produces no edge changes and chained adjustments export cleanly', () => {
  const session = unwrap(engine.open(garment()));
  const first = unwrap(engine.preview(session, raise));
  const second = unwrap(engine.preview(first.after, match));
  expect(second.measurementsAfter.collarLength).toBeCloseTo(second.measurementsAfter.neckTotal, 2);
  expect(engine.exportDxf(second.after).ok).toBe(true);

  const alreadyMatched = unwrap(engine.preview(second.after, match));
  expect(alreadyMatched.changedEdges).toEqual([]);
  expect(engine.exportDxf(alreadyMatched.after).ok).toBe(true);
});

test('preview rejects corrupted session source and exportDxf checks the measurements within 0.1mm', () => {
  const session = unwrap(engine.open(garment()));
  expect(engine.preview({ ...session, source: 'corrupted' }, raise))
    .toMatchObject({ ok: false, error: { code: 'invalid-dxf' } });

  const unmeasured = unwrap(engine.open(garment(false)));
  expect(engine.exportDxf({ ...unmeasured, source: garment() })).toMatchObject({ ok: false, error: { code: 'verification-failed' } });

  const m = unwrap(session.measurements);
  expect(engine.exportDxf({ ...session, measurements: { ok: true, value: { ...m, neckTotal: m.neckTotal + 0.1 } } }).ok)
    .toBe(true);
  expect(engine.exportDxf({ ...session, measurements: { ok: true, value: { ...m, neckTotal: m.neckTotal + 0.11 } } }))
    .toMatchObject({ ok: false, error: { code: 'verification-failed' } });
});

test('isSimple rejects zero-length segments, 2-point polygons, and T-junctions', () => {
  expect(isSimple([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 0 }])).toBe(false);
  expect(isSimple([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }, { x: 0, y: 0 }])).toBe(false);
  expect(isSimple([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 5, y: 0 }, { x: 0, y: 10 }, { x: 0, y: 0 }])).toBe(false);
});

describe('invariant property table across garments, adjustments, and DXF export round-trips', () => {
  const halfCollar = () => {
    const base = garment();
    const start = base.indexOf('0\r\nBLOCK\r\n2\r\nBand CO_M');
    const end = base.indexOf('ENDBLK', start) + 'ENDBLK'.length;
    const fold = [0, 'LINE', 8, 6, 10, '0.0000', 20, '0.0000', 11, '0.0000', 21, '10.0000'];
    return base.slice(0, start)
      + block('Band CO', 'M', [...poly(1, [[0, 0], [45, 0], [45, 10], [22, 13], [0, 10]]), ...fold]).join('\r\n')
      + base.slice(end);
  };

  const garments: readonly [string, string][] = [
    ['metric-standard', garment()],
    ['inch-standard', garment(true, 'ENGLISH')],
    ['reverse-long-collar', garment().replaceAll('90.0000', '120.0000').replaceAll('45.0000', '60.0000')],
    ['half-collar-fold', halfCollar()],
  ];
  const adjustmentTable: readonly Adjustment[] = [
    { kind: 'raise-front-neck', mm: 2 },
    { kind: 'raise-front-neck', mm: 6.5 },
    { kind: 'narrow-neck', mm: 2 },
    { kind: 'narrow-neck', mm: 6.5 },
    { kind: 'match-collar' },
  ];

  const matrix = garments.flatMap(([gName, source]) =>
    adjustmentTable.map((adj) => [gName, source, adj] as const));

  test.each(matrix)('%s + %j preserves required measurements and round-trips through exportDxf', (_gName, source, adj) => {
    const session = unwrap(engine.open(source));
    const sol = unwrap(engine.preview(session, adj));
    const b = sol.measurementsBefore;
    const a = sol.measurementsAfter;

    // Universal invariants across all 3 adjustments
    expect(a.armholeTotal).toBeCloseTo(b.armholeTotal, 1);

    if (adj.kind === 'raise-front-neck') {
      expect(a.frontNeckDepth).toBeCloseTo(b.frontNeckDepth - adj.mm, 1);
      expect(a.frontNeckWidth).toBeCloseTo(b.frontNeckWidth, 1);
      expect(a.backNeckWidth).toBeCloseTo(b.backNeckWidth, 1);
      expect(a.frontShoulder).toBeCloseTo(b.frontShoulder, 1);
      expect(a.backShoulder).toBeCloseTo(b.backShoulder, 1);
      expect(a.neckTotal - a.collarLength).toBeCloseTo(b.neckTotal - b.collarLength, 1);
    } else if (adj.kind === 'narrow-neck') {
      expect(a.frontNeckWidth).toBeCloseTo(b.frontNeckWidth - adj.mm, 1);
      expect(a.backNeckWidth).toBeCloseTo(b.backNeckWidth - adj.mm, 1);
      expect(a.collarLength).toBeCloseTo(b.collarLength, 1);
    } else {
      expect(a.neckTotal).toBeCloseTo(b.neckTotal, 1);
      expect(a.collarLength).toBeCloseTo(a.neckTotal, 1);
      expect(a.frontNeckDepth).toBeCloseTo(b.frontNeckDepth, 1);
      expect(a.frontNeckWidth).toBeCloseTo(b.frontNeckWidth, 1);
      expect(a.backNeckWidth).toBeCloseTo(b.backNeckWidth, 1);
      expect(a.frontShoulder).toBeCloseTo(b.frontShoulder, 1);
      expect(a.backShoulder).toBeCloseTo(b.backShoulder, 1);
    }

    // Exported DXF re-opened must reproduce every measurement within 0.01mm
    const exported = unwrap(engine.exportDxf(sol.after));
    const reopened = unwrap(unwrap(engine.open(exported)).measurements);
    for (const key of Object.keys(a) as (keyof Measurements)[]) {
      expect(reopened[key]).toBeCloseTo(a[key], 2);
    }
  });
});
