import { existsSync, readFileSync } from 'node:fs';
import type { PatternSession, WidthAdjustment } from '../shared/pattern';
import { patternEngine as engine } from './index';
import { widthBodyShape, widthSleeveShape } from './armhole-shape';
import { parseDxf } from './dxf/document';
import { counts, fixture, privateTest, openAnswered } from './private-fixtures';
import { block, dxf, garment, jacket, JACKET_UP, line, poly, point, unwrap } from './sample';
import { openConfirmed } from './testing-templates';
import { computeSolutionView, filterHighlightedChangedEdges } from '../canvas/solution-view';
import { measureColumns } from '../panel/measureColumns';

type Part = WidthAdjustment['part'];
const once = (pieceNames: readonly string[], copies = 1) => pieceNames.map(pieceName => ({ pieceName, copies }));
const change = (mm: number, pieceNames = ['Body_Front', 'Body_Back'], part: Part = 'body'): WidthAdjustment =>
  ({ kind: 'change-width', part, basis: 'piece', mm, pieces: once(pieceNames) });
const piece = (session: PatternSession, name: string) => session.pattern.pieces.find(p => p.name === name)!;
const sleeve = [[0, 0], [80, 0], [80, 100], [60, 112], [52, 125], [40, 130], [28, 125], [20, 112], [0, 100]] as const;
const sleeveFile = (dart = false, seam = false) => dxf([
  ...block('Upper_Sleeve', 'M', [...poly(1, sleeve), ...poly(84, sleeve), ...line(7, [40, 20], [40, 80]), ...point(4, [80, 100]),
    ...(dart ? poly(8, [[0, 40], [12, 50], [0, 60]], false) : []), ...(seam ? poly(14, sleeve) : [])]),
  ...block('Under_Sleeve', 'M', [...poly(1, sleeve), ...line(7, [40, 20], [40, 80])]),
  ...block('Upper_Sleeve', 'L', poly(1, sleeve)),
]);

test.each([5, -5])("each chosen body's width changes by %d mm while the shoulder, neck and centre stay fixed", mm => {
  const before = unwrap(engine.open(garment()));
  const preview = unwrap(engine.preview(before, change(mm, ['Body FR', 'Body BK'])));
  expect(preview.width?.pieces).toHaveLength(2);
  for (const row of preview.width!.pieces) expect(row.after - row.before).toBeCloseTo(mm, 3);
  for (const name of ['Body FR', 'Body BK']) {
    const old = piece(before, name), next = piece(preview.after, name);
    old.outline.forEach((p, i) => { expect(next.outline[i]!.y).toBeCloseTo(p.y, 4); if (p.x === 0 || p.y >= 105) expect(next.outline[i]).toEqual(p); });
    expect(next.grainline).toEqual(old.grainline);
  }
  expect(preview.measurementsAfter).toEqual({ ...preview.measurementsBefore, armholeTotal: preview.measurementsAfter?.armholeTotal });
  expect(engine.exportDxf(preview.after).ok).toBe(true);
});

test('a full girth amount accounts for the number of copies of each cut piece', () => {
  const before = unwrap(engine.open(garment()));
  const preview = unwrap(engine.preview(before, { kind: 'change-width', part: 'body', basis: 'girth', mm: 20,
    pieces: [{ pieceName: 'Body FR', copies: 2 }, { pieceName: 'Body BK', copies: 2 }] }));
  expect(preview.width!.girth!.after - preview.width!.girth!.before).toBeCloseTo(20, 3);
  expect(preview.width!.pieces.every(p => Math.abs(p.after - p.before - 5) < 0.01)).toBe(true);
});

test('a jacket can change only its chosen front and back widths without neck measurements', () => {
  const before = unwrap(engine.open(jacket(), JACKET_UP));
  const preview = unwrap(engine.preview(before, change(12)));
  expect(preview.measurementsAfter).toBeNull();
  expect(preview.width!.pieces.every(p => Math.abs(p.after - p.before - 12) < 0.01)).toBe(true);
  expect(piece(preview.after, 'Body_Panel')).toEqual(piece(before, 'Body_Panel'));
  expect(piece(preview.after, 'Pocket')).toEqual(piece(before, 'Pocket'));
  for (const name of ['Body_Front', 'Body_Back']) {
    const old = piece(before, name), next = piece(preview.after, name);
    old.outline.forEach((p, i) => { if (p.y >= 720 || (p.x <= 0 && p.y >= 250)) expect(next.outline[i]).toEqual(p); });
  }
  expect(engine.exportDxf(preview.after).ok).toBe(true);
});

test('sleeve girth adjusts two parts with the grainlines, notches and other size retained', () => {
  const before = unwrap(engine.open(sleeveFile()));
  const preview = unwrap(engine.preview(before, { kind: 'change-width', part: 'sleeve', basis: 'girth', mm: 10,
    pieces: [{ pieceName: 'Upper_Sleeve', copies: 1 }, { pieceName: 'Under_Sleeve', copies: 1 }] }));
  expect(preview.width!.girth!.after - preview.width!.girth!.before).toBeCloseTo(10, 3);
  for (const name of ['Upper_Sleeve', 'Under_Sleeve']) {
    const old = piece(before, name), next = piece(preview.after, name);
    expect(next.grainline).toEqual(old.grainline);
    expect(next.outline.every((p, i) => p.y === old.outline[i]!.y)).toBe(true);
  }
  expect(piece(preview.after, 'Upper_Sleeve').notches[0]).toEqual(piece(preview.after, 'Upper_Sleeve').outline[2]);
  const saved = unwrap(engine.exportDxf(preview.after));
  expect(unwrap(parseDxf(saved)).blocks.filter(b => b.size === 'L')).toEqual(unwrap(parseDxf(before.source)).blocks.filter(b => b.size === 'L'));
});

test('an explicitly selected sleeve with an unrecognised name can be measured from its cap and grainline', () => {
  const source = dxf(block('Piece_A', 'M', [...poly(1, sleeve), ...line(7, [40, 20], [40, 80])]));
  const before = unwrap(engine.open(source, { pieceUp: { Piece_A_M: 'up' } }));
  const preview = unwrap(engine.preview(before, change(5, ['Piece_A'], 'sleeve')));
  expect(preview.width!.pieces[0]!.after - preview.width!.pieces[0]!.before).toBeCloseTo(5, 3);
});

test('a sleeve without an armhole in the drawing keeps its cap, and that is to be settled before cutting', () => {
  const { cutWarnings } = unwrap(engine.preview(unwrap(engine.open(sleeveFile())), change(5, ['Upper_Sleeve'], 'sleeve')));
  expect(cutWarnings!.join(' ')).toMatch(/‘Upper_Sleeve’와 맞물리는 암홀을 확인할 수 없어 소매산을 맞추지 않았습니다/);
});

test('width measurements and changed side seams are shown without a neck measurement', () => {
  const before = unwrap(engine.open(sleeveFile()));
  const preview = unwrap(engine.preview(before, change(5, ['Upper_Sleeve'], 'sleeve')));
  expect(measureColumns(preview).flat().map(row => row.label)).toContain('Upper_Sleeve 소매통 너비');
  expect(filterHighlightedChangedEdges(preview)).toEqual(preview.changedEdges);
  expect(computeSolutionView(preview).focusPieceIds).toHaveLength(1);
});

test('width refuses unsafe darts, sewing lines, a non-body piece and an inverted sleeve', () => {
  expect(engine.preview(unwrap(engine.open(sleeveFile(true))), change(10, ['Upper_Sleeve'], 'sleeve')).ok).toBe(false);
  expect(engine.preview(unwrap(engine.open(sleeveFile(false, true))), change(10, ['Upper_Sleeve'], 'sleeve')).ok).toBe(false);
  expect(engine.preview(unwrap(engine.open(jacket(), JACKET_UP)), change(10, ['Collar'])).ok).toBe(false);
  expect(engine.preview(unwrap(engine.open(sleeveFile())), change(5, ['Upper_Sleeve'], 'body')).ok).toBe(false);
  expect(engine.preview(unwrap(engine.open(sleeveFile())), change(-100, ['Upper_Sleeve'], 'sleeve')).ok).toBe(false);
  expect(engine.preview(unwrap(engine.open(sleeveFile())), { kind: 'change-width', part: 'sleeve', basis: 'girth', mm: 5,
    pieces: [{ pieceName: 'Upper_Sleeve', copies: 0 }] }).ok).toBe(false);
});

const demo = '/Users/jayden/Downloads/dxf-verifier-demo/jacket_v1.dxf';
(existsSync(demo) ? test : test.skip).each([5, -5])('actual jacket can adjust body and sleeve widths and girths (%d mm)', mm => {
  const before = openConfirmed(readFileSync(demo, 'latin1'));
  const names = before.pattern.pieces.filter(p => /body/i.test(p.name) && !/pocket/i.test(p.name)).map(p => p.name);
  const sleeves = before.pattern.pieces.filter(p => /sleeve/i.test(p.name)).map(p => p.name);
  expect(names.length).toBeGreaterThanOrEqual(3);
  expect(sleeves).toHaveLength(2);
  for (const [group, copies, part] of [[names, 2, 'body'], [sleeves, 1, 'sleeve']] as const) {
    const piecePreview = unwrap(engine.preview(before, change(mm, group, part)));
    expect(piecePreview.width!.pieces.every(p => Math.abs(p.after - p.before - mm) < 0.1)).toBe(true);
    const girthPreview = unwrap(engine.preview(before, { kind: 'change-width', part, basis: 'girth', mm, pieces: once(group, copies) }));
    expect(Math.abs(girthPreview.width!.girth!.after - girthPreview.width!.girth!.before - mm)).toBeLessThan(0.1);
    for (const preview of [piecePreview, girthPreview]) expect(engine.exportDxf(preview.after).ok).toBe(true);
  }
});

test.each<[number, number]>([[600, 30], [30, 600]])('a strap of %d by %d mm without a telling name is neither a body nor a sleeve', (width, height) => {
  const strap = [...poly(1, [[0, 0], [width, 0], [width, height], [0, height]]), ...line(7, [width / 2, height / 4], [width / 2, height / 2])];
  const before = unwrap(engine.open(dxf(block('A1', 'M', strap))));
  for (const part of ['body', 'sleeve'] as const) expect(engine.preview(before, change(5, ['A1'], part)).ok).toBe(false);
});

privateTest('private patterns are either changed by the exact amount or left alone', () => {
  for (const prefix of Object.keys(counts)) {
    const source = fixture(prefix);
    const before = openAnswered(source);
    for (const piece of before.pattern.pieces) {
      const part = widthBodyShape(piece, true) ? 'body' : widthSleeveShape(piece) ? 'sleeve' : null;
      if (!part) continue;
      const result = engine.preview(before, change(5, [piece.name], part));
      if (!result.ok) {
        expect(['invalid-adjustment', 'invalid-geometry']).toContain(result.error.code);
        expect(before.source === source).toBe(true);
        continue;
      }
      expect(result.value.width!.pieces.every(p => Math.abs(p.after - p.before - 5) < 0.1)).toBe(true);
      expect(engine.exportDxf(result.value.after).ok).toBe(true);
    }
  }
});

test('a whole girth names the piece that is missing', () => {
  const before = unwrap(engine.open(jacket(), JACKET_UP));
  const result = engine.preview(before, { kind: 'change-width', part: 'body', basis: 'girth', mm: 20, pieces: once(['Body_Front', 'Body_Back'], 2) });
  expect(!result.ok && result.error.message).toContain('‘Body_Panel’도 함께');
});

test('width refuses an internal line with only one end on the moving outline', () => {
  const source = dxf(block('Upper_Sleeve', 'M', [
    ...poly(1, sleeve), ...line(7, [40, 20], [40, 80]),
    ...line(8, [0, 50], [25, 50]),
  ]));
  const before = unwrap(engine.open(source));
  for (const mm of [5, -5]) {
    const result = engine.preview(before, change(mm, ['Upper_Sleeve'], 'sleeve'));
    expect(!result.ok && result.error.message).toMatch(/내부선의 용도/);
  }
});
