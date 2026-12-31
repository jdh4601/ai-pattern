import type { Point } from '../shared/pattern';
import { cross, distance, dot, last, norm, sub } from './geometry';
import { segmentIndex } from './segments';

function intersects(a: Point, b: Point, c: Point, d: Point) {
  const side = (p: Point, q: Point, r: Point) => Math.sign(cross(sub(q, p), sub(r, p)));
  const overlaps = (a: number, b: number, c: number, d: number) =>
    Math.max(a, b) >= Math.min(c, d) && Math.max(c, d) >= Math.min(a, b);
  return overlaps(a.x, b.x, c.x, d.x) && overlaps(a.y, b.y, c.y, d.y) &&
    side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0;
}

/** The first two segments that meet or fold back, by the index of their first points. `open`: the points make no closed line. */
export function crossingOf(points: readonly Point[]): readonly [number, number] | 'open' | null {
  const n = points.length - 1;
  if (n < 3 || distance(points[0]!, last(points)) > 1e-6) return 'open';
  const search = segmentIndex(points);
  for (let i = 0; i < n; i++) {
    const a = points[i]!, b = points[i + 1]!;
    const u = sub(b, a), v = sub(points[(i + 2) % n]!, b);
    const scale = norm(u) * norm(v);
    if (distance(a, b) < 1e-6 || (scale > 0 && Math.abs(cross(u, v)) <= 1e-6 * scale && dot(u, v) < 0)) return [i, i + 1];
    let other = -1;
    if (search(a, b, 0, j => {
      const meets = j >= i + 2 && !(i === 0 && j === n - 1) && intersects(a, b, points[j]!, points[j + 1]!);
      if (meets) other = j;
      return meets;
    })) return [i, other];
  }
  return null;
}

export const isSimple = (points: readonly Point[]): boolean => crossingOf(points) === null;
