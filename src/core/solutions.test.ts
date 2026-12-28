import type { Adjustment, Measurements } from '../shared/pattern';
import { formatCm, formatNeckCollarDifference } from '../shared/measure';
import { patternEngine as engine } from './index';
import { garment, unwrap } from './sample';
import { fixture, privateTest } from './private-fixtures';
import { parseDxf, type Block } from './dxf/document';
import { paths } from './geometry';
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
