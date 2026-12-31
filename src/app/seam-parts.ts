import type { EdgeRef, Pattern, SeamPart } from '../shared/pattern';

/** A candidate of the question knows how often its line is sewn, so it wins over the plain line of the drawing. */
export function pickedParts(pattern: Pattern, selection: readonly EdgeRef[], candidates: readonly SeamPart[]): readonly SeamPart[] {
  const parts = selection.flatMap(({ pieceId, edgeId }): SeamPart[] => {
    const piece = pattern.pieces.find(({ id }) => id === pieceId);
    const edge = piece?.edges.find(({ id }) => id === edgeId);
    if (!piece || !edge) return [];
    const known = candidates.find((part) => part.pieceId === pieceId && part.edgeIds.includes(edgeId));
    return [known ?? { pieceId, pieceName: piece.name, edgeIds: [edge.id], points: edge.points, copies: 1 }];
  });
  return [...new Set(parts)];
}
