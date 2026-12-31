import { patternEngine } from '../core';
import { templateText } from '../core/testing-templates';
import { pickedParts } from './seam-parts';

const opened = patternEngine.open(templateText('MEN_CLASSIC_TEE.DXF'));
if (!opened.ok) throw new Error('open');
const { pattern } = opened.value;

test('a line picked on the drawing becomes a part of its piece, and a candidate keeps its copies', () => {
  const piece = pattern.pieces[0]!;
  const edge = piece.edges[0]!;
  const ref = { pieceId: piece.id, edgeId: edge.id };
  expect(pickedParts(pattern, [ref], [])).toEqual([{ pieceId: piece.id, pieceName: piece.name, edgeIds: [edge.id], points: edge.points, copies: 1 }]);
  const candidate = { pieceId: piece.id, pieceName: piece.name, edgeIds: [edge.id], points: edge.points, copies: 2 };
  expect(pickedParts(pattern, [ref], [candidate])).toEqual([candidate]);
});
