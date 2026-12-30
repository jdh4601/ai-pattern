import type { Adjustment, PatternPiece, PatternSession, Point } from '../../shared/pattern';
import { patternEngine as engine } from '../index';
import { unwrap } from '../sample';
import { openTemplate, pieceEnding } from '../testing-templates';
import { checkSeams, measureSeams, seamWarnings } from './check';

const POLO = 'SS17_M_POLO_REG_ASTM.DXF';

/** The drawing with one corner of one piece moved. */
function withMoved(session: PatternSession, target: PatternPiece, corner: Point, by: Point): PatternSession {
  const move = (p: Point): Point => (p.x === corner.x && p.y === corner.y ? { x: p.x + by.x, y: p.y + by.y } : p);
  const pieces = session.pattern.pieces.map((piece) => (piece.id !== target.id ? piece : {
    ...piece, outline: piece.outline.map(move), edges: piece.edges.map((edge) => ({ ...edge, points: edge.points.map(move) })),
  }));
  return { ...session, pattern: { ...session.pattern, pieces } };
}

test('moving a shoulder tip by 5 mm is found as a kink of the armhole', () => {
  const before = openTemplate(POLO);
  const front = pieceEnding(before, 'FR');
  const shoulder = measureSeams(before).seams.find(({ pair }) => pair.kind === 'shoulder')!.pair;
  const tip = shoulder.a.find(({ pieceId }) => pieceId === front.id)!.points[0]!;
  const report = checkSeams(before, withMoved(before, front, tip, { x: 0, y: 5 }));
  const joints = report.seams.find(({ pair }) => pair.kind === 'shoulder')!.joints;
  expect(joints.map(({ at }) => at)).toEqual(['어깨 끝', '옆목점']);
  expect(Math.abs(joints[0]!.change)).toBeGreaterThan(5);
  expect(joints[0]!.status).toBe('unresolved');
  expect(joints[1]!.status).toBe('ok');
  expect(Math.abs(joints[1]!.change)).toBeLessThan(1);
  expect(seamWarnings(report).join(' ')).toMatch(/어깨 끝.*꺾임/);
});

test('an unchanged drawing has no new kink, even where its seams already meet at an angle', () => {
  const session = openTemplate(POLO);
  const { seams } = checkSeams(session, session);
  const joints = seams.flatMap((seam) => seam.joints);
  expect(joints.length).toBeGreaterThan(0);
  expect(joints.every(({ change, status }) => change === 0 && status === 'ok')).toBe(true);
  // The armholes of both bodies meet almost smoothly at the shoulder.
  expect(joints.find(({ at }) => at === '어깨 끝')!.before).toBeGreaterThan(170);
  expect(joints.find(({ at }) => at === '어깨 끝')!.before).toBeLessThan(190);
});

test('shortening front and back alike keeps every joint', () => {
  const before = openTemplate(POLO);
  const adjustment: Adjustment = { kind: 'change-length', mm: -30, pieceNames: ['FR', 'BK'].map((end) => pieceEnding(before, end).name) };
  const { seams } = unwrap(engine.preview(before, adjustment));
  expect(seams!.flatMap(({ joints }) => joints).every(({ status }) => status === 'ok')).toBe(true);
});
