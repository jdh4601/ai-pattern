import type { Adjustment, PatternPiece, PatternSession, Point } from '../../shared/pattern';
import { distance, dot, last, length } from '../geometry';
import { patternEngine as engine } from '../index';
import { upDirection } from '../neck';
import { unwrap } from '../sample';
import { readSeams } from '../seams/shape';
import { openTemplate, pieceEnding, rotated, templateText } from '../testing-templates';

const POLO = 'SS17_M_POLO_REG_ASTM.DXF', GMX = 'GMX1016S18_AAMA.DXF';
const slope = (mm: number, pieceNames: readonly string[]): Adjustment => ({ kind: 'change-shoulder-slope', mm, pieceNames });
const pieceIn = (session: PatternSession, { id }: PatternPiece) => session.pattern.pieces.find((piece) => piece.id === id)!;

/** Where the points of the first drawing are now. */
function follow(before: PatternPiece, after: PatternPiece, points: readonly Point[]): Point[] {
  return points.map((p) => after.outline[before.outline.indexOf(p)]!);
}

describe.each([[POLO, 'FR', 'BK'], [GMX, 'FR', 'BK']])('%s', (file, frontEnd, backEnd) => {
  const before = openTemplate(file);
  const front = pieceEnding(before, frontEnd), back = pieceEnding(before, backEnd);

  test.each([[5, [front]], [-5, [front]], [5, [back]], [-5, [back]], [5, [front, back]], [-5, [front, back]]] as const)(
    '%d mm moves only the shoulder tip and what follows it', (mm, pieces) => {
      const result = unwrap(engine.preview(before, slope(mm, pieces.map(({ name }) => name))));
      for (const piece of pieces) {
        const up = upDirection(piece), next = pieceIn(result.after, piece), seams = readSeams(piece)!;
        const [tip, neckPoint] = [seams.shoulders[0]!.points[0]!, last(seams.shoulders[0]!.points)];
        const [newTip, newNeck] = follow(piece, next, [tip, neckPoint]) as [Point, Point];
        expect(newTip.x - tip.x).toBeCloseTo(mm * up.x, 2);
        expect(newTip.y - tip.y).toBeCloseTo(mm * up.y, 2);
        expect(distance(newNeck, neckPoint)).toBeLessThan(0.01);
        // Only the neck beside the shoulder turns with it. The centre and the rest of the neck stay.
        const still = [...seams.sides[0]!.points, ...seams.neck!.points.filter((p) => distance(p, neckPoint) > 40)];
        follow(piece, next, still).forEach((p, i) => expect(distance(p, still[i]!)).toBeLessThan(0.01));
        expect(next.grainline).toEqual(piece.grainline);
      }
      for (const piece of [front, back].filter((p) => !pieces.some(({ id }) => id === p.id))) {
        expect(pieceIn(result.after, piece).outline).toEqual(piece.outline);
      }
      const seam = (kind: string) => result.seams!.filter(({ pair }) => pair.kind === kind);
      expect(Math.abs(seam('shoulder')[0]!.newGap)).toBeLessThanOrEqual(2);
      expect(seam('shoulder')[0]!.joints.map(({ status }) => status)).toEqual(['ok', 'ok']);
      expect(seam('side')[0]!.newGap).toBeCloseTo(0, 2);
      expect(Math.sign(seam('armhole-cap')[0]!.after.a - seam('armhole-cap')[0]!.before.a)).toBe(Math.sign(mm));
      for (const cap of seam('armhole-cap')) {
        expect(cap.newGap).toBeCloseTo(0, 1);
        cap.sections.forEach(({ newGap }) => expect(Math.abs(newGap)).toBeLessThanOrEqual(1));
      }
      expect(Math.abs(result.measurementsAfter!.neckTotal - result.measurementsBefore!.neckTotal)).toBeLessThan(0.3);
      expect(engine.exportDxf(result.after).ok).toBe(true);
    });

  test.each([10, -10])('%d mm on both bodies leaves no kink at the neck', (mm) => {
    const { seams, warnings } = unwrap(engine.preview(before, slope(mm, [front.name, back.name])));
    expect(seams!.find(({ pair }) => pair.kind === 'shoulder')!.joints.every(({ status }) => status !== 'unresolved')).toBe(true);
    expect(warnings.join(' ')).toMatch(/가봉에서 소매 방향/);
  });

  test('the sleeve keeps its width, its cuff and its side seams', () => {
    const { after } = unwrap(engine.preview(before, slope(5, [front.name])));
    for (const sleeve of before.pattern.pieces.filter(({ kind }) => kind === 'sleeve')) {
      const next = pieceIn(after, sleeve), seams = readSeams(sleeve)!;
      for (const { points } of seams.sides) follow(sleeve, next, points).forEach((p, i) => expect(distance(p, points[i]!)).toBeLessThan(0.01));
      expect(length(follow(sleeve, next, seams.cap!.points))).toBeGreaterThan(length(seams.cap!.points));
    }
  });
});

test.each([['SS17_M_POLO_REG_ASTM.DXF', 'FR'], ['GMX1016S18_AAMA.DXF', 'BK'], ['MEN_CLASSIC_TEE.DXF', 'TEEFR'], ['GMH1006F18_AAMA.DXF', 'FBK']])(
  '%s %s: no slope leaves a new difference of more than 2 mm between the shoulders', (file, ending) => {
    const before = openTemplate(file), pieceNames = [pieceEnding(before, ending).name];
    const results = Array.from({ length: 80 }, (_, i) => (i < 40 ? i - 40 : i - 39) / 4).map((mm) => engine.preview(before, { kind: 'change-shoulder-slope', mm, pieceNames }));
    const gaps = results.flatMap((result) => (result.ok ? [Math.abs(result.value.seams!.find(({ pair }) => pair.kind === 'shoulder')!.newGap)] : []));
    expect(Math.max(...gaps)).toBeLessThanOrEqual(2.005);
    expect(Math.max(...gaps)).toBeGreaterThan(1.9);
    const refused = results.flatMap((result) => (result.ok ? [] : [result.error.message]));
    expect(refused.join()).toMatch(/새로 2\.\d\dmm 생겨 기준인 2mm를 넘습니다/);
  });

test('a sideways copy gives the same lengths', () => {
  const measure = (session: PatternSession) => {
    const names = [pieceEnding(session, 'FR').name];
    return unwrap(engine.preview(session, slope(5, names))).seams!.map(({ after }) => [after.a, after.b]);
  };
  const turned = unwrap(engine.open(rotated(templateText(POLO), 1)));
  measure(turned).forEach((row, i) => row.forEach((value, j) => expect(value).toBeCloseTo(measure(openTemplate(POLO))[i]![j]!, 1)));
});

test('the tip of a whole body moves on both sides', () => {
  const before = openTemplate('GMH1006F18_AAMA.DXF');
  const front = pieceEnding(before, 'FBK'), seams = readSeams(front)!;
  const { after } = unwrap(engine.preview(before, slope(4, [front.name])));
  const next = pieceIn(after, front);
  for (const { points } of seams.shoulders) {
    const [tip] = follow(front, next, [points[0]!]);
    expect(dot({ x: tip!.x - points[0]!.x, y: tip!.y - points[0]!.y }, upDirection(front))).toBeCloseTo(4, 2);
  }
});

test.each([[0, /조정량/], [11, /10mm/], [Number.NaN, /조정량/]])('%d mm is refused', (mm, message) => {
  const before = openTemplate(POLO);
  expect(engine.preview(before, slope(mm, [pieceEnding(before, 'FR').name]))).toMatchObject({ ok: false, error: { message: expect.stringMatching(message) } });
});

test('a design line that ends at the armhole and the shoulder is not bent', () => {
  const before = openTemplate('MEN_CLASSIC_TEE.DXF');
  expect(engine.preview(before, slope(5, [pieceEnding(before, 'TEEBK').name]))).toMatchObject({ ok: false, error: { message: expect.stringMatching(/내부선의 용도/) } });
});

test('without a proven sleeve the new armhole length is stated', () => {
  const before = openTemplate('MEN_CLASSIC_TEE.DXF');
  const { warnings } = unwrap(engine.preview(before, slope(5, [pieceEnding(before, 'TEEFR').name])));
  expect(warnings.join(' ')).toMatch(/소매산은 함께 고치지 못했습니다.*24\.6cm → 25\.0cm/);
});

test('a raglan body has no shoulder seam to move', () => {
  const before = openTemplate('GMX1416S18_AAMA.DXF');
  expect(engine.preview(before, slope(5, [pieceEnding(before, 'FR').name]))).toMatchObject({ ok: false, error: { message: expect.stringMatching(/어깨선/) } });
});
