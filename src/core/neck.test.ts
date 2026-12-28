import type { Adjustment, Pattern, Point } from '../shared/pattern';
import { formatCm, formatNeckCollarDifference } from '../shared/measure';
import { garment, unwrap } from './sample';
import { fixture, privateTest } from './private-fixtures';
import { open } from './open';
import { preview } from './solutions';

function bounds(pattern: Pattern) {
  return pattern.placements.map(({ pieceId, matrix: { a, b, c, d, e, f } }) => {
    const piece = pattern.pieces.find(p => p.id === pieceId)!;
    const x = (p: Point) => a * p.x + c * p.y + e;
    const y = (p: Point) => b * p.x + d * p.y + f;
    const xs = piece.outline.map(x), ys = piece.outline.map(y);
    return { piece, x, y, left: Math.min(...xs), right: Math.max(...xs),
      top: Math.min(...ys), bottom: Math.max(...ys) };
  });
}

function checkLayout(pattern: Pattern) {
  const boxes = bounds(pattern);
  const [front, back, collar] = boxes;
  expect(front!.left).toBeCloseTo(0);
  expect(back!.top).toBeCloseTo(0);
  expect(front!.bottom).toBeCloseTo(back!.bottom);
  expect(back!.left - front!.right).toBeCloseTo(53.4);
  expect(collar!.left - back!.right).toBeCloseTo(58.3);
  expect(collar!.top).toBeCloseTo(58.3);
  const attach = collar!.piece.edges.find(edge => edge.role === 'collar-attach')!;
  const xs = attach.points.map(collar!.x);
  expect(Math.abs(xs[0]! - xs.at(-1)!)).toBeLessThan(0.001);
  expect(collar!.right - Math.min(...xs)).toBeLessThan(1);
  for (const [i, box] of boxes.entries()) {
    if (i >= 3) expect(box.left - boxes[i - 1]!.right).toBeCloseTo(i === 3 ? 100 : 30);
    const neck = box.piece.edges.find(edge => edge.role.endsWith('-neck'));
    if (neck) expect(Math.max(...neck.points.map(box.y))).toBeLessThan(box.bottom / 2);
  }
}

privateTest('polo neckline, shoulders, armholes and placement', () => {
  const session = unwrap(open(fixture('SS17')));
  const m = unwrap(session.measurements);
  expect(m.neckTotal).toBeCloseTo(461.53, 2);
  expect(m.collarLength).toBeCloseTo(439.8, 1);
  expect(formatNeckCollarDifference(m)).toBe('2.2');
  expect([m.neckTotal, m.collarLength, m.frontNeckDepth, m.frontNeckWidth, m.backNeckWidth,
    m.frontShoulder, m.backShoulder, m.armholeTotal].map(formatCm))
    .toEqual(['46.2', '44.0', '8.1', '7.8', '8.9', '14.6', '14.6', '51.5']);
  checkLayout(session.pattern);
  expect(Math.abs(bounds(session.pattern)[0]!.top - 38.9)).toBeLessThan(0.1);
});

test('measures closed pieces, even when their blocks are out of order', () => {
  const session = unwrap(open(garment()));
  expect(unwrap(session.measurements)).toMatchObject({
    collarLength: 90, frontNeckDepth: 12, frontNeckWidth: 20, backNeckWidth: 20,
  });
  checkLayout(session.pattern);
});

test('missing folds or pieces keep the sheet viewable, without guessing measurements', () => {
  const missing = unwrap(open(garment(false)));
  expect(missing.measurements).toMatchObject({ error: { code: 'edges-unidentified' } });
  const source = garment().replace('Piece Name: Band CO', 'Piece Name: X');
  expect(unwrap(open(source)).measurements).toMatchObject({ error: { code: 'pieces-unidentified' } });
  expect(unwrap(open(source, { pieceRoles: { 'Band CO_M': 'collar' } })).measurements.ok).toBe(true);
});

test('user edge assignments take precedence over detection', () => {
  const session = unwrap(open(garment()));
  const front = session.pattern.pieces.find(p => p.role === 'front')!;
  const neck = front.edges.find(e => e.role === 'front-neck')!;
  expect(unwrap(open(session.source, { edgeRoles: { [front.id + '/' + neck.id]: 'other' } }))
    .measurements.ok).toBe(false);
});

test('unidentified pieces still have disjoint sheet bounds', () => {
  const source = garment().replace(/(Piece Name: )[^\r]+/g, '$1Unknown');
  const boxes = bounds(unwrap(open(source)).pattern);
  expect(boxes.length).toBe(4);
  boxes.slice(1).forEach((box, i) => expect(box.left - boxes[i]!.right).toBeCloseTo(30));
});

const adjustments: Adjustment[] = [
  { kind: 'raise-front-neck', mm: 5 }, { kind: 'narrow-neck', mm: 5 }, { kind: 'match-collar' },
];

test.each(adjustments)('keeps the original sheet anchors for %j', adjustment => {
  const original = unwrap(open(garment()));
  const { after } = unwrap(preview(original, adjustment));
  expect(after.pattern.placements).toEqual(original.pattern.placements);
  const [front, back] = bounds(after.pattern);
  expect(front!.bottom).toBeCloseTo(bounds(original.pattern)[0]!.bottom);
  expect(back!.bottom).toBeCloseTo(front!.bottom);
});
