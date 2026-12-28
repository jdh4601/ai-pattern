import type { Adjustment, PatternPiece, PatternSession } from '../shared/pattern';
import { parseDxf } from './dxf/document';
import { distance, length } from './geometry';
import { patternEngine as engine } from './index';
import { fixture, privateTest } from './private-fixtures';
import { block, dxf, garment, jacket, line, poly, unwrap } from './sample';

const BODY = ['Body_Front', 'Body_Back', 'Body_Panel'];
const change = (mm: number, pieceNames: readonly string[] = BODY): Adjustment => ({ kind: 'change-length', mm, pieceNames });
const open = (text = jacket()) => unwrap(engine.open(text));
const piece = ({ pattern }: PatternSession, name: string): PatternPiece => pattern.pieces.find((p) => p.name === name)!;
const heightOf = ({ outline }: PatternPiece) => Math.max(...outline.map(({ y }) => y)) - Math.min(...outline.map(({ y }) => y));
const widthOf = ({ outline }: PatternPiece) => Math.max(...outline.map(({ x }) => x)) - Math.min(...outline.map(({ x }) => x));

test.each([30, -30, 12.5])('changing the length by %d mm moves only the hem of every chosen piece', (mm) => {
  const before = open();
  const { after, pieceLengths, changedEdges } = unwrap(engine.preview(before, change(mm)));
  for (const name of BODY) {
    const [old, next] = [piece(before, name), piece(after, name)];
    expect(heightOf(next) - heightOf(old)).toBeCloseTo(mm, 3);
    expect(widthOf(next)).toBeCloseTo(widthOf(old), 3);
    // Everything above the dart tip stays.
    old.outline.forEach((p, i) => { if (p.y >= 235) expect(next.outline[i]).toEqual(p); });
    expect(next.internalLines).toEqual(old.internalLines);
    expect(changedEdges.some(({ pieceId }) => pieceId === old.id)).toBe(true);
  }
  expect(pieceLengths).toHaveLength(3);
  expect(pieceLengths[0]!.after - pieceLengths[0]!.before).toBeCloseTo(mm, 3);
  for (const name of ['Pocket', 'Collar']) expect(piece(after, name)).toEqual(piece(before, name));
});

test('the rounded hem corner keeps its shape', () => {
  const before = open();
  const { after } = unwrap(engine.preview(before, change(40)));
  const [old, next] = [piece(before, 'Body_Front').outline, piece(after, 'Body_Front').outline];
  old.forEach((p, i) => { if (p.y <= 110) expect(distance(next[i]!, { x: p.x, y: p.y - 40 })).toBeLessThan(0.001); });
});

test('a jacket without neck measurements can be saved after its length was changed', () => {
  const { after, measurementsBefore, measurementsAfter } = unwrap(engine.preview(open(), change(30)));
  expect([measurementsBefore, measurementsAfter]).toEqual([null, null]);
  const saved = unwrap(engine.exportDxf(after));
  expect(heightOf(piece(open(saved), 'Body_Front'))).toBeCloseTo(800, 3);
  expect(saved.split('\r\n')).toHaveLength(jacket().split('\r\n').length);
});

test('a saved file whose lines differ from the screen is refused', () => {
  const { after } = unwrap(engine.preview(open(), change(30)));
  expect(engine.exportDxf({ ...after, source: jacket() })).toMatchObject({ error: { code: 'verification-failed' } });
});

test('neck, shoulder, armhole and collar stay when a measured garment is lengthened', () => {
  const before = unwrap(engine.open(garment()));
  const { measurementsBefore, measurementsAfter, after } = unwrap(engine.preview(before, change(8, ['Body FR', 'Body BK'])));
  expect(measurementsAfter).toEqual(measurementsBefore);
  expect(heightOf(piece(after, 'Body FR'))).toBeCloseTo(120, 3);
  expect(engine.exportDxf(after).ok).toBe(true);
  expect(engine.preview(after, { kind: 'match-collar' }).ok).toBe(true);
});

test('changes add up, and the opposite amount gives the first lengths back', () => {
  const before = open();
  const longer = unwrap(engine.preview(before, change(20))).after;
  const back = unwrap(engine.preview(longer, change(-20))).after;
  for (const name of BODY) {
    expect(heightOf(piece(back, name))).toBeCloseTo(heightOf(piece(before, name)), 3);
    expect(length(piece(back, name).outline)).toBeCloseTo(length(piece(before, name).outline), 0);
  }
});

test.each<[string, Adjustment]>([
  ['no pieces', change(20, [])],
  ['an unknown piece', change(20, ['Body_Front', 'Nothing'])],
  ['a piece lying across the grain', change(20, ['Pocket'])],
  ['a collar', change(20, ['Collar'])],
  ['zero', change(0)],
  ['not a number', change(Number.NaN)],
])('refuses %s', (_, adjustment) => {
  expect(engine.preview(open(), adjustment)).toMatchObject({ error: { code: 'invalid-adjustment' } });
});

test.each([-400, 400, -150])('refuses %d mm, which the shortest piece cannot take', (mm) => {
  expect(engine.preview(open(), change(mm))).toMatchObject({ error: { code: 'invalid-geometry' } });
});

test('only pieces with an upright grainline and no stitching line can change length', () => {
  const names = (session: PatternSession) => session.pattern.pieces.filter((p) => p.canChangeLength).map((p) => p.name);
  expect(names(open())).toEqual(BODY);
  const outline = poly(1, [[0, 0], [50, 0], [50, 300], [0, 300]]);
  const seamed = dxf(block('Skirt', 'M', [...outline, ...poly(14, [[5, 5], [45, 5], [45, 295], [5, 295]]), ...line(7, [20, 100], [20, 200])]));
  expect(names(open(seamed))).toEqual([]);
});

test('the other sizes in the file stay as they are', () => {
  const other = (text: string) => unwrap(parseDxf(text)).blocks.find(({ size }) => size === 'L')!.paths.map(({ points }) => points.map(({ x, y }) => [x, y]));
  const { after } = unwrap(engine.preview(unwrap(engine.open(garment())), change(8, ['Body FR', 'Body BK'])));
  expect(other(after.source)).toEqual(other(garment()));
});

privateTest.each(['GMX1016', 'GMX1416', 'SS17', 'MEN_CLASSIC_TEE', 'GMH1006', 'clo-', 'clo2-', 'GLX4802', 'A232'])('%s: every adjustable piece changes by the exact amount and can be saved', (prefix) => {
  const first = engine.open(fixture(prefix));
  const session = first.ok ? first.value : unwrap(engine.open(fixture(prefix), { size: first.error.sizes![0]! }));
  const names = session.pattern.pieces.filter((p) => p.canChangeLength).map(({ name }) => name);
  for (const name of names) {
    for (const mm of [10, -10]) {
      const result = engine.preview(session, change(mm, [name]));
      if (!result.ok) { expect(result.error.code).toBe('invalid-geometry'); continue; }
      expect(result.value.pieceLengths[0]!.after - result.value.pieceLengths[0]!.before).toBeCloseTo(mm, 1);
      expect(engine.exportDxf(result.value.after).ok).toBe(true);
    }
  }
});
