import type { Adjustment, PatternPiece, PatternSession, SolutionPreview } from '../shared/pattern';
import { cross, distance, dot, last, unit, span } from './geometry';
import { patternEngine as engine } from './index';
import { upDirection } from './neck';
import { unwrap } from './sample';
import { readSeams } from './seams/shape';
import { openTemplate, pieceEnding } from './testing-templates';

const POLO = 'SS17_M_POLO_REG_ASTM.DXF', GMX = 'GMX1016S18_AAMA.DXF';
const lengthOf = (session: PatternSession, endings: readonly string[], mm: number): Adjustment =>
  ({ kind: 'change-length', mm, pieceNames: endings.map((ending) => pieceEnding(session, ending).name) });
const afterOf = ({ after }: SolutionPreview, piece: PatternPiece) => after.pattern.pieces.find(({ id }) => id === piece.id)!;
const cuffOf = (piece: PatternPiece) => { const [a, b] = readSeams(piece)!.sides; return distance(a!.points[0]!, b!.points[0]!); };

test.each([[POLO, 'SL1', -20], [POLO, 'SL1', -30], [POLO, 'SL1', 30], [GMX, 'S18SS', -20], [GMX, 'S18SS', -30], [GMX, 'S18SS', 30], [GMX, 'SS1', -30]])(
  '%s: %s %d mm moves the cuff along the side seam without a new kink', (file, ending, mm) => {
    const before = openTemplate(file), piece = pieceEnding(before, ending), preview = unwrap(engine.preview(before, lengthOf(before, [ending], mm)));
    const next = afterOf(preview, piece), up = upDirection(piece);
    for (const { points } of readSeams(piece)!.sides) {
      const [corner, second] = points, moved = next.outline[piece.outline.indexOf(corner!)]!;
      // The corner has moved by the amount and still lies on the old side seam. Everything above it stays.
      expect(dot(moved, up) - dot(corner!, up)).toBeCloseTo(-mm, 2);
      expect(Math.abs(cross(unit(span([corner!, second!])), { x: moved.x - corner!.x, y: moved.y - corner!.y }))).toBeLessThan(0.01);
      for (const point of points.slice(1)) expect(distance(next.outline[piece.outline.indexOf(point)]!, point)).toBeLessThan(0.001);
    }
    const underarm = preview.seams!.find(({ pair }) => pair.kind === 'underarm' && pair.a[0]!.pieceName === piece.name)!;
    expect(underarm.bend!.change).toBeLessThan(0.05);
    for (const joint of underarm.joints) expect(Math.abs(joint.change)).toBeLessThan(2);
    expect(Math.sign(cuffOf(next) - cuffOf(piece))).toBe(-Math.sign(mm));
    expect(next.grainline).toEqual(piece.grainline);
    expect(preview.cutWarnings!.join(' ')).toMatch(/옆선을 따라 .*소매부리.*\d+\.\dcm → \d+\.\dcm.*\d+\.\dmm/);
    expect(engine.exportDxf(preview.after).ok).toBe(true);
  });

test('upright lines inside the sleeve stay upright and end at the new cuff', () => {
  const before = openTemplate(POLO), piece = pieceEnding(before, 'SL1'), next = afterOf(unwrap(engine.preview(before, lengthOf(before, ['SL1'], -30))), piece);
  const upright = piece.internalLines.flatMap((line, i) => (line.length === 2 && Math.abs(cross(unit(span(line)), upDirection(piece))) < 0.001 && distance(line[0]!, line[1]!) > 200 ? [i] : []));
  expect(upright.length).toBeGreaterThan(3);
  for (const i of upright) {
    const line = next.internalLines[i]!;
    expect(Math.abs(cross(unit(span(line)), upDirection(piece)))).toBeLessThan(0.001);
    expect(distance(piece.internalLines[i]![0]!, last(piece.internalLines[i]!)) - distance(line[0]!, last(line))).toBeCloseTo(30, 1);
  }
});

test('the band of the cuff is named with the millimetres it needs', () => {
  const before = openTemplate(GMX), preview = unwrap(engine.preview(before, lengthOf(before, ['SS1'], -20)));
  const change = cuffOf(afterOf(preview, pieceEnding(before, 'SS1'))) - cuffOf(pieceEnding(before, 'SS1'));
  expect(preview.cutWarnings!.join(' ')).toMatch(/‘GMX1016S18CU’/);
  const told = Number(/(\d+\.\d)mm 넓어/.exec(preview.cutWarnings!.join(' '))![1]);
  expect(Math.abs(told - change)).toBeLessThan(0.5);
});

test('up to 3° the cuff keeps its width as before, and says so', () => {
  const before = openTemplate(POLO), piece = pieceEnding(before, 'SL1'), preview = unwrap(engine.preview(before, lengthOf(before, ['SL1'], -10)));
  expect(cuffOf(afterOf(preview, piece))).toBeCloseTo(cuffOf(piece), 2);
  expect(preview.warnings.join(' ')).toMatch(/소매부리 폭\(37\.1cm\)을 그대로/);
});

test('a body changed together with a sleeve is the same as without the new way', () => {
  const before = openTemplate(POLO), all = lengthOf(before, ['FR', 'BK', 'SL1'], -20), old = unwrap(engine.replayLegacy!(before, all, 2)), now = unwrap(engine.preview(before, all));
  for (const ending of ['FR', 'BK']) expect(afterOf(now, pieceEnding(before, ending)).outline).toEqual(afterOf(old, pieceEnding(before, ending)).outline);
  expect(cuffOf(afterOf(now, pieceEnding(before, 'SL1')))).toBeGreaterThan(cuffOf(pieceEnding(before, 'SL1')) + 5);
});
