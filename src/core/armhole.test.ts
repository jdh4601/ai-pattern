import { existsSync, readFileSync } from 'node:fs';
import type { ArmholeAdjustment, PatternSession } from '../shared/pattern';
import { patternEngine as engine } from './index';
import { computeSolutionView, filterHighlightedChangedEdges } from '../canvas/solution-view';
import { measureColumns } from '../panel/measureColumns';
import { distance } from './geometry';
import { parseDxf } from './dxf/document';
import { counts, fixture, privateTest, openAnswered } from './private-fixtures';
import { block, dxf, garment, line, point, poly, unwrap } from './sample';
import { openConfirmed } from './testing-templates';

const change = (mm: number, basis: ArmholeAdjustment['basis'] = 'depth'): ArmholeAdjustment => ({ kind: 'change-armhole', mm, basis });
const piece = (session: PatternSession, name: string) => session.pattern.pieces.find(p => p.name === name)!;
const sleeve = [[0, 0], [80, 0], [80, 100], [60, 112], [52, 125], [40, 130], [28, 125], [20, 112], [0, 100]] as const;
const panel = [[0, 0], [50, 0], [50, 80], [35, 68], [15, 68], [0, 80]] as const;
const body = [[0, 150], [15, 155], [30, 170], [60, 160], [59, 145], [65, 130], [80, 120], [80, 0], [0, 0]] as const;
const bodyLayers = [...poly(1, body), ...poly(84, body), ...line(7, [20, 20], [20, 100]), ...point(4, [65, 130])];
const capLayers = [...poly(1, sleeve), ...line(7, [40, 20], [40, 80])];
const jacket = (withSleeve = true, seam = false) => dxf([
  ...block('Body_Front', 'M', [...bodyLayers, ...(seam ? poly(14, body) : [])]),
  ...block('Body_Back', 'M', bodyLayers),
  ...block('Side_Panel', 'M', [...poly(1, panel), ...line(7, [25, 10], [25, 50])]),
  ...(withSleeve ? block('Sleeve', 'M', capLayers) : []),
  ...block('Body_Front', 'L', bodyLayers),
]);
const CONFIRMED = { pieceUp: { Side_Panel_M: 'up' } } as const;

// The same numbers the AI sees in lines.ts (one-based, in outline order).
const explicit = (mm: number, basis: ArmholeAdjustment['basis'] = 'depth'): ArmholeAdjustment => ({
  ...change(mm, basis), armholes: [
    { pieceName: 'Body_Front', lineNumbers: [3] }, { pieceName: 'Body_Back', lineNumbers: [3] },
    { pieceName: 'Side_Panel', lineNumbers: [3] },
  ],
});

test.each([5, -5])('measured front and back depth changes by %d mm and other measurements stay', (mm) => {
  const before = unwrap(engine.open(garment()));
  const result = unwrap(engine.preview(before, change(mm)));
  expect(result.armhole?.depthChange).toBeCloseTo(mm, 3);
  expect(result.armhole?.girth.after === result.measurementsAfter?.armholeTotal).toBe(true);
  expect(result.measurementsAfter).toEqual({ ...result.measurementsBefore, armholeTotal: result.armhole?.girth.after });
  for (const name of ['Body FR', 'Body BK']) {
    const old = piece(before, name), next = piece(result.after, name);
    old.outline.forEach((p, i) => { expect(next.outline[i]!.x).toBeCloseTo(p.x, 4); if (p.y >= 105 || p.y === 0) expect(next.outline[i]).toEqual(p); });
    expect(next.grainline).toEqual(old.grainline);
  }
  expect(unwrap(engine.exportDxf(result.after))).toBe(result.after.source);
});

// The sample armhole is 55 mm long, and one fitting may change it by 5%.
test.each([2.5, -2.5])('girth change computes a depth and reaches the requested total %d mm', mm => {
  const before = unwrap(engine.open(garment()));
  const result = unwrap(engine.preview(before, change(mm, 'girth')));
  expect(result.armhole!.girth.after - result.armhole!.girth.before).toBeCloseTo(mm, 1);
  expect(Math.sign(result.armhole!.depthChange)).toBe(Math.sign(mm));
});

test('body, side panel and sleeve work without neck measurements, with unchanged ease', () => {
  const before = unwrap(engine.open(jacket(), CONFIRMED));
  expect(before.measurements.ok).toBe(false);
  const result = unwrap(engine.preview(before, explicit(5)));
  const details = result.armhole!;
  expect(details.pieces).toHaveLength(3);
  expect(details.sleeveCap).not.toBeNull();
  expect(details.sleeveCap!.after - details.sleeveCap!.before).toBeCloseTo(details.girth.after - details.girth.before, 1);
  const oldSleeve = piece(before, 'Sleeve'), nextSleeve = piece(result.after, 'Sleeve');
  expect(Math.max(...nextSleeve.outline.map(p => p.y))).toBeCloseTo(Math.max(...oldSleeve.outline.map(p => p.y)), 3);
  oldSleeve.outline.forEach((p, i) => { if (p.y === 0) expect(nextSleeve.outline[i]).toEqual(p); });
  expect(distance(nextSleeve.outline[2]!, nextSleeve.outline[8]!)).toBeGreaterThan(distance(oldSleeve.outline[2]!, oldSleeve.outline[8]!));
  expect(details.pieces.flatMap(p => p.sideSeams).every(s => Math.abs(s.after - s.before + 5) < 0.1)).toBe(true);
  for (const name of ['Body_Front', 'Body_Back', 'Side_Panel']) {
    const old = piece(before, name), next = piece(result.after, name);
    old.outline.forEach((p, i) => { if (p.y === 0) expect(next.outline[i]).toEqual(p); expect(next.outline[i]!.x).toBeCloseTo(p.x, 4); });
  }
  expect(distance(piece(result.after, 'Body_Front').notches[0]!, piece(result.after, 'Body_Front').outline[5]!)).toBeLessThan(0.001);
  const saved = unwrap(engine.exportDxf(result.after));
  const otherSize = (source: string) => unwrap(parseDxf(source)).blocks.filter(b => b.size === 'L');
  expect(otherSize(saved)).toEqual(otherSize(before.source));
  expect(unwrap(engine.open(saved)).pattern.pieces.map(p => p.outline)).toEqual(result.after.pattern.pieces.map(p => p.outline));
});

test('armhole measurements and highlighted curves are displayed without neck measurements', () => {
  const result = unwrap(engine.preview(unwrap(engine.open(jacket(), CONFIRMED)), explicit(5)));
  const rows = measureColumns(result).flat();
  expect(rows.some(row => row.label === '암홀 전체')).toBe(true);
  expect(rows.some(row => row.label === '소매산 전체')).toBe(true);
  expect(rows.some(row => row.label === 'Body_Front 암홀 깊이')).toBe(true);
  expect(filterHighlightedChangedEdges(result)).toEqual(result.changedEdges);
  expect(computeSolutionView(result).focusPieceIds).toHaveLength(1);
});

test('export refuses a drawing whose notch differs from saved source', () => {
  const result = unwrap(engine.preview(unwrap(engine.open(jacket(), CONFIRMED)), explicit(5)));
  const pattern = { ...result.after.pattern, pieces: result.after.pattern.pieces.map(p => ({ ...p,
    notches: p.notches.map(n => ({ ...n, y: n.y + 1 })),
  })) };
  expect(engine.exportDxf({ ...result.after, pattern }).ok).toBe(false);
});

test('without a safe sleeve cap, the warning gives the modified girth and asks for manual matching', () => {
  const result = unwrap(engine.preview(unwrap(engine.open(jacket(false), CONFIRMED)), explicit(5)));
  expect(result.armhole!.sleeveCap).toBeNull();
  expect(result.warnings.join(' ')).toMatch(/암홀.*소매산.*손으로/);
});

test('rejects a different edge, incomplete body selection, and stitching lines', () => {
  const session = unwrap(engine.open(jacket(), CONFIRMED));
  const adjustment = explicit(5);
  expect(engine.preview(session, { ...adjustment, armholes: [{ pieceName: 'Body_Front', lineNumbers: [1] }, ...adjustment.armholes!.slice(1)] }).ok).toBe(false);
  expect(engine.preview(session, { ...adjustment, armholes: adjustment.armholes!.slice(0, 2) }).ok).toBe(false);
  expect(engine.preview(unwrap(engine.open(jacket(true, true), CONFIRMED)), adjustment).ok).toBe(false);
  expect(engine.preview(session, explicit(-1000)).ok).toBe(false);
});

test.each([0, Number.NaN, Infinity])('rejects invalid adjustment amount %s', mm => {
  expect(engine.preview(unwrap(engine.open(garment())), change(mm)).ok).toBe(false);
});

const demo = '/Users/jayden/Downloads/dxf-verifier-demo/jacket_v1.dxf';
(existsSync(demo) ? test : test.skip).each([5, -5])('actual jacket can adjust depth and girth in both directions (%d mm)', mm => {
  const session = openConfirmed(readFileSync(demo, 'latin1'));
  for (const basis of ['depth', 'girth'] as const) {
    const result = unwrap(engine.preview(session, change(mm, basis)));
    const armhole = result.armhole!;
    expect(armhole.pieces.length).toBeGreaterThanOrEqual(3);
    const delta = armhole.girth.after - armhole.girth.before;
    expect(Math.sign(delta)).toBe(Math.sign(mm));
    if (basis === 'girth') expect(Math.abs(delta - mm)).toBeLessThan(0.1);
    expect(engine.exportDxf(result.after).ok).toBe(true);
  }
});

privateTest.each(Object.keys(counts))('%s: either reaches the girth target or rejects unsafe construction', prefix => {
  const source = fixture(prefix);
  const session = openAnswered(source);
  const result = engine.preview(session, change(5, 'girth'));
  if (!result.ok) {
    expect(['invalid-geometry', 'invalid-adjustment']).toContain(result.error.code);
    expect(session.source).toBe(source);
    return;
  }
  expect(Math.abs(result.value.armhole!.girth.after - result.value.armhole!.girth.before - 5)).toBeLessThan(0.1);
  expect(engine.exportDxf(result.value.after).ok).toBe(true);
});
