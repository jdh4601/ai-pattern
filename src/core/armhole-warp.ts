import type { Pattern, PatternPiece, Point } from '../shared/pattern';
import { movePoints, type DxfDocument, type Path } from './dxf/document';
import { add, blockFor, contour, cross, distance, dot, factorFor, last, length, norm, notchLayers, scale, sub, unit } from './geometry';
import type { ArmholeShape } from './armhole-shape';
import { depthOf } from './armhole-shape';
import { ATTACHED, gapTo, smooth } from './fit/field';
import { segmentIndex } from './segments';
import { connectedCopies, isSimple } from './validation';

export interface OutlineWarp {
  piece: PatternPiece;
  outline: readonly Point[];
  move: (point: Point, radius: number) => Point;
}

export interface Warp extends OutlineWarp {
  shape: ArmholeShape;
  curve: readonly Point[];
  sides: readonly (readonly Point[])[];
}

function fractions(points: readonly Point[]): number[] {
  const distances = [0];
  for (let i = 1; i < points.length; i++) distances.push(last(distances) + distance(points[i]!, points[i - 1]!));
  return distances.map(d => d / last(distances));
}

/** The part of the armhole above the underarm that follows it, as a share of the depth. Above it the shoulder is out of reach. */
const FOLLOWING = 0.6;
/** The part of the side seam below the underarm that follows it. A notch or line further down than `KEPT` stays, and so does all below it. */
const SIDE_SHARE = 0.4, KEPT = 100;

/** How much of the movement of the underarm a point takes, by its height above or below. */
function bodyWeights(shape: ArmholeShape): Map<Point, number> {
  const { up, curve, sides, piece } = shape, weights = new Map<Point, number>();
  const reach = FOLLOWING * depthOf(shape);
  for (const p of curve) weights.set(p, shape.panel ? 1 : 1 - smooth(Math.max(0, dot(sub(p, last(curve)), up)) / reach));
  const marks = [...piece.notches, ...piece.internalLines.flatMap(line => line.length ? [line[0]!, last(line)] : [])];
  for (const side of sides) {
    const below = (p: Point) => dot(sub(side[0]!, p), up);
    const kept = marks.map(below).filter(level => level > KEPT);
    const end = Math.min(SIDE_SHARE * below(last(side)), ...kept);
    for (const p of side) weights.set(p, 1 - smooth(Math.min(1, Math.max(0, below(p)) / end)));
  }
  return weights;
}

function capHeights(shape: ArmholeShape): number[] | null {
  const first = shape.curve[0]!, end = last(shape.curve);
  const width = cross(shape.up, sub(end, first));
  if (Math.abs(width) < 0.01) return null;
  const heights = shape.curve.map(p => {
    const t = cross(shape.up, sub(p, first)) / width;
    return dot(sub(p, first), shape.up) - t * dot(sub(end, first), shape.up);
  });
  const height = Math.max(...heights);
  if (height <= 0 || Math.min(...heights) < -0.01 * height) return null;
  return heights;
}

export function capHeight(shape: ArmholeShape) {
  const heights = capHeights(shape);
  return heights ? Math.max(...heights) : 0;
}

/** The cap below this share of its height moves with the underarm, so that its shape and the way to the notches stay. */
const SPREAD_FROM = 0.5;

/** Moves the underarms of a sleeve sideways. The height of the cap, the cuff and the middle of the sleeve stay. */
function capShifts(shape: ArmholeShape): Map<Point, Point> | null {
  const heights = capHeights(shape);
  if (!heights) return null;
  const height = Math.max(...heights), top = shape.curve[heights.indexOf(height)]!;
  const right = { x: shape.up.y, y: -shape.up.x };
  const outwards = (p: Point) => scale(right, Math.sign(dot(sub(p, top), right)));
  const shifts = new Map(shape.curve.map((p, i): [Point, Point] => [p, scale(outwards(p), 1 - smooth((heights[i]! / height - SPREAD_FROM) / (1 - SPREAD_FROM)))]));
  // A straight underarm seam stays straight down to the cuff.
  for (const side of shape.sides) fractions(side).forEach((t, i) => shifts.set(side[i]!, scale(outwards(side[0]!), 1 - t)));
  return shifts;
}

/** How far each point moves for a movement of one millimetre: down for a body, outwards for a sleeve. */
function shiftsOf(shape: ArmholeShape, isCap: boolean): Map<Point, Point> | null {
  if (isCap) return capShifts(shape);
  return new Map([...bodyWeights(shape)].map(([p, weight]) => [p, scale(shape.up, -weight)]));
}

const moved = (points: readonly Point[], shifts: ReadonlyMap<Point, Point>, amount: number) =>
  points.map(p => { const shift = shifts.get(p); return shift ? add(p, scale(shift, amount)) : p; });

/** Solve on the actual sampled curve lengths rather than estimating girth from height. */
export function amountFor(shapes: readonly ArmholeShape[], mm: number, limit: number, cap = false): number | null {
  const parts = shapes.map(({ curve }, i) => ({ curve, shifts: shiftsOf(shapes[i]!, cap) }));
  const changeAt = (amount: number) => parts.reduce((sum, { curve, shifts }) =>
    sum + (shifts ? length(moved(curve, shifts, amount)) : NaN) - length(curve), 0);
  const sign = Math.sign(mm);
  let low = 0, high = limit;
  if (!(limit > 0) || !(sign * changeAt(sign * high) >= Math.abs(mm))) return null;
  for (let i = 0; i < 50; i++) {
    const middle = (low + high) / 2;
    const change = changeAt(sign * middle);
    if (Math.abs(change - mm) < 0.001) return sign * middle;
    if (sign * change < Math.abs(mm)) low = middle;
    else high = middle;
  }
  return null;
}

/** The most for one fitting, set by the pattern maker in rounds/fit-rules-maker.md. A short side seam or armhole allows less. */
export const MAX_DEPTH = 10, MAX_GIRTH = 20, MAX_GIRTH_SHARE = 0.05, MAX_CAP_SHIFT = 10;
export function depthLimit(shapes: readonly ArmholeShape[], mm: number) {
  return Math.min(MAX_DEPTH, ...shapes.flatMap(shape => [
    ...shape.sides.map(side => Math.abs(dot(spanOf(side), shape.up)) * 0.45),
    ...(!shape.panel && mm < 0 ? [depthOf(shape) * 0.75] : []),
  ]));
}

const spanOf = (points: readonly Point[]) => sub(last(points), points[0]!);

function projectOnto(outline: readonly Point[]) {
  const search = segmentIndex(outline);
  return (point: Point, radius: number) => {
    let nearest: { gap: number; index: number; t: number } | null = null;
    search(point, point, radius, i => {
      const a = outline[i]!, segment = sub(outline[i + 1]!, a);
      const den = dot(segment, segment);
      const t = den > 0 ? Math.min(1, Math.max(0, dot(sub(point, a), segment) / den)) : 0;
      const gap = distance(point, add(a, scale(segment, t)));
      if (gap <= radius && (!nearest || gap < nearest.gap)) nearest = { gap, index: i, t };
      return gap === 0;
    });
    return nearest as { gap: number; index: number; t: number } | null;
  };
}

export function projectedShift(outline: readonly Point[], changed: readonly Point[]) {
  const offsets = outline.map((p, i) => sub(changed[i]!, p));
  const project = projectOnto(outline);
  return (point: Point, radius: number) => {
    const hit = project(point, radius);
    if (!hit) return point;
    return add(point, add(scale(offsets[hit.index]!, 1 - hit.t), scale(offsets[hit.index + 1]!, hit.t)));
  };
}

export function makeWarp(shape: ArmholeShape, mm: number, cap = false): Warp | null {
  const shifts = shiftsOf(shape, cap);
  if (!shifts) return null;
  const move = (points: readonly Point[]) => moved(points, shifts, mm);
  const original = shape.piece.outline, outline = move(original);
  if (!isSimple(outline) || area(original) * area(outline) <= 0) return null;
  return { shape, piece: shape.piece, outline, curve: move(shape.curve), sides: shape.sides.map(move), move: projectedShift(original, outline) };
}

export function area(points: readonly Point[]) {
  return points.slice(1).reduce((sum, p, i) => sum + cross(points[i]!, p), 0);
}

function inside(point: Point, outline: readonly Point[]) {
  let contained = false;
  for (let i = 1; i < outline.length; i++) {
    const a = outline[i - 1]!, b = outline[i]!;
    if ((a.y > point.y) !== (b.y > point.y) && point.x < a.x + (b.x - a.x) * (point.y - a.y) / (b.y - a.y)) contained = !contained;
  }
  return contained;
}

// Test segments as well as vertices, since a translated curve can cross a dart or grainline.
function crosses(a: Point, b: Point, outline: readonly Point[]) {
  const index = segmentIndex(outline);
  return index(a, b, 0, i => {
    const p = outline[i]!, q = outline[i + 1]!;
    return cross(sub(b, a), sub(p, a)) * cross(sub(b, a), sub(q, a)) < 0 &&
      cross(sub(q, p), sub(a, p)) * cross(sub(q, p), sub(b, p)) < 0;
  });
}

function fixedLine(line: readonly Point[], warp: OutlineWarp) {
  return line.every(p => distance(p, warp.move(p, 0.01)) < 0.001 &&
    (!inside(p, warp.piece.outline) || inside(p, warp.outline))) && line.slice(1).every((p, i) =>
    !crosses(line[i]!, p, warp.outline) || crosses(line[i]!, p, warp.piece.outline));
}

type Projection = ReturnType<typeof projectOnto>;

function boundaryTrace(points: readonly Point[], project: Projection) {
  return points.every(p => project(p, 0.1)) && points.slice(1).every((p, i) =>
    [0.25, 0.5, 0.75].every(t => project(add(points[i]!, scale(sub(p, points[i]!), t)), 0.1)));
}

function anchoredMark(points: readonly Point[], warp: OutlineWarp, project: Projection): readonly Point[] | null {
  const hits = points.flatMap(p => {
    const hit = project(p, 2);
    return hit ? [{ p, gap: hit.gap }] : [];
  }).sort((a, b) => a.gap - b.gap);
  if (!hits.length) return points;
  const anchor = hits[0]!;
  const delta = sub(warp.move(anchor.p, 2), anchor.p);
  // A rigid notch must keep every attachment point on the moving outline.
  if (hits.some(hit => hit.gap < 0.1 && distance(sub(warp.move(hit.p, 2), hit.p), delta) > 0.1)) return null;
  return points.map(p => add(p, delta));
}

/** A line may end this much further from the outline than before. */
const LOOSE = 0.5;

/** Ends that lie on the outline are left out, since rounding decides on which side of it they are. */
function crossesNewly(before: readonly Point[], after: readonly Point[], warp: OutlineWarp): boolean {
  const trimmed = (line: readonly Point[], i: number): [Point, Point] => {
    const a = line[i]!, b = line[i + 1]!, step = scale(unit(sub(b, a)), Math.min(LOOSE * 2, distance(a, b) / 3));
    return [add(a, step), sub(b, step)];
  };
  return after.slice(1).some((_, i) => crosses(...trimmed(after, i), warp.outline) && !crosses(...trimmed(before, i), warp.piece.outline));
}

/** The new points of an internal line whose ends lie on or beside the outline. */
function followEnds(line: readonly Point[], warp: OutlineWarp, project: Projection): readonly Point[] | null {
  const ends = [line[0]!, last(line)], span = spanOf(line);
  const shifts = ends.map(p => project(p, ATTACHED) ? sub(warp.move(p, ATTACHED), p) : { x: 0, y: 0 });
  const largest = norm(shifts[0]!) > norm(shifts[1]!) ? shifts[0]! : shifts[1]!;
  if (norm(largest) < 0.001) return line;
  // A line with a free end inside or outside the piece may be a dart, pocket or alternate outline; moving one end breaks it.
  if (!ends.every(p => project(p, ATTACHED))) return null;
  const isStraight = norm(span) > 0.999 * length(line);
  if (!isStraight) return null;
  if (Math.abs(dot(unit(span), unit(largest))) > 0.9) {
    return line.map((p, i) => i === 0 ? add(p, shifts[0]!) : i === line.length - 1 ? add(p, shifts[1]!) : p);
  }
  return line.map(p => add(p, largest));
}

/**
 * An internal line that ends on a moving part follows it: in one piece, or, when it runs in the direction of the
 * movement, with that end only. Null when its other end would come off the outline, because its purpose is unknown.
 */
function followedLine(line: readonly Point[], warp: OutlineWarp, project: Projection): readonly Point[] | null {
  const next = followEnds(line, warp, project);
  if (!next || crossesNewly(line, next, warp)) return null;
  const isLoose = [0, line.length - 1].some(i => {
    const gap = gapTo(warp.piece.outline, line[i]!);
    return gap <= ATTACHED && gapTo(warp.outline, next[i]!) > gap + LOOSE;
  });
  const isOutside = next.some((p, i) => inside(line[i]!, warp.piece.outline) && !inside(p, warp.outline) && gapTo(warp.outline, p) > LOOSE);
  return isLoose || isOutside ? null : next;
}

const UNKNOWN_LINE = '수정하는 선에 닿은 내부선의 용도를 알 수 없어 함께 옮길 수 없습니다. 원본 CAD에서 확인해 주세요.';
const LOOSE_NOTCH = '수정하는 선에 붙은 노치의 모양을 유지할 수 없습니다. 원본 CAD에서 노치를 확인해 주세요.';
const FIXED_LINE = '골선이나 식서선이 함께 바뀌어 수정할 수 없습니다.';

function constructionPlan(paths: readonly Path[], warp: OutlineWarp, factor: number) {
  const plan = new Map<Path, readonly Point[]>();
  const project = projectOnto(warp.piece.outline);
  const marks = new Set<number>(notchLayers);
  for (const path of paths) {
    const points = path.points.map(p => scale(p, factor));
    const line = path.closed && points.length ? [...points, points[0]!] : points;
    if (marks.has(path.layer)) {
      const next = anchoredMark(points, warp, project);
      if (!next) return LOOSE_NOTCH;
      plan.set(path, next);
      continue;
    }
    if (![6, 7, 8, 85].includes(path.layer)) continue;
    const internal = path.layer === 8 || path.layer === 85;
    if (internal && boundaryTrace(line, project)) {
      plan.set(path, points.map(p => warp.move(p, 0.1)));
    } else if (internal && length(line) <= 4 && line.every(p => project(p, 2))) {
      const next = anchoredMark(points, warp, project);
      if (!next) return UNKNOWN_LINE;
      plan.set(path, next);
    } else if (internal && !path.closed && line.length > 1) {
      const next = followedLine(line, warp, project);
      if (!next) return UNKNOWN_LINE;
      plan.set(path, next);
    } else if (!fixedLine(line, warp)) return internal ? UNKNOWN_LINE : FIXED_LINE;
  }
  return plan;
}

const COPIES = '외곽선의 검증용 사본이 외곽선과 달라 함께 고칠 수 없습니다. 원본 CAD에서 확인해 주세요.';

/** How far a copy may lie beside the outline, in millimetres. */
const COPY_REACH = 1;
/** Every step of a compound can move a copy a little further from the outline than it was in the file. */
const STEP_DRIFT = 0.2;

/** The reach for a later step of a compound. A copy that was already too far away in the file gets no more. */
export function reachAfterSteps(first: DxfDocument, pattern: Pattern, pieceId: string): number {
  const block = blockFor(first, pattern, pieceId), piece = pattern.pieces.find(({ id }) => id === pieceId);
  const copy = block && contour(block, 84, factorFor(pattern.units));
  const isNear = copy && piece && copy.every((p) => gapTo(piece.outline, p) <= COPY_REACH);
  return isNear ? COPY_REACH + STEP_DRIFT : COPY_REACH;
}

function consistentCopy(original: DxfDocument, doc: DxfDocument, pattern: Pattern, warp: OutlineWarp, factor: number, reach: number) {
  const block = blockFor(doc, pattern, warp.piece.id);
  if (!block || !connectedCopies(block, factor)) return false;
  if (!block.paths.some(path => path.layer === 84)) return true;
  const copy = contour(block, 84, factor), old = contour(blockFor(original, pattern, warp.piece.id)!, 84, factor);
  if (!copy || !old || !isSimple(copy)) return false;
  // Some files draw the copy as a finer curve beside the outline. It may not lie further away than before.
  const furthest = (points: readonly Point[], from: readonly Point[]) => Math.max(...points.map(p => gapTo(from, p)));
  return furthest(copy, warp.outline) <= Math.min(reach, furthest(old, warp.piece.outline)) + 0.1 &&
    furthest(warp.outline, copy) <= Math.min(reach, furthest(warp.piece.outline, old)) + 0.1;
}

/** The changed document, or the reason in Korean. */
export function applyWarp(doc: DxfDocument, pattern: Pattern, warp: OutlineWarp, reach = COPY_REACH): DxfDocument | string {
  const block = blockFor(doc, pattern, warp.piece.id);
  if (!block) return COPIES;
  const factor = factorFor(pattern.units);
  const plan = constructionPlan(block.paths, warp, factor);
  if (typeof plan === 'string') return plan;
  const editable = new Set([1, 84, 2, 3]);
  const changed = movePoints(doc, block, (p, path, index) => {
    const planned = plan.get(path);
    if (planned) return scale(planned[index]!, 1 / factor);
    if (!editable.has(path.layer)) return p;
    const point = scale(p, factor);
    return scale(warp.move(point, path.layer === 1 ? 0.01 : path.layer === 84 ? reach : 2), 1 / factor);
  }, pattern.units === 'inch' ? 5 : 4);
  return consistentCopy(doc, changed, pattern, warp, factor, reach) ? changed : COPIES;
}

export function matchesWarp(warp: OutlineWarp, piece: PatternPiece) {
  return warp.outline.length === piece.outline.length && isSimple(piece.outline) &&
    warp.outline.every((p, i) => distance(p, piece.outline[i]!) <= 0.01);
}
