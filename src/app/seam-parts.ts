import type { EdgeRef, Pattern, SeamPart } from '../shared/pattern';

const lengthOf = (parts: readonly SeamPart[]): number => parts.reduce((sum, { points, copies }) => sum + copies
  * points.slice(1).reduce((line, point, i) => line + Math.hypot(point.x - points[i]!.x, point.y - points[i]!.y), 0), 0);

export const describeSide = (parts: readonly SeamPart[]): string =>
  `${parts.map(({ pieceName }) => pieceName).join(' + ')} ${lengthOf(parts).toFixed(1)}mm`;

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
