import type { PatternSession, SolutionPreview, WidthAdjustment } from '../../shared/pattern';
import { err } from '../../shared/result';
import { parseDxf } from '../dxf/document';
import { distance, last } from '../geometry';
import { patternEngine as engine } from '../index';
import { measuredCutNotes } from '../measured-notes';
import { unwrap } from '../sample';
import { readSeams } from '../seams/shape';
import { openTemplate } from '../testing-templates';
import { fitToBody } from './body-width';
import { capHeightOf } from './cap';

const POLO = 'SS17_M_POLO_REG_ASTM.DXF', GMX = 'GMX1016S18_AAMA.DXF', RAGLAN = 'GMX1416S18_AAMA.DXF';
const bodies = ({ pattern }: PatternSession) => pattern.pieces.filter(({ kind }) => kind === 'front' || kind === 'back').map(({ name }) => name);
const width = (names: readonly string[], mm: number, basis: 'piece' | 'girth' = 'piece'): WidthAdjustment =>
  ({ kind: 'change-width', part: 'body', basis, mm, pieces: names.map((pieceName) => ({ pieceName, copies: 1 })) });
const capSeams = ({ seams }: SolutionPreview) => seams!.filter(({ pair }) => pair.kind === 'armhole-cap');
const largest = (preview: SolutionPreview) =>
  Math.max(...capSeams(preview).flatMap((seam) => [seam, ...seam.sections]).map(({ newGap }) => Math.abs(newGap)));

test.each([[POLO, -10], [POLO, -5], [POLO, 5], [POLO, 10], [GMX, -10], [GMX, 5], [GMX, 10]])('%s: the cap follows the armhole when the body changes by %d mm', (file, mm) => {
  const before = openTemplate(file), preview = unwrap(engine.preview(before, width(bodies(before), mm)));
  expect(capSeams(preview).length).toBeGreaterThan(0);
  expect(Math.abs(capSeams(preview)[0]!.newGap)).toBeLessThan(0.1);
  expect(largest(preview)).toBeLessThanOrEqual(1.005);
  for (const piece of before.pattern.pieces.filter(({ kind }) => kind === 'sleeve')) {
    const { sides, cap } = readSeams(piece)!, next = preview.after.pattern.pieces.find(({ id }) => id === piece.id)!;
    const at = (p: typeof piece.outline[number]) => next.outline[piece.outline.indexOf(p)]!;
    // The underarms and the cuff stay.
    for (const { points } of sides) for (const p of [points[0]!, last(points)]) expect(distance(at(p), p)).toBeLessThan(0.001);
    expect(Math.abs(capHeightOf(next, cap!.points.map(at)) - capHeightOf(piece, cap!.points))).toBeGreaterThan(0.1);
  }
  expect(preview.warnings.join(' ')).toMatch(/소매산 높이를 \d+\.\dcm → \d+\.\dcm로 바꿔 새 암홀 길이와 기존 이세에 맞추고/);
});

test('a body width that hardly changes the armhole leaves the sleeve alone', () => {
  const before = openTemplate(POLO), preview = unwrap(engine.preview(before, width(bodies(before), 3)));
  const sleeve = before.pattern.pieces.find(({ kind }) => kind === 'sleeve')!;
  expect(largest(preview)).toBeLessThanOrEqual(1.005);
  expect(preview.after.pattern.pieces.find(({ id }) => id === sleeve.id)!.outline).toEqual(sleeve.outline);
});

test('small widths one after another fit the cap as soon as they add up to 1 mm', () => {
  const before = openTemplate(POLO), names = bodies(before);
  const second = [3, 3].reduce((session, mm) => unwrap(engine.preview(session, width(names, mm))).after, before);
  const third = unwrap(engine.preview(second, width(names, 3)));
  expect(largest(third)).toBeLessThanOrEqual(1.005);
});

test('a raglan has no cap to fit, so its difference is told in mm or refused', () => {
  const before = openTemplate(RAGLAN), results = [3, 5, 8, 10, 15, 20, 30, 40].map((mm) => engine.preview(before, width(bodies(before), mm)));
  const applied = results.flatMap((result) => (result.ok ? [result.value] : []));
  for (const preview of applied) {
    expect(largest(preview)).toBeLessThanOrEqual(2.005);
    if (largest(preview) > 1.005) expect(preview.cutWarnings!.join(' ')).toMatch(/암홀과 소매산의 길이 차이가 .*\d\.\dmm/);
  }
});

test('a sleeve that cannot be fitted: up to 2 mm is told in mm, and more is refused', () => {
  const before = openTemplate(POLO), cannotRead = () => err({ code: 'invalid-geometry', message: '' } as const);
  // The old calculation changes the body alone.
  const after = (mm: number) => { const { after: session } = unwrap(engine.replayLegacy!(before, width(bodies(before), mm))); return { doc: unwrap(parseDxf(session.source)), after: session }; };
  const small = unwrap(fitToBody(after(5), before, cannotRead));
  expect(small.measured).toEqual([{ kind: 'cap-gap', pieceNames: ['SS17_M POLO REG SL1'] }]);
  expect(measuredCutNotes(before, small.drawn.after, small.measured).join(' ')).toMatch(/암홀과 소매산의 길이 차이가 .*최대 1\.3mm/);
  expect(fitToBody(after(10), before, cannotRead)).toMatchObject({ ok: false, error: { message: expect.stringMatching(/새로 2\.[89]mm 생겨 기준인 2mm/) } });
});
