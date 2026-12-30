import type { Adjustment, PatternPiece, PatternSession, Point } from '../../shared/pattern';
import { patternEngine as engine } from '../index';
import { unwrap } from '../sample';
import { openConfirmed, openTemplate, pieceEnding, templateText } from '../testing-templates';
import { judgeJoint } from './kink';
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

test('shortening a tapered sleeve reports the new kink inside its side seam', () => {
  const before = openTemplate('A232F4ORU001.dxf');
  const sleeve = before.pattern.pieces.find(({ kind }) => kind === 'sleeve')!;
  const { warnings } = unwrap(engine.preview(before, { kind: 'change-length', mm: -30, pieceNames: [sleeve.name] }));
  expect(warnings.join(' ')).toMatch(/소매 옆선 안에 3\.2° 꺾임/);
});

test.each([[192.4, 180, 'warning'], [192.4, 190, 'ok'], [180, 192.4, 'unresolved'], [176, 186, 'unresolved'], [168, 178, 'warning']])(
  'a joint from %d to %d degrees is %s', (before, after, status) => expect(judgeJoint(before, after)).toBe(status));

test('a tapered sleeve distinguishes the vertical reduction from its actual sewn side lengths', () => {
  const before = openConfirmed(templateText('clo-pattern.dxf'));
  const result = unwrap(engine.preview(before, { kind: 'change-length', mm: -30, pieceNames: ['36'] }));
  const row = result.pieceLengths[0]!;
  expect(row.after - row.before).toBeCloseTo(-30, 1);
  expect(row.sideSeams).toHaveLength(2);
  for (const side of row.sideSeams!) expect(side.after - side.before).toBeCloseTo(-27.7, 1);
});
