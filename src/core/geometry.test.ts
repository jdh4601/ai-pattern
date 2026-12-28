import { contour, splitEdges, unit } from './geometry';
import type { Block } from './dxf/document';

const v = (x: number, y: number) => ({ x, y, xLine: 0, yLine: 0 });
const makeBlock = (paths: Block['paths']): Block => ({ id: 'B', name: 'B', size: 'M', paths });

describe('unit', () => {
  test('returns a zero vector instead of NaN for zero-length input', () => {
    expect(unit({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    const u = unit({ x: 3, y: 4 });
    expect(u.x).toBeCloseTo(0.6, 10);
    expect(u.y).toBeCloseTo(0.8, 10);
  });
});

describe('contour', () => {
  test('rejects empty layers, single-point paths, triangles with fewer than 3 vertices, and open gaps', () => {
    expect(contour(makeBlock([]), 1, 1)).toBeNull();
    expect(contour(makeBlock([{ layer: 1, closed: false, points: [v(0, 0)] }]), 1, 1)).toBeNull();
    expect(contour(makeBlock([{ layer: 1, closed: true, points: [v(0, 0), v(5, 0)] }]), 1, 1)).toBeNull();
    expect(contour(makeBlock([{
      layer: 1, closed: false, points: [v(0, 0), v(5, 0), v(5, 5), v(0, 0.011)],
    }]), 1, 1)).toBeNull();
  });

  test('stitches unordered reversed segments and removes duplicate consecutive vertices', () => {
    const b = makeBlock([
      { layer: 1, closed: false, points: [v(0, 0), v(0, 0), v(5, 0)] },
      { layer: 1, closed: false, points: [v(0, 4), v(0, 0)] },
      { layer: 1, closed: false, points: [v(5, 4), v(5, 0)] },
      { layer: 1, closed: false, points: [v(0, 4), v(5, 4)] },
    ]);
    const ring = contour(b, 1, 1);
    expect(ring).toHaveLength(5);
    expect(ring?.[0]).toEqual(ring?.at(-1));
  });

  test('returns null when two candidate continuations are equally close (ambiguous fork)', () => {
    const b = makeBlock([
      { layer: 1, closed: false, points: [v(0, 0), v(5, 0)] },
      { layer: 1, closed: false, points: [v(5, 0), v(5, 4)] },
      { layer: 1, closed: false, points: [v(5, 0), v(8, 0)] },
    ]);
    expect(contour(b, 1, 1)).toBeNull();
  });
});

describe('splitEdges', () => {
  test('splits only at turns strictly over 45 degrees', () => {
    // 45 degrees exactly: dot === |cross|, must NOT split; 46 degrees: dot < |cross|, MUST split.
    const smooth = [
      { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 10 }, { x: 20, y: 20 }, { x: 10, y: 30 },
      { x: 0, y: 30 }, { x: -10, y: 20 }, { x: -10, y: 10 }, { x: 0, y: 0 },
    ];
    expect(splitEdges(smooth)).toHaveLength(1);

    const sharp = [
      { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 0 },
    ];
    expect(splitEdges(sharp)).toHaveLength(4);
  });

  test('returns a single edge for a smooth circle with no corners', () => {
    const n = 64;
    const circle = Array.from({ length: n + 1 }, (_, i) => ({
      x: 50 * Math.cos((2 * Math.PI * (i % n)) / n),
      y: 50 * Math.sin((2 * Math.PI * (i % n)) / n),
    }));
    const edges = splitEdges(circle);
    expect(edges).toHaveLength(1);
    expect(edges[0]?.points).toHaveLength(n + 1);
  });
});
