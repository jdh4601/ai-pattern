import type { PatternPiece, Point } from '../shared/pattern';
import { add, distance, dot, last, length, scale, sub } from './geometry';
import { axis, type ArmholeShape } from './armhole-shape';
import { area, projectedShift, type OutlineWarp } from './armhole-warp';
import { capFrameOf, capShiftsFor } from './fit/sleeve-cap';
import { readSeams, type SeamShape } from './seams/shape';
import { isSimple, near } from './validation';

export interface WidthWarp extends OutlineWarp {
  up: Point;
  level: number;
  before: number;
  part: 'body' | 'sleeve';
}

const across = (up: Point): Point => ({ x: up.y, y: -up.x });
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Cross-section perpendicular to the grainline. A concave section with several intervals is ambiguous. */
export function widthAt(outline: readonly Point[], up: Point, level: number): number | null {
  const right = across(up);
  const hits: number[] = [];
  for (let i = 1; i < outline.length; i++) {
    const a = outline[i - 1]!, b = outline[i]!;
    const low = dot(a, up), high = dot(b, up);
    if ((low > level) === (high > level)) continue;
    const t = (level - low) / (high - low);
    hits.push(dot(add(a, scale(sub(b, a), t)), right));
  }
  if (hits.length !== 2) return null;
  return Math.abs(hits[0]! - hits[1]!) || null;
}

function warpFor(piece: PatternPiece, outline: readonly Point[], up: Point, level: number,
  mm: number, part: WidthWarp['part']): WidthWarp | null {
  const before = widthAt(piece.outline, up, level), after = widthAt(outline, up, level);
  if (before === null || after === null || !near(after - before, mm) || area(piece.outline) * area(outline) <= 0 || !isSimple(outline)) return null;
  return { piece, outline, move: projectedShift(piece.outline, outline), up, level, before, part };
}

function pathAfterSide(shape: ArmholeShape, side: readonly Point[]) {
  const ring = shape.piece.outline.slice(0, -1);
  const n = ring.length;
  const start = ring.indexOf(last(side));
  const previous = ring.indexOf(side[side.length - 2]!);
  if (start < 0 || previous < 0) return [];
  const direction = (start - previous + n) % n === 1 ? 1 : -1;
  return Array.from({ length: n }, (_, i) => ring[(start + direction * i + n) % n]!);
}

function hemOfBody(shape: ArmholeShape, side: readonly Point[]) {
  const right = across(shape.up), points = pathAfterSide(shape, side);
  const levels = shape.piece.outline.map(p => dot(p, shape.up));
  const lowest = Math.min(...levels), height = Math.max(...levels) - lowest;
  const low = points.findIndex(p => dot(p, shape.up) > lowest + 0.18 * height);
  const hem = points.slice(0, low === -1 ? points.length : low);
  const start = dot(last(side), right);
  const widths = hem.map(p => Math.abs(dot(p, right) - start));
  const farthest = Math.max(...widths);
  const whole = shape.piece.outline.map(p => dot(p, right));
  if (farthest < 0.5 * (Math.max(...whole) - Math.min(...whole))) return null;
  // The first farthest point anchors the centre and the remainder of a rounded front opening.
  return hem.slice(0, widths.findIndex(w => w >= farthest - 0.001) + 1);
}

function seamTop(shape: ArmholeShape) {
  return Math.min(...shape.sides.map(s => dot(s[0]!, shape.up)));
}

export function seamHeight(shape: ArmholeShape) {
  return seamTop(shape) - Math.max(...shape.sides.map(s => dot(last(s), shape.up)));
}

function offsetsAlong(path: readonly Point[], start: number, end: number, offsets: Map<Point, number>) {
  const total = length(path);
  let along = 0;
  path.forEach((p, i) => {
    if (i) along += distance(p, path[i - 1]!);
    offsets.set(p, start + (end - start) * smooth(along / total));
  });
}

function bodyOffsets(shape: ArmholeShape, mm: number): Map<Point, number> | null {
  const side = shape.sides[0]!, hem = hemOfBody(shape, side);
  if (!hem || hem.length < 2) return null;
  const right = across(shape.up);
  const sign = Math.sign(dot(sub(hem[0]!, last(hem)), right));
  const offsets = new Map<Point, number>();
  offsetsAlong(shape.curve, 0, sign * mm, offsets);
  side.forEach(p => offsets.set(p, sign * mm));
  offsetsAlong(hem, sign * mm, 0, offsets);
  return offsets;
}

function panelOffsets(shape: ArmholeShape, mm: number): Map<Point, number> | null {
  const right = across(shape.up);
  const first = shape.sides.find(s => s[0] === shape.curve[0]);
  const second = shape.sides.find(s => s[0] === last(shape.curve));
  if (!first || !second) return null;
  const sign = Math.sign(dot(sub(first[0]!, second[0]!), right));
  const path = pathAfterSide(shape, first), end = path.indexOf(last(second));
  if (!sign || end < 1) return null;
  const hem = path.slice(0, end + 1);
  const offsets = new Map<Point, number>();
  offsetsAlong(shape.curve, sign * mm / 2, -sign * mm / 2, offsets);
  offsetsAlong(hem, sign * mm / 2, -sign * mm / 2, offsets);
  first.forEach(p => offsets.set(p, sign * mm / 2));
  second.forEach(p => offsets.set(p, -sign * mm / 2));
  return offsets;
}

/** A body side translates horizontally so the original side-seam length is preserved. */
export function bodyWidth(shape: ArmholeShape, mm: number, belowUnderarm = seamHeight(shape) * 0.1): WidthWarp | null {
  const offsets = shape.panel ? panelOffsets(shape, mm) : bodyOffsets(shape, mm);
  if (!offsets) return null;
  const right = across(shape.up);
  const outline = shape.piece.outline.map(p => add(p, scale(right, offsets.get(p) ?? 0)));
  return warpFor(shape.piece, outline, shape.up, seamTop(shape) - belowUnderarm, mm, 'body');
}

function widestSection(piece: PatternPiece, up: Point) {
  const levels = [...new Set(piece.outline.map(p => dot(p, up)))].sort((a, b) => a - b);
  // A boundary horizontal at the maximum level has no interior section, so sample just below each level.
  let best: { level: number; width: number } | null = null;
  for (let i = 1; i < levels.length; i++) {
    const high = levels[i]!, low = levels[i - 1]!;
    const inset = Math.min(0.001, (high - low) / 4);
    for (const level of [low + inset, high - inset]) {
      const width = widthAt(piece.outline, up, level);
      if (width !== null && (!best || width > best.width)) best = { level, width };
    }
  }
  return best;
}

/** How much of the new width a point takes: nothing at the cuff, all from the underarm up. */
function sleeveShares({ sides, armholes, neck }: SeamShape): (p: Point) => number {
  const shares = new Map<Point, number>();
  for (const { points } of [...armholes, ...(neck ? [neck] : [])]) points.forEach((p) => shares.set(p, 1));
  for (const { points } of sides) {
    const total = length(points);
    points.reduce((along, p, i) => {
      const at = i ? along + distance(p, points[i - 1]!) : 0;
      shares.set(p, at / total);
      return at;
    }, 0);
  }
  return (p) => shares.get(p) ?? 0;
}

const sleeveSeams = (piece: PatternPiece): SeamShape | null => {
  const shape = readSeams(piece);
  return shape?.part === 'sleeve' && shape.sides.length === 2 ? shape : null;
};

/** Whether the width can be taken at the underarm, where the sleeve is widest. */
export const hasUnderarm = (piece: PatternPiece): boolean => sleeveSeams(piece) !== null;

/**
 * How each point moves for a wider sleeve, in any unit. A set-in sleeve moves its underarms like a change of the cap height does,
 * which keeps their tangents. A raglan spreads from the grainline. Without readable seams the cuff widens too.
 */
function sleeveSpread(piece: PatternPiece, offsetOf: (p: Point) => Point): (p: Point) => Point {
  const shape = sleeveSeams(piece);
  if (!shape) return offsetOf;
  const frame = shape.cap && capFrameOf(piece, shape.cap.points);
  if (frame) {
    const shifts = capShiftsFor(shape, frame, 0, 1);
    return (p) => shifts.get(p) ?? { x: 0, y: 0 };
  }
  const shareOf = sleeveShares(shape);
  return (p) => scale(offsetOf(p), shareOf(p));
}

/** The sleeve expands across its grainline, even when its cap merges into the side seams. The cuff keeps its own width. */
export function sleeveWidth(piece: PatternPiece, mm: number, aboveCuff?: number): WidthWarp | null {
  const up = axis(piece);
  if (!up || !piece.grainline) return null;
  const level = aboveCuff === undefined ? undefined : Math.min(...piece.outline.map(p => dot(p, up))) + aboveCuff;
  const width = level === undefined ? null : widthAt(piece.outline, up, level);
  const section = level === undefined ? widestSection(piece, up) : width === null ? null : { level, width };
  if (!section || section.width + mm <= 0) return null;
  const right = across(up), [a, b] = piece.grainline;
  const grain = sub(b, a), height = dot(grain, up);
  if (Math.abs(height) < 0.01) return null;
  const spread = sleeveSpread(piece, (p) => {
    const centre = add(a, scale(grain, dot(sub(p, a), up) / height));
    return scale(right, dot(sub(p, centre), right) / section.width);
  });
  const widened = (factor: number) => piece.outline.map(p => add(p, scale(spread(p), factor)));
  // The width is asked for at one level, which can lie between the cuff and the underarm.
  const reached = widthAt(widened(1), up, section.level), gain = reached === null ? 0 : reached - section.width;
  if (!(gain > 0)) return null;
  const outline = widened(mm / gain);
  return warpFor(piece, outline, up, section.level, mm, 'sleeve');
}
