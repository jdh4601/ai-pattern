import type { Point } from '../shared/pattern';

interface Range {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  start: number;
  end: number;
  children?: readonly [Range, Range];
}

// Consecutive outline segments usually occupy a small area. Bound each
// half of the path so a query can discard distant runs in one comparison.
function bounds(points: readonly Point[], start: number, end: number): Range {
  if (end - start <= 8) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = start; i <= end; i++) {
      const { x, y } = points[i]!;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    return { start, end, minX, minY, maxX, maxY };
  }
  const mid = Math.floor((start + end) / 2);
  const a = bounds(points, start, mid), b = bounds(points, mid, end);
  return { start, end, children: [a, b],
    minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) };
}

export function segmentIndex(points: readonly Point[]) {
  const root = bounds(points, 0, points.length - 1);
  return (a: Point, b: Point, margin: number, hit: (i: number) => boolean) => {
    const left = Math.min(a.x, b.x) - margin, right = Math.max(a.x, b.x) + margin;
    const low = Math.min(a.y, b.y) - margin, high = Math.max(a.y, b.y) + margin;
    function visit(node: Range): boolean {
      if (left > node.maxX || right < node.minX || low > node.maxY || high < node.minY) return false;
      if (node.children) return visit(node.children[0]) || visit(node.children[1]);
      for (let i = node.start; i < node.end; i++) if (hit(i)) return true;
      return false;
    }
    return visit(root);
  };
}
