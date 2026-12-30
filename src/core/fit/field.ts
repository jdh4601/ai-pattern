import type { Pattern, PatternPiece, Point } from '../../shared/pattern';
import { movePoints, type DxfDocument, type Path } from '../dxf/document';
import { add, blockFor, distance, dot, factorFor, notchLayers, scale, sub } from '../geometry';

/** How far the drawing moves at a point, in millimetres. */
export type Field = (point: Point) => Point;

export const NOWHERE: Point = { x: 0, y: 0 };
export const smooth = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };

/** Internal lines that end this close to the outline are drawn up to it. */
const ATTACHED = 4;
const NOTCHES: ReadonlySet<number> = new Set(notchLayers);
const INTERNAL: ReadonlySet<number> = new Set([8, 85]);
const OUTLINES: ReadonlySet<number> = new Set([1, 84, 2, 3]);

export function gapTo(outline: readonly Point[], p: Point): number {
  return outline.slice(1).reduce((best, end, i) => {
    const start = outline[i]!, step = sub(end, start), size = dot(step, step);
    const t = size > 0 ? Math.min(1, Math.max(0, dot(sub(p, start), step) / size)) : 0;
    return Math.min(best, distance(p, add(start, scale(step, t))));
  }, Infinity);
}

const isAttached = (piece: PatternPiece, line: readonly Point[]) => line.some((p) => gapTo(piece.outline, p) <= ATTACHED);

/** Internal lines that would bend although nothing shows that they belong to the moved seam. */
export function bentLines(piece: PatternPiece, field: Field, belongs: (p: Point) => boolean): boolean {
  return piece.internalLines.some((line) => isAttached(piece, line) && line.some((p) =>
    distance(field(p), NOWHERE) > 0.5 && gapTo(piece.outline, p) > ATTACHED && !belongs(p)));
}

/** Moves the outline, its copies, the notches and the lines that end on the outline. */
export function applyField(doc: DxfDocument, pattern: Pattern, piece: PatternPiece, field: Field): DxfDocument {
  const block = blockFor(doc, pattern, piece.id)!; // the piece was read from this block
  const factor = factorFor(pattern.units);
  const inMm = (p: Point) => scale(p, factor);
  const attached = new Set<Path>(block.paths.filter(({ layer, points }) => INTERNAL.has(layer) && isAttached(piece, points.map(inMm))));
  return movePoints(doc, block, (p, path) => {
    const isNotch = NOTCHES.has(path.layer);
    if (!isNotch && !OUTLINES.has(path.layer) && !attached.has(path)) return p;
    // A notch keeps its depth and angle.
    const by = field(inMm(isNotch ? path.points[0]! : p));
    return by.x === 0 && by.y === 0 ? p : scale(add(inMm(p), by), 1 / factor);
  }, pattern.units === 'inch' ? 5 : 4);
}
