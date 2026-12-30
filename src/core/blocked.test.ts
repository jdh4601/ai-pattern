import type { PatternPiece } from '../shared/pattern';
import { patternEngine as engine } from './index';
import { block, dxf, line, poly, unwrap, type Pair } from './sample';
import { openTemplate, pieceEnding } from './testing-templates';

const BOX: Pair[] = [[0, 0], [100, 0], [100, 400], [0, 400]];
const only = (...geometry: (number | string)[]): PatternPiece =>
  unwrap(engine.open(dxf(block('Part', 'M', [...poly(1, BOX), ...geometry])))).pattern.pieces[0]!;

test('a piece that can be changed is not blocked', () => {
  const source = dxf(block('Part', 'M', [...poly(1, BOX), ...line(7, [50, 100], [50, 300])]));
  const piece = unwrap(engine.open(source, { pieceUp: { Part_M: 'up' } })).pattern.pieces[0]!;
  expect(piece.canChangeLength).toBe(true);
  expect(piece.blocked).toBeUndefined();
});

test.each<[string, () => PatternPiece, string, string]>([
  ['without a grainline', () => only(), 'drawing', '식서선이 없어'],
  ['with a slanted grainline', () => only(...line(7, [20, 100], [80, 200])), 'drawing', '식서선이 비스듬해'],
  ['whose upper end is unknown', () => pieceEnding(openTemplate('GMX1016S18_AAMA.DXF'), 'YP'), 'direction', '위아래를 확인하면'],
  ['with a separate sewing line', () => pieceEnding(openTemplate('GMH2446F17_INCLALLOWANCE_AAMA.DXF'), 'FA'), 'drawing', '완성선'],
  ['with a broken outline', () => pieceEnding(openTemplate('GMH1006F18_AAMA.DXF'), 'FFR'), 'drawing', '겹치거나 되돌아가는'],
])('a piece %s says why its length cannot be changed', (_name, piece, kind, message) => {
  const { blocked, canChangeLength } = piece();
  expect(canChangeLength).toBeUndefined();
  expect(blocked).toMatchObject({ kind, message: expect.stringContaining(message) });
});

test('a refused change repeats the reason of the piece', () => {
  const session = openTemplate('GMX1016S18_AAMA.DXF');
  const { name } = pieceEnding(session, 'YP');
  expect(engine.preview(session, { kind: 'change-length', mm: 5, pieceNames: [name] })).toMatchObject({
    error: { code: 'invalid-adjustment', message: expect.stringMatching(new RegExp(`${name}.*위아래를 확인하면`)) },
  });
});

test.each(['TEECO', 'TEESFCO'])('the collar %s cannot be made longer although the file has two collars', (ending) => {
  const session = openTemplate('MEN_CLASSIC_TEE.DXF');
  const { id } = pieceEnding(session, ending);
  const told = unwrap(engine.open(session.source, { pieceUp: { [id]: 'right' } }));
  const collar = pieceEnding(told, ending);
  expect(collar).toMatchObject({ blocked: { kind: 'drawing', message: expect.stringContaining('카라') } });
  expect(engine.preview(told, { kind: 'change-length', mm: 5, pieceNames: [collar.name] }).ok).toBe(false);
});
