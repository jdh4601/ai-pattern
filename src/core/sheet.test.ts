import type { Adjustment, PatternEngine, PatternSession, Rect } from '../shared/pattern';
import { patternEngine } from './index';
import { fixture, privateTest } from './private-fixtures';
import { block, dxf, garment, line, poly, unwrap } from './sample';

const engine: PatternEngine = patternEngine;
const shirt = unwrap(engine.open(garment()));

function selected(session: PatternSession, area: Rect) {
  return engine.selectEdges(session, area).map(({ pieceId, edgeId }) => {
    const piece = session.pattern.pieces.find(p => p.id === pieceId)!;
    return piece.edges.find(e => e.id === edgeId)!.role;
  });
}

test('includes a shoulder touching the neck rectangle but ignores a grazed fold', () => {
  const area = { x: -1, y: -1, width: 21, height: 15 };
  expect(selected(shirt, area)).toEqual(['front-neck', 'front-shoulder']);
  expect(selected(shirt, { ...area, width: 21.01 })).toEqual(['front-neck', 'front-shoulder']);
  expect(selected(shirt, { ...area, height: 18 })).toEqual(['front-neck', 'front-shoulder', 'other']);
});

test('a small rectangle across a named segment need not contain a vertex', () => {
  const area = { x: 35, y: 3, width: 1, height: 1 };
  expect(selected(shirt, area)).toEqual(['front-shoulder']);
  expect(selected(shirt, { ...area, y: 1 })).toEqual([]);
});

privateTest('a 1 mm margin around the polo front neck selects it and the shoulder in every preview', () => {
  const original = unwrap(engine.open(fixture('SS17')));
  const adjustments: Adjustment[] = [
    { kind: 'raise-front-neck', mm: 5 }, { kind: 'narrow-neck', mm: 5 }, { kind: 'match-collar' },
  ];
  const versions = adjustments.map(a => unwrap(engine.preview(original, a)).after);
  for (const version of [original, ...versions]) {
    const { pieces, placements } = version.pattern;
    const front = pieces.find(p => p.role === 'front')!;
    const neck = front.edges.find(e => e.role === 'front-neck')!;
    const { a, b, c, d, e, f } = placements.find(p => p.pieceId === front.id)!.matrix;
    const xs = neck.points.map(p => a * p.x + c * p.y + e);
    const ys = neck.points.map(p => b * p.x + d * p.y + f);
    const x = Math.min(...xs) - 1, y = Math.min(...ys) - 1;
    const area = { x, y, width: Math.max(...xs) - x + 1, height: Math.max(...ys) - y + 1 };
    expect(selected(version, area)).toEqual(['front-neck', 'front-shoulder']);
  }
});

// In sheet space the rectangle runs from (10, 20) to (60, 120).
const source = dxf(block('Test', 'M', [
  ...poly(1, [[0, 0], [100, 0], [100, 50], [0, 50]]),
  ...line(8, [20, -10], [20, 40]),
  ...line(8, [5, 15], [55, 15]),
  ...poly(8, [[60, 30], [66, 30], [66, 40]], false),
  ...line(8, [70, 45], [70, 45]),
]));
const original = unwrap(engine.open(source));
const matrix = { a: 0, b: 1, c: 1, d: 0, e: 10, f: 20 };
const session = {
  ...original,
  pattern: { ...original.pattern, placements: [{ pieceId: 'Test_M', matrix }] },
};

test('clips in sheet mm, includes 5 mm on a boundary and supports reverse drags', () => {
  const area = { x: 10, y: 60, width: 2, height: 5 };
  const expected = [{ pieceId: 'Test_M', edgeId: '0' }];
  expect(engine.selectEdges(session, area)).toEqual(expected);
  expect(engine.selectEdges(session, { ...area, height: 4.999 })).toEqual([]);
  expect(engine.selectEdges(session, { ...area, width: -2, height: -5 })).toEqual(expected);
  expect(engine.selectEdges(session, { x: 20, y: 60, width: 10, height: 10 })).toEqual([]);
});

test('sums clipped polyline lengths and returns each edge once', () => {
  const piece = session.pattern.pieces[0]!;
  const edges = [{ id: 'bend', role: 'other' as const, points: [{ x: 0, y: 0 }, { x: 3, y: 4 }, { x: 6, y: 8 }] }];
  const bent = { ...session, pattern: { ...session.pattern, pieces: [{ ...piece, edges }] } };
  expect(selected(bent, { x: 12, y: 20, width: 4, height: 10 })).toEqual(['other']);
  expect(selected(bent, { x: 12, y: 20, width: 3.99, height: 10 })).toEqual([]);
});

test('free is unmodified, endpoint chooses the nearest within the inclusive radius', () => {
  const p = { x: 23, y: 24 };
  expect(engine.snap(session, p, 'free', 0)).toBe(p);
  expect(engine.snap(session, p, 'endpoint', 20)).toEqual({ x: 25, y: 25 });
  expect(engine.snap(session, { x: 7, y: 16 }, 'endpoint', 5)).toEqual({ x: 10, y: 20 });
  expect(engine.snap(session, { x: 7, y: 16 }, 'endpoint', 4.99)).toBeNull();
  expect(engine.snap(session, { x: 40, y: 86 }, 'endpoint', 1)).toBeNull();
});

test('midpoints follow distance along each complete path', () => {
  expect(engine.snap(session, { x: 11, y: 70 }, 'midpoint', 1)).toEqual({ x: 10, y: 70 });
  expect(engine.snap(session, { x: 42, y: 86 }, 'midpoint', 0)).toEqual({ x: 42, y: 86 });
  expect(engine.snap(session, { x: 43, y: 86 }, 'midpoint', 0.5)).toBeNull();
});

test('intersection uses outline and internal paths, without turning a bend into a crossing', () => {
  expect(engine.snap(session, { x: 12, y: 40 }, 'intersection', 2)).toEqual({ x: 10, y: 40 });
  expect(engine.snap(session, { x: 24, y: 40 }, 'intersection', 30)).toEqual({ x: 25, y: 40 });
  expect(engine.snap(session, { x: 40, y: 86 }, 'intersection', 1)).toBeNull();
  expect(engine.snap(session, { x: 55, y: 90 }, 'intersection', 1)).toBeNull();
});

test('snap handles negative/NaN radii, grainlines, and parallel non-crossing segments', () => {
  const p = { x: 10, y: 20 };
  expect(engine.snap(session, p, 'free', -1)).toBe(p);
  expect(engine.snap(session, p, 'endpoint', -1)).toBeNull();
  expect(engine.snap(session, p, 'midpoint', Number.NaN)).toBeNull();
  expect(engine.snap(session, p, 'intersection', -5)).toBeNull();

  // Grainline in garment() runs from (0, 100) to (0, 60) on Body FR_M; endpoint/midpoint snap should find it.
  const front = shirt.pattern.pieces.find((piece) => piece.role === 'front')!;
  const m = shirt.pattern.placements.find((pl) => pl.pieceId === front.id)!.matrix;
  const gEnd = front.grainline![1];
  const sheetEnd = { x: m.a * gEnd.x + m.c * gEnd.y + m.e, y: m.b * gEnd.x + m.d * gEnd.y + m.f };
  const snapped = engine.snap(shirt, { x: sheetEnd.x + 0.2, y: sheetEnd.y }, 'endpoint', 1);
  expect(snapped?.x).toBeCloseTo(sheetEnd.x, 4);
  expect(snapped?.y).toBeCloseTo(sheetEnd.y, 4);

  // Parallel overlapping lines must never yield NaN intersections.
  const parallel = dxf(block('Par', 'M', [
    ...poly(1, [[0, 0], [20, 0], [20, 10], [0, 10]]),
    ...line(8, [0, 5], [20, 5]),
    ...line(8, [5, 5], [15, 5]),
  ]));
  const parSession = unwrap(engine.open(parallel));
  const pl = parSession.pattern.placements[0]!.matrix;
  const mid = { x: pl.a * 10 + pl.c * 5 + pl.e, y: pl.b * 10 + pl.d * 5 + pl.f };
  expect(engine.snap(parSession, mid, 'intersection', 1)).toBeNull();
});

test('selectEdges handles zero-area point rects and ignores pieces without a placement', () => {
  const zeroOnUnnamed = engine.selectEdges(session, { x: 10, y: 60, width: 0, height: 0 });
  expect(zeroOnUnnamed).toEqual([]);

  const missingPlacement = { ...session, pattern: { ...session.pattern, placements: [] } };
  expect(engine.selectEdges(missingPlacement, { x: 0, y: 0, width: 200, height: 200 })).toEqual([]);
});
