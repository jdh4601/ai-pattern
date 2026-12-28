import type {
  EdgeRef, PatternEdge, PatternSession, Point, Rect, SnapMode,
} from '../shared/pattern';
import { add, cross, distance, last, length, scale, sub } from './geometry';

const epsilon = 1e-9;

interface SheetPath {
  pieceId: string;
  edge?: PatternEdge;
  points: Point[];
}

function* sheetPaths(session: PatternSession, includeInternal: boolean): Generator<SheetPath> {
  const { placements, pieces } = session.pattern;
  const matrices = new Map(placements.map(p => [p.pieceId, p.matrix]));
  for (const piece of pieces) {
    const m = matrices.get(piece.id);
    if (!m) continue;
    const { a, b, c, d, e, f } = m;
    const project = ({ x, y }: Point) => ({ x: a * x + c * y + e, y: b * x + d * y + f });
    const pieceId = piece.id;
    for (const edge of piece.edges) yield { pieceId, edge, points: edge.points.map(project) };
    if (!includeInternal) continue;
    for (const line of piece.internalLines) yield { pieceId, points: line.map(project) };
    if (piece.grainline) yield { pieceId, points: piece.grainline.map(project) };
  }
}

function bounds({ x, y, width, height }: Rect) {
  return {
    left: Math.min(x, x + width), right: Math.max(x, x + width),
    top: Math.min(y, y + height), bottom: Math.max(y, y + height),
  };
}

// Intersect the segment's parameter interval [0,1] with each axis slab.
// A zero-length interval is a touch, while null means a miss.
function clippedLength(a: Point, b: Point, box: ReturnType<typeof bounds>): number | null {
  let start = 0, end = 1;
  function clip(origin: number, delta: number, low: number, high: number) {
    if (Math.abs(delta) < epsilon) return origin >= low - epsilon && origin <= high + epsilon;
    const t = (low - origin) / delta, u = (high - origin) / delta;
    start = Math.max(start, Math.min(t, u));
    end = Math.min(end, Math.max(t, u));
    return start <= end + epsilon;
  }
  if (!clip(a.x, b.x - a.x, box.left, box.right) || !clip(a.y, b.y - a.y, box.top, box.bottom)) return null;
  return distance(a, b) * Math.max(0, end - start);
}

export function selectEdges(session: PatternSession, area: Rect): EdgeRef[] {
  const box = bounds(area);
  const result: EdgeRef[] = [];
  for (const { pieceId, edge, points } of sheetPaths(session, false)) {
    if (!edge) continue;
    let inside = 0;
    for (let i = 1; i < points.length; i++) {
      const clipped = clippedLength(points[i - 1]!, points[i]!, box);
      if (clipped === null) continue;
      inside += clipped;
      if (edge.role !== 'other' || inside >= 5 - epsilon) {
        result.push({ pieceId, edgeId: edge.id });
        break;
      }
    }
  }
  return result;
}

function midpoint(points: Point[]) {
  let remaining = length(points) / 2;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    const size = distance(a, b);
    if (size > 0 && remaining <= size) return add(a, scale(sub(b, a), remaining / size));
    remaining -= size;
  }
  return last(points);
}

interface Segment { a: Point; b: Point; path: SheetPath; index: number }

function crossing(first: Segment, second: Segment): Point | null {
  const { a, b } = first;
  const u = sub(b, a), v = sub(second.b, second.a);
  const denominator = cross(u, v);
  if (Math.abs(denominator) < epsilon) return null;
  const offset = sub(second.a, a);
  const t = cross(offset, v) / denominator, s = cross(offset, u) / denominator;
  if (t < -epsilon || t > 1 + epsilon || s < -epsilon || s > 1 + epsilon) return null;
  return add(a, scale(u, t));
}

function* intersections(session: PatternSession, point: Point, radius: number) {
  const box = { left: point.x - radius, right: point.x + radius,
    top: point.y - radius, bottom: point.y + radius };
  const nearby: Segment[] = [];
  for (const path of sheetPaths(session, true)) {
    for (let i = 1; i < path.points.length; i++) {
      const a = path.points[i - 1]!, b = path.points[i]!;
      if (clippedLength(a, b, box) === null) continue;
      const segment = { a, b, path, index: i };
      for (const other of nearby) {
        if (other.path === path && i === other.index + 1) continue;
        const hit = crossing(segment, other);
        if (hit) yield hit;
      }
      nearby.push(segment);
    }
  }
}

function* candidates(session: PatternSession, mode: 'endpoint' | 'midpoint') {
  for (const { points } of sheetPaths(session, true)) {
    if (points.length < 2) continue;
    if (mode === 'midpoint') yield midpoint(points);
    else {
      yield points[0]!;
      yield last(points);
    }
  }
}

export function snap(session: PatternSession, point: Point, mode: SnapMode, radius: number): Point | null {
  if (mode === 'free') return point;
  if (!(radius >= 0)) return null;
  const targets = mode === 'intersection' ? intersections(session, point, radius) : candidates(session, mode);
  let closest: Point | null = null;
  let best = Infinity;
  for (const target of targets) {
    const gap = distance(point, target);
    if (gap <= radius + epsilon && gap < best) {
      closest = target;
      best = gap;
    }
  }
  return closest;
}
