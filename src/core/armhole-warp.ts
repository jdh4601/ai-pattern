import type { Pattern, PatternPiece, Point } from '../shared/pattern';
import { movePoints, type DxfDocument, type Path } from './dxf/document';
import { add, blockFor, contour, cross, distance, dot, factorFor, last, length, notchLayers, scale, sub } from './geometry';
import type { ArmholeShape } from './armhole-shape';
import { depthOf } from './armhole-shape';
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

const smooth = (t: number) => t * t * (3 - 2 * t);

function fractions(points: readonly Point[]): number[] {
  const distances = [0];
  for (let i = 1; i < points.length; i++) distances.push(last(distances) + distance(points[i]!, points[i - 1]!));
  return distances.map(d => d / last(distances));
}

function withWeights(points: readonly Point[], weights: readonly number[], up: Point, amount: number) {
  return points.map((p, i) => add(p, scale(up, amount * weights[i]!)));
}

function bodyWeights(shape: ArmholeShape) {
  return shape.panel ? shape.curve.map(() => 1) : fractions(shape.curve).map(smooth);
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

function capWeights(shape: ArmholeShape): number[] | null {
  const heights = capHeights(shape);
  if (!heights) return null;
  const height = Math.max(...heights);
  return heights.map(h => Math.max(0, h / height));
}

export function curveAt(shape: ArmholeShape, amount: number, cap = false): readonly Point[] | null {
  const weights = cap ? capWeights(shape) : bodyWeights(shape);
  return weights ? withWeights(shape.curve, weights, shape.up, cap ? amount : -amount) : null;
}

/** Solve on the actual sampled curve lengths rather than estimating girth from height. */
export function amountFor(shapes: readonly ArmholeShape[], mm: number, limit: number, cap = false): number | null {
  const original = shapes.reduce((sum, shape) => sum + length(shape.curve), 0);
  const changeAt = (amount: number) => shapes.reduce((sum, shape) => {
    const curve = curveAt(shape, amount, cap);
    return sum + (curve ? length(curve) : NaN);
  }, -original);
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

export function depthLimit(shapes: readonly ArmholeShape[], mm: number) {
  return Math.min(...shapes.flatMap(shape => [
    ...shape.sides.map(side => Math.abs(dot(spanOf(side), shape.up)) * 0.45),
    ...(!shape.panel && mm < 0 ? [depthOf(shape) * 0.75] : []),
  ]));
}

const spanOf = (points: readonly Point[]) => sub(last(points), points[0]!);

function sideWeights(side: readonly Point[], up: Point, mm: number): readonly number[] | null {
  const along = fractions(side);
  const delta = (weights: readonly number[]) => length(withWeights(side, weights, up, -mm)) - length(side);
  const straight = along.map(t => 1 - smooth(t));
  if (Math.abs(delta(straight) + mm) <= 0.04) return straight;
  // Shifting the transition along a waisted seam can equalise its sewn length with the other panels.
  for (const power of [2, 3, 0.5, 0.33, 5, 0.2]) {
    const weights = along.map(t => 1 - smooth(t ** power));
    if (Math.abs(delta(weights) + mm) <= 0.04) return weights;
    if ((delta(weights) + mm) * (delta(straight) + mm) >= 0) continue;
    let low = 0, high = 1;
    for (let i = 0; i < 30; i++) {
      const t = (low + high) / 2;
      const blended = straight.map((w, j) => w + t * (weights[j]! - w));
      const error = delta(blended) + mm;
      if (Math.abs(error) <= 0.005) return blended;
      if (error * (delta(straight) + mm) > 0) low = t; else high = t;
    }
  }
  return null;
}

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
  const weights = cap ? capWeights(shape) : bodyWeights(shape);
  if (!weights || (cap && mm <= -capHeight(shape))) return null;
  const byPoint = new Map<Point, number>(shape.curve.map((p, i) => [p, weights[i]!]));
  for (const side of cap ? [] : shape.sides) {
    const sideValues = sideWeights(side, shape.up, mm);
    if (!sideValues) return null;
    side.forEach((p, i) => byPoint.set(p, sideValues[i]!));
  }
  const amount = cap ? mm : -mm;
  const moveVertex = (p: Point) => add(p, scale(shape.up, amount * (byPoint.get(p) ?? 0)));
  const original = shape.piece.outline;
  const outline = original.map(moveVertex);
  if (!isSimple(outline) || area(original) * area(outline) <= 0) return null;
  const move = projectedShift(original, outline);
  return { shape, piece: shape.piece, outline, curve: shape.curve.map(moveVertex), sides: shape.sides.map(side => side.map(moveVertex)), move };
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

function constructionPlan(paths: readonly Path[], warp: OutlineWarp, factor: number) {
  const plan = new Map<Path, readonly Point[]>();
  const project = projectOnto(warp.piece.outline);
  const marks = new Set<number>(notchLayers);
  for (const path of paths) {
    const points = path.points.map(p => scale(p, factor));
    const line = path.closed && points.length ? [...points, points[0]!] : points;
    if (marks.has(path.layer)) {
      const next = anchoredMark(points, warp, project);
      if (!next) return null;
      plan.set(path, next);
      continue;
    }
    if (![6, 7, 8, 85].includes(path.layer)) continue;
    const internal = path.layer === 8 || path.layer === 85;
    if (internal && boundaryTrace(line, project)) {
      plan.set(path, points.map(p => warp.move(p, 0.1)));
    } else if (internal && length(line) <= 4 && line.every(p => project(p, 2))) {
      const next = anchoredMark(points, warp, project);
      if (!next) return null;
      plan.set(path, next);
    } else if (!fixedLine(line, warp)) return null;
  }
  return plan;
}

function consistentCopy(doc: DxfDocument, pattern: Pattern, warp: OutlineWarp, factor: number) {
  const block = blockFor(doc, pattern, warp.piece.id);
  if (!block || !connectedCopies(block, factor)) return false;
  if (!block.paths.some(path => path.layer === 84)) return true;
  const copy = contour(block, 84, factor);
  if (!copy || !isSimple(copy)) return false;
  const main = projectOnto(warp.outline), other = projectOnto(copy);
  return copy.every(p => main(p, 0.1)) && warp.outline.every(p => other(p, 0.1));
}

export function applyWarp(doc: DxfDocument, pattern: Pattern, warp: OutlineWarp): DxfDocument | null {
  const block = blockFor(doc, pattern, warp.piece.id);
  if (!block) return null;
  const factor = factorFor(pattern.units);
  const plan = constructionPlan(block.paths, warp, factor);
  if (!plan) return null;
  const editable = new Set([1, 84, 2, 3]);
  const changed = movePoints(doc, block, (p, path, index) => {
    const planned = plan.get(path);
    if (planned) return scale(planned[index]!, 1 / factor);
    if (!editable.has(path.layer)) return p;
    const point = scale(p, factor);
    return scale(warp.move(point, path.layer === 1 ? 0.01 : path.layer === 84 ? 0.1 : 2), 1 / factor);
  }, pattern.units === 'inch' ? 5 : 4);
  return consistentCopy(changed, pattern, warp, factor) ? changed : null;
}

export function matchesWarp(warp: OutlineWarp, piece: PatternPiece) {
  return warp.outline.length === piece.outline.length && isSimple(piece.outline) &&
    warp.outline.every((p, i) => distance(p, piece.outline[i]!) <= 0.01);
}
