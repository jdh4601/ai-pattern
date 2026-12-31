import type { Adjustment, PatternPiece, PatternSession, SolutionPreview } from '../shared/pattern';
import { cross, distance, dot, last, unit, span } from './geometry';
import { patternEngine as engine, seamEngine } from './index';
import { cuffSize } from './cuff';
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
  // The band is 285.5 mm for a cuff of 364.8 mm, so it is stretched when it is sewn on.
  const band = Number(/약 (\d+)mm 늘리면/.exec(preview.cutWarnings!.join(' '))![1]);
  expect(Math.abs(band - told * 285.5 / 364.8)).toBeLessThan(0.6);
  expect(preview.cutWarnings!.join(' ')).toMatch(/약 78%/);
});

/** The angle between the two ends of the cuff when the sleeve is sewn. */
const cuffJoint = (preview: SolutionPreview, name: string) => preview.seams!.find(({ pair }) => pair.kind === 'underarm' && pair.a[0]!.pieceName === name)!.joints.find(({ at }) => at === '소매부리')!;

test.each([[POLO, 'SL1'], [GMX, 'SS1'], ['GMX1416S18_AAMA.DXF', 'SS1'], ['GMH1006F18_AAMA.DXF', 'FSL']])('%s: no length of %s turns the end of the cuff by more than 3°', (file, ending) => {
  const before = openTemplate(file), piece = pieceEnding(before, ending);
  for (const mm of [-20, -15, -10, -8, -5, -3, 3, 5, 8, 10, 15, 20]) {
    const preview = unwrap(engine.preview(before, lengthOf(before, [ending], mm)));
    expect([mm, Math.abs(cuffJoint(preview, piece.name).change) <= 3]).toEqual([mm, true]);
  }
});

test('the end of the cuff is compared with the opened drawing', () => {
  const before = openTemplate(POLO), name = pieceEnding(before, 'SL1').name, step = lengthOf(before, ['SL1'], -5);
  const second = unwrap(engine.preview(unwrap(engine.preview(before, step)).after, step));
  expect(Math.abs(cuffJoint(second, name).change)).toBeLessThanOrEqual(3);
  expect(second.cutWarnings!.join(' ')).toMatch(/옆선을 따라/);
});

test.each([0.5, 1.5])('a band of %d times its length may be drawn on the fold, so no millimetres are told', (times) => {
  const before = openTemplate(GMX), band = pieceEnding(before, 'CU');
  const pieces = before.pattern.pieces.map((piece) => (piece === band ? { ...band, outline: band.outline.map(({ x, y }) => ({ x: x * times, y: y * times })) } : piece));
  const notes = unwrap(engine.preview({ ...before, pattern: { ...before.pattern, pieces } }, lengthOf(before, ['SS1'], -20))).cutWarnings!.join(' ');
  expect(notes).toMatch(/‘GMX1016S18CU’ 조각은 지금 부리의 약 (39|117)%.*골선/);
  expect(notes).not.toMatch(/약 \d+mm/);
});

test('a later change tells how far the cuff is from the opened drawing', () => {
  const before = openTemplate('GMX1416S18_AAMA.DXF'), first = unwrap(engine.preview(before, lengthOf(before, ['SS1'], -20)));
  expect(first.cutWarnings!.join(' ')).not.toMatch(/처음 연 도면/);
  const second = unwrap(engine.preview(first.after, lengthOf(before, ['SS1'], -10)));
  const change = cuffSize(pieceEnding(second.after, 'SS1'))!.line - cuffSize(pieceEnding(before, 'SS1'))!.line;
  expect(second.cutWarnings!.join(' ')).toContain(`처음 연 도면의 부리선보다 ${change.toFixed(1)}mm 넓습니다`);
});

test('up to 3° the cuff keeps its width as before, and says so', () => {
  const before = openTemplate(POLO), piece = pieceEnding(before, 'SL1'), preview = unwrap(engine.preview(before, lengthOf(before, ['SL1'], -5)));
  expect(cuffOf(afterOf(preview, piece))).toBeCloseTo(cuffOf(piece), 2);
  expect(preview.warnings.join(' ')).toMatch(/소매부리 폭\(37\.1cm\)을 그대로/);
});

test('a body changed together with a sleeve is the same as without the new way', () => {
  const before = openTemplate(POLO), all = lengthOf(before, ['FR', 'BK', 'SL1'], -20), old = unwrap(engine.replayLegacy!(before, all, 2)), now = unwrap(engine.preview(before, all));
  for (const ending of ['FR', 'BK']) expect(afterOf(now, pieceEnding(before, ending)).outline).toEqual(afterOf(old, pieceEnding(before, ending)).outline);
  expect(cuffOf(afterOf(now, pieceEnding(before, 'SL1')))).toBeGreaterThan(cuffOf(pieceEnding(before, 'SL1')) + 5);
});

test.each([[GMX, '56'], [GMX, '70'], ['GMX1416S18_AAMA.DXF', '70']])('%s size %s: a short sleeve keeps its direction, so it can be changed again', (file, size) => {
  const before = openTemplate(file, { size }), step = (mm: number) => lengthOf(before, ['SS1'], mm);
  const first = unwrap(engine.preview(before, step(-30)));
  expect(first.cutWarnings!.join(' ')).toMatch(/부리선이 \d+\.\dmm 넓어/);
  expect(engine.preview(first.after, step(5)).ok).toBe(true);
  // Its seams are still compared, so a change of the body still asks for the cap.
  const kinds = seamEngine.measureSeams(first.after).seams.map(({ pair }) => pair.kind);
  expect(kinds).toEqual(seamEngine.measureSeams(before).seams.map(({ pair }) => pair.kind));
});
