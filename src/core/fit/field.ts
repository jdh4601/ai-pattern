import type { Pattern, PatternPiece, Point } from '../../shared/pattern';
import { movePoints, type DxfDocument, type Path } from '../dxf/document';
import { add, blockFor, distance, dot, factorFor, last, notchLayers, scale, sub } from '../geometry';

/** How far the drawing moves at a point, in millimetres. */
export type Field = (point: Point) => Point;

export const NOWHERE: Point = { x: 0, y: 0 };
export const smooth = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };

/** Lines that conflict with a change are looked for with this amount, so that a small trial gives the same answer as a real change. */
export const PROBE_MM = 5;
/** Internal lines that end this close to the outline are drawn up to it. */
export const ATTACHED = 4;
const NOTCHES: ReadonlySet<number> = new Set(notchLayers);
const INTERNAL: ReadonlySet<number> = new Set([8, 85]);
/** With the copies and the fold line, whose ends lie on the outline. */
const OUTLINES: ReadonlySet<number> = new Set([1, 84, 2, 3, 6]);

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

export function pointAt(line: readonly Point[], at: number): Point {
  let left = at;
  for (let i = 1; i < line.length; i += 1) {
    const size = distance(line[i - 1]!, line[i]!);
    if (left <= size) return add(line[i - 1]!, scale(sub(line[i]!, line[i - 1]!), size ? left / size : 0));
    left -= size;
  }
  return last(line);
}

/** Distance along the line to the place next to `p`, or null when it is further away than `reach`. */
export function alongLine(line: readonly Point[], p: Point, reach: number): number | null {
  let walked = 0, best = { gap: reach, at: -1 };
  for (let i = 1; i < line.length; i += 1) {
    const step = sub(line[i]!, line[i - 1]!), size = dot(step, step);
    const t = size > 0 ? Math.min(1, Math.max(0, dot(sub(p, line[i - 1]!), step) / size)) : 0;
    const gap = distance(p, add(line[i - 1]!, scale(step, t)));
    if (gap < best.gap) best = { gap, at: walked + t * Math.sqrt(size) };
    walked += Math.sqrt(size);
  }
  return best.at < 0 ? null : best.at;
}

export interface PieceMove {
  /** `radius` is how far the copies of the outline may lie beside it. */
  outline: (p: Point, radius: number) => Point;
  /** From the point where the notch sits. A notch keeps its depth and angle. */
  notch: Field;
  /** The new points of an internal line, or null when it stays. */
  line: (points: readonly Point[]) => readonly Point[] | null;
}

export function movePiece(doc: DxfDocument, pattern: Pattern, piece: PatternPiece, move: PieceMove): DxfDocument {
  const block = blockFor(doc, pattern, piece.id)!; // the piece was read from this block
  const factor = factorFor(pattern.units);
  const inMm = (p: Point) => scale(p, factor);
  const lines = new Map<Path, readonly Point[] | null>(block.paths.filter(({ layer }) => INTERNAL.has(layer))
    .map((path) => [path, move.line(path.points.map(inMm))]));
  return movePoints(doc, block, (p, path, i) => {
    const line = lines.get(path);
    if (line) return scale(line[i]!, 1 / factor);
    const by = NOTCHES.has(path.layer) ? move.notch(inMm(path.points[0]!))
      : OUTLINES.has(path.layer) ? move.outline(inMm(p), path.layer === 1 ? 0.01 : 2) : NOWHERE;
    return by.x === 0 && by.y === 0 ? p : scale(add(inMm(p), by), 1 / factor);
  }, pattern.units === 'inch' ? 5 : 4);
}

/** Moves the outline, its copies, the notches and the lines that end on the outline. */
export const applyField = (doc: DxfDocument, pattern: Pattern, piece: PatternPiece, field: Field): DxfDocument => movePiece(doc, pattern, piece, {
  outline: field, notch: field, line: (points) => (isAttached(piece, points) ? points.map((p) => add(p, field(p))) : null),
});
