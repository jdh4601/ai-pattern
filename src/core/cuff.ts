import type { Pattern, PatternError, PatternPiece, PatternSession, Point } from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import type { DxfDocument } from './dxf/document';
import { add, dot, length, notchLayers, scale, span } from './geometry';
import { changeLength, freeWithin, MAX_CHANGE, pieceLength } from './hem';
import { upDirection } from './neck';
import { readPattern } from './pattern';
import { rulesOf } from './rules';
import { checkLengthSides } from './seams/length';
import { readSeams } from './seams/shape';
import { transform } from './transform';

type Shift = (point: Point, layer: number) => Point;
/** Lines of the cuff itself: the outline, its copy, the marks on its points and the notches. */
const OUTLINE: ReadonlySet<number> = new Set([1, 84, 2, 3, ...notchLayers]);
/** An inner line that ends this near a side seam ends on it. */
const ON_SIDE = 2;
/** Millimetres that must be left between the new cuff and what is drawn above it. */
const LEFT = 1;

/**
 * Cuts a sleeve parallel to its cuff, or makes it longer in the same way. The corners slide along the straight ends of
 * the side seams, so these get no new corner, and the cuff becomes wider or narrower. Null when something is in the way.
 */
export function slideCuff(piece: PatternPiece, mm: number): Shift | null {
  const shape = readSeams(piece);
  if (shape?.part !== 'sleeve' || shape.sides.length !== 2 || Math.abs(mm) > MAX_CHANGE * pieceLength(piece)) return null;
  const up = upDirection(piece), low = Math.min(...piece.outline.map((p) => dot(p, up)));
  const above = (p: Point) => dot(p, up) - low, across = (p: Point) => p.x * up.y - p.y * up.x;
  const sides = shape.sides.map(({ points: [corner, second] }) => {
    const slope = across(span([corner!, second!])) / dot(span([corner!, second!]), up);
    return { slope, top: above(second!), at: (height: number) => across(corner!) + slope * (height - above(corner!)) };
  });
  const [a, b] = [sides[0]!, sides[1]!], end = Math.min(a.top, b.top), aboveCorners = new Set(shape.sides.flatMap(({ points }) => points.slice(1)));
  const cuffTop = Math.max(0, ...piece.outline.filter((p) => !aboveCorners.has(p) && above(p) < end).map(above));
  const { low: from, high: to } = freeWithin([piece], { low: cuffTop, high: end });
  if (!sides.every(({ slope }) => Number.isFinite(slope)) || to - from < LEFT + Math.max(0, -mm)) return null;
  return (p, layer) => {
    const height = above(p), x = across(p), rise = -mm * Math.min(1, Math.max(0, (to - height) / (to - from)));
    const share = (x - a.at(height)) / (b.at(height) - a.at(height));
    const near = sides.find((side) => Math.abs(x - side.at(height)) <= ON_SIDE);
    const slope = OUTLINE.has(layer) ? a.slope + share * (b.slope - a.slope) : near?.slope ?? 0;
    return add(p, add(scale(up, rise), scale({ x: up.y, y: -up.x }, slope * rise)));
  };
}

export interface LengthDrawing { doc: DxfDocument; /** Sleeves whose cuff has moved along the side seams. */ slid: readonly string[] }

function isKinked(doc: DxfDocument, before: PatternSession, sleeves: readonly PatternPiece[]): boolean {
  const drawn = readPattern(doc, before.options);
  return drawn.ok && sleeves.some((piece) => {
    const next = drawn.value.pieces.find(({ id }) => id === piece.id);
    return !!next && checkLengthSides(piece, next, before.baseline?.original.pattern.pieces.find(({ id }) => id === piece.id)).isSharp;
  });
}

/** A cuff keeps its width as long as the side seams get no new corner of more than 3° (rounds/M1R-maker-1.md). */
export function drawLength(doc: DxfDocument, before: PatternSession, pieces: readonly PatternPiece[], mm: number): Result<LengthDrawing, PatternError> {
  const pattern: Pattern = before.pattern, kept = changeLength(doc, pattern, pieces, mm);
  const slides = rulesOf(before).slidesCuff ? pieces.flatMap((piece) => { const shift = slideCuff(piece, mm); return shift ? [{ piece, shift }] : []; }) : [];
  const keep = () => (kept.ok ? ok({ doc: kept.value, slid: [] }) : err(kept.error));
  if (!slides.length || (kept.ok && !isKinked(kept.value, before, slides.map(({ piece }) => piece)))) return keep();
  const rest = pieces.filter((piece) => !slides.some((slide) => slide.piece === piece));
  // The other pieces are drawn as they would be without this, or alone when the sleeve was what left no room.
  const others = rest.length ? changeLength(doc, pattern, kept.ok ? pieces : rest, mm, rest) : ok(doc);
  if (!others.ok) return others;
  return ok({ doc: slides.reduce((current, { piece, shift }) => transform(current, piece.id, pattern, shift), others.value), slid: slides.map(({ piece }) => piece.name) });
}

/** Length of the cuff line and its width from corner to corner, or null when the side seams cannot be read. */
export function cuffSize(piece: PatternPiece): { line: number; width: number } | null {
  const shape = readSeams(piece);
  if (shape?.part !== 'sleeve' || shape.sides.length !== 2) return null;
  const [start, end] = shape.sides.map(({ points }) => points[0]!), points = piece.outline.slice(0, -1), i = points.indexOf(start!), j = points.indexOf(end!);
  if (i < 0 || j < 0) return null;
  const from = Math.min(i, j), to = Math.max(i, j), one = points.slice(from, to + 1), other = [...points.slice(to), ...points.slice(0, from + 1)];
  // The other way round leads over the side seams and the cap.
  return { line: Math.min(length(one), length(other)), width: length([start!, end!]) };
}
