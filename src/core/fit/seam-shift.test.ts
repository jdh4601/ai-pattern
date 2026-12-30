import type { Adjustment, PatternPiece, PatternSession } from '../../shared/pattern';
import { distance, last, length } from '../geometry';
import { patternEngine as engine } from '../index';
import { unwrap } from '../sample';
import { provenSeams } from '../seams/check';
import { followed } from '../seams/walk';
import { readSeams } from '../seams/shape';
import { openTemplate, pieceEnding, rotated, templateText } from '../testing-templates';

const POLO = 'SS17_M_POLO_REG_ASTM.DXF', GMX = 'GMX1016S18_AAMA.DXF';
const namesOf = (session: PatternSession) => ['FR', 'BK'].map((end) => pieceEnding(session, end).name);
const shift = (session: PatternSession, mm: number): Adjustment => ({ kind: 'shift-shoulder-seam', mm, pieceNames: namesOf(session) });

/** Lengths of the armhole and the neck of one piece, followed from the first drawing. */
function lines(after: PatternSession, piece: PatternPiece) {
  const next = after.pattern.pieces.find(({ id }) => id === piece.id)!, seams = readSeams(piece)!;
  const at = (points: typeof piece.outline) => points.map((p) => next.outline[piece.outline.indexOf(p)]!);
  return { next, seams, at, armhole: length(at(seams.armholes[0]!.points)), neck: length(at(seams.neck!.points)) };
}

describe.each([POLO, GMX])('%s', (file) => {
  const before = openTemplate(file);
  test.each([5, -5, 10, -10])('%d mm moves a strip from one body to the other', (mm) => {
    const result = unwrap(engine.preview(before, shift(before, mm)));
    const [front, back] = ['FR', 'BK'].map((end) => pieceEnding(before, end)) as [PatternPiece, PatternPiece];
    for (const [piece, sign] of [[front, -1], [back, 1]] as const) {
      const now = lines(result.after, piece);
      expect(now.armhole - length(now.seams.armholes[0]!.points)).toBeCloseTo(sign * mm, 0);
      expect(now.neck - length(now.seams.neck!.points)).toBeCloseTo(sign * mm, 0);
      const side = now.seams.sides[0]!.points;
      now.at(side).forEach((p, i) => expect(distance(p, side[i]!)).toBeLessThan(0.01));
      const centre = last(now.seams.neck!.points);
      expect(distance(now.at([centre])[0]!, centre)).toBeLessThan(0.01);
      expect(now.next.grainline).toEqual(piece.grainline);
    }
    const { measurementsBefore: old, measurementsAfter: next } = result;
    expect(Math.abs(next!.neckTotal - old!.neckTotal)).toBeLessThan(0.3);
    expect(Math.abs(next!.armholeTotal - old!.armholeTotal)).toBeLessThan(0.3);
    expect(next!.collarLength).toBeCloseTo(old!.collarLength, 3);
    const shoulder = result.seams!.find(({ pair }) => pair.kind === 'shoulder')!;
    expect(Math.abs(shoulder.newGap)).toBeLessThan(0.1);
    expect(shoulder.joints.every(({ status }) => status !== 'unresolved')).toBe(true);
    for (const cap of result.seams!.filter(({ pair }) => pair.kind === 'armhole-cap')) {
      expect(cap.after.b).toBeCloseTo(cap.before.b, 2);
      cap.sections.forEach(({ newGap }) => expect(Math.abs(newGap)).toBeLessThan(0.5));
    }
    expect(engine.exportDxf(result.after).ok).toBe(true);
    expect(result.warnings.join(' ')).toMatch(/카라.*노치/);
  });
});

test('moving the seam forward and back again restores the lengths', () => {
  const before = openTemplate(POLO), there = unwrap(engine.preview(before, shift(before, 5))).after;
  const back = unwrap(engine.preview(there, shift(there, -5))).after;
  const shoulders = [before, back].map((session) => provenSeams(session).find(({ kind }) => kind === 'shoulder')!.a[0]!.points);
  expect(Math.abs(length(shoulders[1]!) - length(shoulders[0]!))).toBeLessThan(0.3);
  expect(followed(before.pattern, back.pattern, provenSeams(before)[0]!)).not.toBeNull();
});

test('a sideways copy moves the same strip', () => {
  const rows = [openTemplate(POLO), unwrap(engine.open(rotated(templateText(POLO), 1)))].map((session) =>
    unwrap(engine.preview(session, shift(session, 5))).seams!.map(({ after }) => after.a));
  rows[0]!.forEach((value, i) => expect(value).toBeCloseTo(rows[1]![i]!, 1));
});

test('both bodies and a proven shoulder are needed', () => {
  const polo = openTemplate(POLO), raglan = openTemplate('GMX1416S18_AAMA.DXF');
  expect(engine.preview(polo, { kind: 'shift-shoulder-seam', mm: 5, pieceNames: [namesOf(polo)[0]!] })).toMatchObject({ ok: false, error: { message: expect.stringMatching(/앞판과 뒤판/) } });
  expect(engine.preview(raglan, shift(raglan, 5))).toMatchObject({ ok: false, error: { message: expect.stringMatching(/어깨선/) } });
  expect(engine.preview(polo, shift(polo, 11))).toMatchObject({ ok: false, error: { message: expect.stringMatching(/10mm/) } });
});

test('the sewn neck keeps its shape, so the old corner stays at its place on the back', () => {
  const before = openTemplate(POLO), piece = pieceEnding(before, 'BK');
  const { after } = unwrap(engine.preview(before, shift(before, 5)));
  const next = after.pattern.pieces.find(({ id }) => id === piece.id)!;
  const corner = readSeams(piece)!.neck!.points[0]!;
  expect(Math.min(...next.outline.map((p) => distance(p, corner)))).toBeLessThan(0.01);
});
