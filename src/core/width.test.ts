import { existsSync, readFileSync } from 'node:fs';
import type { PatternSession, WidthAdjustment } from '../shared/pattern';
import { patternEngine as engine } from './index';
import { widthBodyShape, widthSleeveShape } from './armhole-shape';
import { parseDxf } from './dxf/document';
import { counts, fixture, privateTest } from './private-fixtures';
import { block, dxf, garment, jacket, line, poly, point, unwrap } from './sample';
import { computeSolutionView, filterHighlightedChangedEdges } from '../canvas/solution-view';
import { measureColumns } from '../panel/measureColumns';

const change = (mm: number, pieceNames = ['Body_Front', 'Body_Back']): WidthAdjustment => ({ kind: 'change-width', basis: 'piece', mm, pieceNames });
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
  const preview = unwrap(engine.preview(before, { kind: 'change-width', basis: 'girth', mm: 20,
    pieces: [{ pieceName: 'Body FR', copies: 2 }, { pieceName: 'Body BK', copies: 2 }] }));
  expect(preview.width!.girth!.after - preview.width!.girth!.before).toBeCloseTo(20, 3);
  expect(preview.width!.pieces.every(p => Math.abs(p.after - p.before - 5) < 0.01)).toBe(true);
});

test('a jacket can change only its chosen front and back widths without neck measurements', () => {
  const before = unwrap(engine.open(jacket()));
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
  const preview = unwrap(engine.preview(before, { kind: 'change-width', basis: 'girth', mm: 10,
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
  const before = unwrap(engine.open(source));
  const preview = unwrap(engine.preview(before, { ...change(5, ['Piece_A']), part: 'sleeve' }));
  expect(preview.width!.pieces[0]!.after - preview.width!.pieces[0]!.before).toBeCloseTo(5, 3);
});

test('width measurements and changed side seams are shown without a neck measurement', () => {
  const before = unwrap(engine.open(sleeveFile()));
  const preview = unwrap(engine.preview(before, change(5, ['Upper_Sleeve'])));
  expect(measureColumns(preview).flat().map(row => row.label)).toContain('Upper_Sleeve 소매통 너비');
  expect(filterHighlightedChangedEdges(preview)).toEqual(preview.changedEdges);
  expect(computeSolutionView(preview).focusPieceIds).toHaveLength(1);
});

test('width refuses unsafe darts, sewing lines, a non-body piece and an inverted sleeve', () => {
  expect(engine.preview(unwrap(engine.open(sleeveFile(true))), change(10, ['Upper_Sleeve'])).ok).toBe(false);
  expect(engine.preview(unwrap(engine.open(sleeveFile(false, true))), change(10, ['Upper_Sleeve'])).ok).toBe(false);
  expect(engine.preview(unwrap(engine.open(jacket())), change(10, ['Collar'])).ok).toBe(false);
  expect(engine.preview(unwrap(engine.open(sleeveFile())), change(-100, ['Upper_Sleeve'])).ok).toBe(false);
  expect(engine.preview(unwrap(engine.open(sleeveFile())), { kind: 'change-width', basis: 'girth', mm: 5,
    pieces: [{ pieceName: 'Upper_Sleeve', copies: 0 }] }).ok).toBe(false);
});

const demo = '/Users/jayden/Downloads/dxf-verifier-demo/jacket_v1.dxf';
(existsSync(demo) ? test : test.skip).each([5, -5])('actual jacket can adjust body and sleeve widths and girths (%d mm)', mm => {
  const before = unwrap(engine.open(readFileSync(demo, 'latin1')));
  const names = before.pattern.pieces.filter(p => /body/i.test(p.name) && !/pocket/i.test(p.name)).map(p => p.name);
  const sleeves = before.pattern.pieces.filter(p => /sleeve/i.test(p.name)).map(p => p.name);
  expect(names.length).toBeGreaterThanOrEqual(3);
  expect(sleeves).toHaveLength(2);
  for (const [group, copies] of [[names, 2], [sleeves, 1]] as const) {
    const piecePreview = unwrap(engine.preview(before, change(mm, group)));
    expect(piecePreview.width!.pieces.every(p => Math.abs(p.after - p.before - mm) < 0.1)).toBe(true);
    const girthPreview = unwrap(engine.preview(before, { kind: 'change-width', basis: 'girth', mm,
      pieces: group.map(pieceName => ({ pieceName, copies })) }));
    expect(Math.abs(girthPreview.width!.girth!.after - girthPreview.width!.girth!.before - mm)).toBeLessThan(0.1);
    for (const preview of [piecePreview, girthPreview]) expect(engine.exportDxf(preview.after).ok).toBe(true);
  }
});

privateTest('selected pieces in private patterns can be changed only after safe shape checks', () => {
  let successes = 0;
  for (const prefix of Object.keys(counts)) {
    const source = fixture(prefix);
    const first = engine.open(source);
    const before = first.ok ? first.value : unwrap(engine.open(source, { size: first.error.sizes![0]! }));
    for (const piece of before.pattern.pieces) {
      const part = widthBodyShape(piece, true) ? 'body' : widthSleeveShape(piece) ? 'sleeve' : null;
      if (!part) continue;
      const result = engine.preview(before, { ...change(5, [piece.name]), part });
      if (!result.ok) {
        expect(['invalid-adjustment', 'invalid-geometry']).toContain(result.error.code);
        expect(before.source === source).toBe(true);
        continue;
      }
      successes++;
      expect(result.value.width!.pieces.every(p => Math.abs(p.after - p.before - 5) < 0.1)).toBe(true);
      expect(engine.exportDxf(result.value.after).ok).toBe(true);
    }
  }
  expect(successes).toBeGreaterThan(0);
});
