import type { Pattern, PiecePlacement } from '../shared/pattern';
import { computePatternBounds, IDENTITY_MATRIX, piecePlacementMap } from './viewport';

interface Box { pieceId: string; x: number; y: number; width: number; height: number }
interface Layout { boxes: readonly Box[]; width: number; height: number }

const GAP_MM = 30;

/** Fills rows from the left, starting a new one when `rowWidth` is full. */
function inRows(pieces: readonly Box[], rowWidth: number): Layout {
  const start = { boxes: [] as readonly Box[], width: 0, x: 0, y: 0, rowHeight: 0 };
  const { boxes, width, y, rowHeight } = pieces.reduce((row, piece) => {
    const wraps = row.x > 0 && row.x + piece.width > rowWidth;
    const x = wraps ? 0 : row.x;
    const top = wraps ? row.y + row.rowHeight + GAP_MM : row.y;
    return {
      boxes: [...row.boxes, { ...piece, x, y: top }],
      width: Math.max(row.width, x + piece.width),
      x: x + piece.width + GAP_MM,
      y: top,
      rowHeight: wraps ? piece.height : Math.max(row.rowHeight, piece.height),
    };
  }, start);
  return { boxes, width, height: y + rowHeight };
}

/** Moves the pieces closer together, so that they are drawn as large as possible in a box of this aspect ratio. */
export function arrangeForPreview(pattern: Pattern, aspectRatio: number): Pattern {
  const matrices = piecePlacementMap(pattern);
  const pieces = pattern.pieces.flatMap((piece) => {
    const bounds = computePatternBounds({ ...pattern, pieces: [piece] });
    return bounds ? [{ pieceId: piece.id, ...bounds }] : [];
  }).sort((a, b) => b.height - a.height);
  // The best width ends right after some piece of the first row.
  const layouts = pieces.map((_, last) => inRows(pieces, pieces.slice(0, last + 1).reduce((sum, { width }) => sum + width + GAP_MM, 0)));
  const sizeOf = ({ width, height }: Layout) => Math.max(width / aspectRatio, height);
  const best = [...layouts].sort((a, b) => sizeOf(a) - sizeOf(b))[0];
  const placements = (best?.boxes ?? []).map(({ pieceId, x, y }): PiecePlacement => {
    const matrix = matrices.get(pieceId) ?? IDENTITY_MATRIX;
    const from = pieces.find((piece) => piece.pieceId === pieceId)!; // Every box was made from one of these.
    return { pieceId, matrix: { ...matrix, e: matrix.e + x - from.x, f: matrix.f + y - from.y } };
  });
  return { ...pattern, placements };
}
