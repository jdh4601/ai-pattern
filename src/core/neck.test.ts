import type { Pattern, Point } from '../shared/pattern';
import { formatCm, formatNeckCollarDifference } from '../shared/measure';
import { garment, unwrap } from './sample';
import { fixture, privateTest } from './private-fixtures';
import { open } from './open';

function checkLayout(pattern: Pattern) {
  let end = -Infinity;
  for (const { pieceId, matrix: { a, b, c, d, e, f } } of pattern.placements) {
    const piece = pattern.pieces.find(p => p.id === pieceId)!;
    const xs = piece.outline.map(p => a * p.x + c * p.y + e);
    expect(Math.min(...xs)).toBeGreaterThan(end);
    end = Math.max(...xs);
    const y = (p: Point) => b * p.x + d * p.y + f;
    const neck = piece.edges.find(edge => edge.role.endsWith('-neck'));
    if (neck) expect(Math.max(...neck.points.map(y))).toBeLessThan(Math.max(...piece.outline.map(y)) / 2);
    const collar = piece.edges.find(edge => edge.role === 'collar-attach');
    if (collar) expect(Math.max(...collar.points.map(y))).toBeLessThan(1);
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
