import type { Point, Pattern, PatternEdge } from '../shared/pattern';
import type { Block, DxfDocument } from './dxf/document';

const MM_PER_UNIT: Readonly<Record<Pattern['units'], number>> = { mm: 1, cm: 10, inch: 25.4 };
export const factorFor = (units: Pattern['units']) => MM_PER_UNIT[units];

export function blockFor(doc: DxfDocument, pattern: Pattern, id: string) {
  return doc.blocks.find(b => b.id === id && b.size === pattern.size);
}

export const notchLayers = [4, 80, 81, 82, 83] as const;

export const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
export const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
export const scale = (a: Point, n: number): Point => ({ x: a.x * n, y: a.y * n });
export const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
export const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
export const norm = (a: Point) => Math.hypot(a.x, a.y);
export const unit = (a: Point): Point => {
  const n = norm(a);
  return n === 0 ? { x: 0, y: 0 } : scale(a, 1 / n);
};
export const distance = (a: Point, b: Point) => norm(sub(a, b));
export const last = <T>(items: readonly T[]): T => items[items.length - 1]!;
export const span = (p: readonly Point[]) => sub(last(p), p[0]!);
export const length = (p: readonly Point[]) =>
  p.reduce((sum, point, i) => i ? sum + distance(point, p[i - 1]!) : sum, 0);

export function paths(block: Block, layer: number, factor: number): Point[][] {
  return block.paths.filter(path => path.layer === layer).map(path => {
    const points = path.points.map(point => scale(point, factor));
    if (path.closed && points.length && distance(points[0]!, last(points))) points.push(points[0]!);
    return points;
  });
}

export const joinTolerance = 0.01 + 1e-9;

// Stitch entity ends only. Interior vertices may be much closer than 0.01 mm.
function continuations(parts: Point[][]) {
  type End = { path: Point[]; point: Point; reverse: boolean };
  const grid = new Map<string, End[]>();
  const cell = (n: number) => Math.floor(n / joinTolerance);
  const unused = new Set(parts.slice(1));
  for (const path of unused) {
    for (const reverse of [false, true]) {
      const point = reverse ? last(path) : path[0]!;
      const key = cell(point.x) + ',' + cell(point.y);
      const ends = grid.get(key) ?? [];
      ends.push({ path, point, reverse });
      grid.set(key, ends);
    }
  }
  return (p: Point) => {
    let best: End | undefined, gap = Infinity;
    for (let x = cell(p.x) - 1; x <= cell(p.x) + 1; x++) {
      for (let y = cell(p.y) - 1; y <= cell(p.y) + 1; y++) {
        for (const end of grid.get(x + ',' + y) ?? []) {
          if (!unused.has(end.path)) continue;
          const d = distance(p, end.point);
          if (d > joinTolerance || d > gap) continue;
          best = d === gap ? undefined : end;
          gap = d;
        }
      }
    }
    if (!best) return null;
    unused.delete(best.path);
    return best.reverse ? [...best.path].reverse() : best.path;
  };
}

export function contour(block: Block, layer: number, factor: number): Point[] | null {
  const parts = paths(block, layer, factor);
  if (!parts.length || parts.some(path => path.length < 2)) return null;
  const ordered = parts.every((path, i) => !i || distance(last(parts[i - 1]!), path[0]!) <= 1e-6);
  const next = ordered ? null : continuations(parts);
  const result: Point[] = [];
  for (let i = 0; i < parts.length; i++) {
    const path = i && next ? next(last(result)) : parts[i];
    if (!path) return null;
    for (let j = i ? 1 : 0; j < path.length; j++) {
      const p = path[j]!;
      if (!result.length || distance(p, last(result)) > 1e-6) result.push(p);
    }
  }
  if (result.length < 4 || distance(last(result), result[0]!) > joinTolerance) return null;
  result[result.length - 1] = result[0]!;
  return result;
}

// Adjacent DXF entities can be parts of one edge. Split only at turns over 45°.
export function splitEdges(outline: readonly Point[]): PatternEdge[] {
  const ring = outline.slice(0, -1);
  const n = ring.length;
  const corners: number[] = [];
  ring.forEach((p, i) => {
    const a = sub(p, ring[(i + n - 1) % n]!);
    const b = sub(ring[(i + 1) % n]!, p);
    if (dot(a, b) < Math.abs(cross(a, b))) corners.push(i);
  });
  if (!corners.length) corners.push(0);
  return corners.map((start, i) => {
    const end = corners[(i + 1) % corners.length]!;
    const points = end > start ? ring.slice(start, end + 1) : ring.slice(start).concat(ring.slice(0, end + 1));
    return { id: String(start), role: 'other', points };
  });
}

/** Corners of the smallest convex shape around the points, counterclockwise. */
export function convexHull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const chain = (line: readonly Point[]) => line.reduce<Point[]>((kept, p) => {
    while (kept.length > 1 && cross(sub(last(kept), kept[kept.length - 2]!), sub(p, last(kept))) <= 0) kept.pop();
    kept.push(p);
    return kept;
  }, []).slice(0, -1);
  return [...chain(sorted), ...chain([...sorted].reverse())];
}
