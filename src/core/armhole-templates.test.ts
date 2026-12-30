import type { ArmholeAdjustment, PatternPiece, PatternSession, Point } from '../shared/pattern';
import { distance, dot, last, sub } from './geometry';
import { gapTo } from './fit/field';
import { patternEngine as engine } from './index';
import { unwrap } from './sample';
import { readSeams } from './seams/shape';
import { openConfirmed, openTemplate, pieceEnding, rotated, templateText } from './testing-templates';

const POLO = 'SS17_M_POLO_REG_ASTM.DXF', GMX = 'GMX1016S18_AAMA.DXF', TEE = 'MEN_CLASSIC_TEE.DXF';
const depth = (mm: number): ArmholeAdjustment => ({ kind: 'change-armhole', basis: 'depth', mm });
const now = (session: PatternSession, { id }: PatternPiece) => session.pattern.pieces.find((piece) => piece.id === id)!;
const level = (piece: PatternPiece, p: Point, from: Point) => dot(sub(p, from), piece.up!);

describe.each([[POLO, ['SL1'], 3], [GMX, ['SS', 'SS1'], 2]] as const)('%s', (file, sleeves, fitting) => {
  const before = openTemplate(file);
  test.each([10, 5, 3, -3, -5, -10])('the underarm moves by %d mm, and the shoulder, neck, centre, waist and hem stay', (mm) => {
    const result = unwrap(engine.preview(before, depth(mm)));
    for (const ending of ['FR', 'BK']) {
      const old = pieceEnding(before, ending), next = now(result.after, old), shape = readSeams(old)!;
      const arm = shape.armholes[0]!.points, underarm = arm[0]!, top = level(old, last(arm), underarm);
      const moved = next.outline[old.outline.indexOf(underarm)]!;
      expect(level(old, moved, underarm)).toBeCloseTo(-mm, 2);
      expect(distance(moved, underarm)).toBeCloseTo(Math.abs(mm), 2);
      old.outline.forEach((p, i) => {
        const h = level(old, p, underarm);
        if (h > 0.6 * top || h < -225 || (gapTo(arm, p) > 0.01 && gapTo(shape.sides[0]!.points, p) > 0.01)) expect(next.outline[i]).toEqual(p);
      });
      old.notches.forEach((p, i) => { if (level(old, p, underarm) < -200) expect(distance(next.notches[i]!, p)).toBeLessThan(0.01); });
      // Lines that end on the outline still do.
      old.internalLines.forEach((line, i) => [0, line.length - 1].forEach((end) => {
        expect(gapTo(next.outline, next.internalLines[i]![end]!)).toBeLessThanOrEqual(Math.max(gapTo(old.outline, line[end]!), 0.1) + (gapTo(old.outline, line[end]!) > 4 ? Infinity : 0.5));
      }));
      expect(next.grainline).toEqual(old.grainline);
    }
    const side = result.seams!.find(({ pair }) => pair.kind === 'side')!;
    expect(Math.abs(side.newGap)).toBeLessThan(1);
    expect(engine.exportDxf(result.after).ok).toBe(true);
  });

  test.each([1, -1])('the sleeve takes up the new armhole length without a higher cap (%d)', (sign) => {
    const mm = sign * fitting;
    const result = unwrap(engine.preview(before, depth(mm)));
    const { girth, sleeveCap } = result.armhole!;
    expect(Math.sign(girth.after - girth.before)).toBe(Math.sign(mm));
    for (const ending of sleeves) {
      const old = pieceEnding(before, ending), next = now(result.after, old), cap = readSeams(old)!.cap!.points;
      const at = (p: Point) => next.outline[old.outline.indexOf(p)]!;
      const peak = Math.max(...cap.map((p) => dot(p, old.up!)));
      expect(Math.max(...cap.map((p) => dot(at(p), old.up!)))).toBeCloseTo(peak, 2);
      for (const p of [cap[0]!, last(cap)]) expect(level(old, at(p), p)).toBeCloseTo(0, 2);
    }
    expect(sleeveCap!.after - sleeveCap!.before).toBeCloseTo(girth.after - girth.before, 1);
    expect(result.warnings.join()).toMatch(/소매산 높이와 소매부리는 그대로 두고 소매통/);
  });

  test('a short sleeve that would bend at the cuff is left, and the user is told', () => {
    const result = unwrap(engine.preview(before, depth(10)));
    expect(result.armhole!.sleeveCap).toBeNull();
    for (const ending of sleeves) expect(now(result.after, pieceEnding(before, ending)).outline).toEqual(pieceEnding(before, ending).outline);
    expect(result.warnings.join()).toMatch(/소매산은 함께 고치지 못했습니다/);
  });

  test('a quarter turn of the drawing gives the same change', () => {
    const turned = unwrap(engine.preview(openConfirmed(rotated(templateText(file), 1)), depth(5))).armhole!;
    const straight = unwrap(engine.preview(before, depth(5))).armhole!;
    expect(turned.girth.after).toBeCloseTo(straight.girth.after, 2);
    expect(turned.sleeveCap?.after ?? 0).toBeCloseTo(straight.sleeveCap?.after ?? 0, 2);
  });

  test('more than one fitting allows is refused with the limit', () => {
    expect(engine.preview(before, depth(10.5))).toMatchObject({ ok: false, error: { message: expect.stringContaining('10mm까지') } });
    expect(engine.preview(before, { ...depth(21), basis: 'girth' })).toMatchObject({ ok: false, error: { message: expect.stringContaining('20mm까지') } });
  });
});

test.each([
  [TEE, /‘REGULAR TEEFR’.*내부선의 용도/], ['GMX1416S18_AAMA.DXF', /래글런/], ['A232F4ORU001.dxf', /래글런/],
  ['GMH2446F17_INCLALLOWANCE_AAMA.DXF', /완성선/], ['GMH1006F18_AAMA.DXF', /‘GMH1006FFR’.*외곽선/], ['GLX4802S19_AAMA.DXF', /하의/],
  ['ORILEGWB_AAMA.DXF', /앞판과 뒤판을 찾을 수 없습니다/], ['clo-pattern.dxf', /앞판과 뒤판을 찾을 수 없습니다/],
])('%s: the refusal names the cause and does not ask for a smaller amount', (file, message) => {
  for (const mm of [3, -3]) {
    const result = engine.preview(openConfirmed(templateText(file)), depth(mm));
    if (result.ok) throw new Error('changed');
    expect(result.error.message).toMatch(message);
    expect(result.error.message).not.toContain('조정량을 줄여');
  }
});

test('clo2-pattern.dxf refuses armhole change with the same missing-body reason after units are confirmed', () => {
  const source = templateText('clo2-pattern.dxf');
  const cm = unwrap(engine.open(source, { units: 'cm' }));
  const confirmed = unwrap(engine.open(source, { units: 'cm', pieceUp: Object.fromEntries(cm.pattern.pieces.map((p) => [p.id, 'up'])) }));
  for (const mm of [3, -3]) {
    const result = engine.preview(confirmed, depth(mm));
    expect(!result.ok && result.error.message).toMatch(/앞판과 뒤판을 찾을 수 없습니다/);
  }
});

test('REGULAR TEESL1 refuses sleeve width +5 because its alternate outline lines would split apart', () => {
  const tee = openConfirmed(templateText(TEE));
  for (const mm of [5, -5]) {
    const result = engine.preview(tee, { kind: 'change-width', part: 'sleeve', basis: 'piece', mm, pieces: [{ pieceName: 'REGULAR TEESL1', copies: 1 }] });
    expect(!result.ok && result.error.message).toMatch(/내부선의 용도/);
  }
});
