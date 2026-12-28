import type { Point, Pattern, PatternEdge } from '../shared/pattern';
import type { Block, DxfDocument } from './dxf/document';

export const factorFor = (units: Pattern['units']) => units === 'inch' ? 25.4 : 1;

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
export const unit = (a: Point) => scale(a, 1 / norm(a));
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

export function contour(block: Block, layer: number, factor: number): Point[] | null {
  const result: Point[] = [];
  for (const path of paths(block, layer, factor)) {
    if (path.length < 2 || (result.length && distance(last(result), path[0]!) > 1e-6)) return null;
    for (const p of path) if (!result.length || distance(p, last(result)) > 1e-6) result.push(p);
  }
  return result.length >= 4 && distance(last(result), result[0]!) <= 1e-6 ? result : null;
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
