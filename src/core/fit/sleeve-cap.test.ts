import type { Adjustment, PatternPiece, PatternSession } from '../../shared/pattern';
import { distance, dot, last, length, sub, unit } from '../geometry';
import { gapTo } from './field';
import { patternEngine as engine } from '../index';
import { CUT_LINE_NOTE } from '../measured-notes';
import { upDirection } from '../neck';
import { unwrap } from '../sample';
import { readSeams } from '../seams/shape';
import { openConfirmed, openTemplate, pieceEnding, rotated, templateText } from '../testing-templates';

const POLO = 'SS17_M_POLO_REG_ASTM.DXF', GMX = 'GMX1016S18_AAMA.DXF', TEE = 'MEN_CLASSIC_TEE.DXF';
const cap = (mm: number, pieceNames: readonly string[]): Adjustment => ({ kind: 'change-sleeve-cap', mm, pieceNames });
const pieceIn = (session: PatternSession, { id }: PatternPiece) => session.pattern.pieces.find((piece) => piece.id === id)!;

/** Perpendicular height of the cap peak above the line joining the two underarms. */
function orthCapHeight(piece: PatternPiece): number {
  const pts = readSeams(piece)!.cap!.points, up = upDirection(piece);
  const base = unit(sub(last(pts), pts[0]!));
  const perp = dot({ x: -base.y, y: base.x }, up) >= 0 ? { x: -base.y, y: base.x } : { x: base.y, y: -base.x };
  return Math.max(...pts.map((p) => dot(sub(p, pts[0]!), perp)));
}

function capSpan(piece: PatternPiece): number {
  const pts = readSeams(piece)!.cap!.points;
  return distance(pts[0]!, last(pts));
}

function sleeveLength(piece: PatternPiece): number {
  const up = upDirection(piece), levels = piece.outline.map((p) => dot(p, up));
  return Math.max(...levels) - Math.min(...levels);
}

describe.each([
  [POLO, ['SL1'], [3, -3, 5, -5]] as const,
  [GMX, ['SS', 'SS1'], [3, -3]] as const,
])('%s', (file, endings, amounts) => {
  const before = openTemplate(file);
  const sleeves = endings.map((end) => pieceEnding(before, end));

  test.each(amounts)('%d mm changes cap height, keeps ease, cuff, grainline and body fixed, and walks notches', (mm) => {
    const result = unwrap(engine.preview(before, cap(mm, sleeves.map(({ name }) => name))));
    expect(result.warnings[0]).toBe(CUT_LINE_NOTE);
    const notes = result.warnings.join(' ');
    expect(notes).toMatch(/소매산 높이/);
    expect(notes).toMatch(/소매산 길이.*이세/);
    expect(notes).toMatch(/몸판 암홀.*소매부리.*고정/);
    expect(notes).toMatch(/소매통/);
    expect(notes).toMatch(/소매 기장/);
    expect(notes).toMatch(/노치/);

    for (const old of sleeves) {
      const next = pieceIn(result.after, old);
      expect(orthCapHeight(next) - orthCapHeight(old)).toBeCloseTo(mm, 2);
      expect(sleeveLength(next) - sleeveLength(old)).toBeCloseTo(mm, 2);
      // Raising the cap narrows the bicep to keep cap length; lowering it widens the bicep.
      expect(Math.sign(capSpan(next) - capSpan(old))).toBe(-Math.sign(mm));
      // Cuff points and grainline stay fixed.
      const shape = readSeams(old)!;
      for (const side of shape.sides) {
        const cuffEnd = side.points[0]!;
        expect(next.outline[old.outline.indexOf(cuffEnd)]!).toEqual(cuffEnd);
      }
      expect(next.grainline).toEqual(old.grainline);
      // Every notch stays on the outline.
      next.notches.forEach((n) => expect(gapTo(next.outline, n)).toBeLessThan(0.1));
    }

    // Body pieces stay completely unchanged.
    for (const bodyEnd of ['FR', 'BK']) {
      const old = pieceEnding(before, bodyEnd);
      expect(pieceIn(result.after, old).outline).toEqual(old.outline);
    }

    // Armhole-cap length, ease, and notch sections stay preserved.
    const capSeams = result.seams!.filter(({ pair }) => pair.kind === 'armhole-cap');
    expect(capSeams.length).toBeGreaterThanOrEqual(sleeves.length);
    for (const seam of capSeams) {
      expect(Math.abs(seam.newGap)).toBeLessThan(0.2);
      seam.sections.forEach(({ newGap }) => expect(Math.abs(newGap)).toBeLessThan(1));
    }

    // Underarm joints remain within the 5-degree limit.
    for (const seam of result.seams!.filter(({ pair }) => pair.kind === 'underarm')) {
      expect(seam.joints.every(({ status }) => status !== 'unresolved')).toBe(true);
    }

    // Round-trip export matches coordinates.
    const saved = unwrap(engine.exportDxf(result.after));
    const reopened = unwrap(engine.open(saved, before.options));
    for (const old of sleeves) {
      const next = pieceIn(result.after, old), again = pieceIn(reopened, old);
      next.outline.forEach((p, i) => expect(distance(p, again.outline[i]!)).toBeLessThan(0.01));
    }
  });

  test('a quarter-turn rotated drawing gives the same cap height, cap length and bicep width', () => {
    const turned = openConfirmed(rotated(templateText(file), 1));
    const names = sleeves.map(({ name }) => name);
    const straight = unwrap(engine.preview(before, cap(3, names)));
    const spun = unwrap(engine.preview(turned, cap(3, names)));
    for (const old of sleeves) {
      const a = pieceIn(straight.after, old), b = pieceIn(spun.after, old);
      expect(orthCapHeight(b)).toBeCloseTo(orthCapHeight(a), 2);
      expect(capSpan(b)).toBeCloseTo(capSpan(a), 2);
      expect(length(readSeams(b)!.cap!.points)).toBeCloseTo(length(readSeams(a)!.cap!.points), 2);
    }
  });
});

test('limits and invalid amounts are refused clearly', () => {
  const polo = openTemplate(POLO), sleeve = pieceEnding(polo, 'SL1').name;
  for (const mm of [0, Number.NaN, Infinity]) {
    expect(engine.preview(polo, cap(mm, [sleeve])).ok).toBe(false);
  }
  expect(engine.preview(polo, cap(10.5, [sleeve]))).toMatchObject({ ok: false, error: { message: expect.stringContaining('10mm까지') } });
  expect(engine.preview(polo, cap(-10.5, [sleeve]))).toMatchObject({ ok: false, error: { message: expect.stringContaining('10mm까지') } });
});

test('short sleeves that would exceed the 5-degree cuff kink limit are refused with the cause', () => {
  const polo = openTemplate(POLO);
  expect(engine.preview(polo, cap(10, [pieceEnding(polo, 'SL1').name]))).toMatchObject({
    ok: false, error: { message: expect.stringMatching(/이음각.*5°/) },
  });
  const gmx = openTemplate(GMX);
  expect(engine.preview(gmx, cap(5, [pieceEnding(gmx, 'SS').name]))).toMatchObject({
    ok: false, error: { message: expect.stringMatching(/이음각.*5°/) },
  });
});

test.each([
  [TEE, 'REGULAR TEESL1', /내부선의 용도|암홀을 확인할 수 없어/],
  [TEE, 'REGULAR TEESL BK', /셋인 소매/],
  ['GMX1416S18_AAMA.DXF', 'GMX1416S18SS', /래글런 소매/],
  ['A232F4ORU001.dxf', 'L-AMX1408F22-SL_selffabric_1', /래글런 소매/],
  ['GMH2446F17_INCLALLOWANCE_AAMA.DXF', 'GMH2446F17SA', /완성선/],
  ['GMH1006F18_AAMA.DXF', 'GMH1006FSL', /내부선의 용도/],
  ['GMH1006F18_AAMA.DXF', 'GMH1006FLS', /외곽선이 스스로 겹쳐/],
  ['GLX4802S19_AAMA.DXF', 'GLX4802SLS', /하의/],
  ['ORILEGWB_AAMA.DXF', 'ORILEG WB LL', /셋인 소매/],
  ['clo-pattern.dxf', '11', /셋인 소매/],
])('%s (%s): refusal states the specific cause', (file, pieceName, message) => {
  const session = openConfirmed(templateText(file));
  for (const mm of [3, -3]) {
    const result = engine.preview(session, cap(mm, [pieceName]));
    expect(!result.ok && result.error.message).toMatch(message);
  }
});

test('clo2-pattern.dxf refuses sleeve cap change after confirming cm units', () => {
  const source = templateText('clo2-pattern.dxf');
  const cm = unwrap(engine.open(source, { units: 'cm' }));
  const confirmed = unwrap(engine.open(source, { units: 'cm', pieceUp: Object.fromEntries(cm.pattern.pieces.map((p) => [p.id, 'up'])) }));
  const result = engine.preview(confirmed, cap(3, [confirmed.pattern.pieces[0]!.name]));
  expect(!result.ok && result.error.message).toMatch(/셋인 소매/);
});

test('changing only one of two equal sleeves is said', () => {
  const before = openTemplate('GMX1016S18_AAMA.DXF');
  const warnings = (pieceNames: string[]) => unwrap(engine.preview(before, { kind: 'change-sleeve-cap', mm: 3, pieceNames })).warnings.join(' ');
  expect(warnings(['GMX1016S18SS'])).toMatch(/‘GMX1016S18SS1’.*그대로.*좌우/);
  expect(warnings(['GMX1016S18SS', 'GMX1016S18SS1'])).not.toMatch(/좌우/);
});
