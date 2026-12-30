import type { Adjustment, PatternPiece, PatternSession } from '../../shared/pattern';
import { dot, last, length, sub } from '../geometry';
import { patternEngine as engine } from '../index';
import { upDirection } from '../neck';
import { unwrap } from '../sample';
import { readSeams } from '../seams/shape';
import { openTemplate, pieceEnding, rotated, templateText } from '../testing-templates';

const POLO = 'SS17_M_POLO_REG_ASTM.DXF', GMX = 'GMX1016S18_AAMA.DXF';
const balance = (mm: number, pieceNames: readonly string[]): Adjustment => ({ kind: 'change-body-balance', mm, pieceNames });
const pieceIn = (session: PatternSession, { id }: PatternPiece) => session.pattern.pieces.find((piece) => piece.id === id)!;

describe.each([[POLO, 'FR'], [POLO, 'BK'], [GMX, 'FR'], [GMX, 'BK']])('%s %s', (file, end) => {
  const before = openTemplate(file), piece = pieceEnding(before, end), seams = readSeams(piece)!, up = upDirection(piece);
  test.each([5, -5, 10, -10])('%d mm lengthens only the part above the chest', (mm) => {
    const result = unwrap(engine.preview(before, balance(mm, [piece.name])));
    const next = pieceIn(result.after, piece);
    const moved = (points: readonly PatternPiece['outline'][number][]) => points.map((p) => sub(next.outline[piece.outline.indexOf(p)]!, p));
    for (const by of moved([...seams.neck!.points, ...seams.shoulders[0]!.points])) {
      expect(dot(by, up)).toBeCloseTo(mm, 2);
      expect(Math.hypot(by.x, by.y)).toBeCloseTo(Math.abs(mm), 2);
    }
    for (const by of moved(seams.sides[0]!.points)) expect(Math.hypot(by.x, by.y)).toBeLessThan(0.01);
    expect(next.grainline).toEqual(piece.grainline);
    const { measurementsBefore: old, measurementsAfter: now } = result;
    for (const key of ['neckTotal', 'collarLength', 'frontNeckDepth', 'frontShoulder', 'backShoulder'] as const) expect(now![key]).toBeCloseTo(old![key], 1);
    for (const seam of result.seams!) {
      if (seam.pair.kind === 'shoulder' || seam.pair.kind === 'side') expect(seam.status).toBe('ok');
      if (seam.pair.kind !== 'armhole-cap') continue;
      expect(Math.sign(seam.after.a - seam.before.a)).toBe(Math.sign(mm));
      expect(seam.newGap).toBeCloseTo(0, 1);
      seam.sections.forEach(({ newGap }) => expect(Math.abs(newGap)).toBeLessThan(1));
    }
    expect(engine.exportDxf(result.after).ok).toBe(true);
  });
});

test('the placket moves with the neck and keeps its length', () => {
  const before = openTemplate(POLO), front = pieceEnding(before, 'FR');
  const result = unwrap(engine.preview(before, balance(5, [front.name])));
  const lines = pieceIn(result.after, front).internalLines, [i] = front.internalLines.flatMap((line, j) => (Math.abs(length(line) - 135) < 0.1 ? [j] : []));
  expect(length(lines[i!]!)).toBeCloseTo(length(front.internalLines[i!]!), 2);
  expect(dot(sub(last(lines[i!]!), last(front.internalLines[i!]!)), upDirection(front))).toBeCloseTo(5, 2);
  expect(result.warnings.join(' ')).toMatch(/앞트임/);
});

test('a sideways copy gives the same lengths', () => {
  const rows = [openTemplate(POLO), unwrap(engine.open(rotated(templateText(POLO), 1)))].map((session) =>
    unwrap(engine.preview(session, balance(5, [pieceEnding(session, 'BK').name]))).seams!.map(({ after }) => after.a));
  rows[0]!.forEach((value, i) => expect(value).toBeCloseTo(rows[1]![i]!, 1));
});

test('a raglan body is refused with a reason', () => {
  const before = openTemplate('GMX1416S18_AAMA.DXF');
  expect(engine.preview(before, balance(5, [pieceEnding(before, 'FR').name]))).toMatchObject({ ok: false, error: { message: expect.stringMatching(/어깨선/) } });
});
