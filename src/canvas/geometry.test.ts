import {
  distanceBetween,
  findNearestEdge,
  grainlinePaths,
  normalizeRect,
  pointsToPath,
  polylineLength,
} from './geometry';
import { createSampleSession } from './test-fixture';

describe('canvas geometry helpers', () => {
  it('formats open and closed SVG paths', () => {
    const open = pointsToPath(
      [
        { x: 0, y: 0 },
        { x: 10, y: 20 },
      ],
      false,
    );
    expect(open).toBe('M 0 0 L 10 20');

    const closed = pointsToPath(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      true,
    );
    expect(closed).toBe('M 0 0 L 10 0 L 10 10 Z');
  });

  it('builds grainline shaft and dual arrowheads', () => {
    const d = grainlinePaths({ x: 10, y: 0 }, { x: 10, y: 100 }, 6);
    expect(d).toContain('M 10 0 L 10 100');
    expect(d.match(/M /g)?.length).toBe(3);
  });

  it('computes polyline length and point distance accurately', () => {
    expect(distanceBetween({ x: 0, y: 0 }, { x: 30, y: 40 })).toBeCloseTo(50);
    expect(
      polylineLength([
        { x: 0, y: 0 },
        { x: 30, y: 40 },
        { x: 30, y: 90 },
      ]),
    ).toBeCloseTo(100);
  });

  it('normalizes drag rectangle regardless of drag direction', () => {
    expect(normalizeRect({ x: 50, y: 80 }, { x: 10, y: 20 })).toEqual({
      x: 10,
      y: 20,
      width: 40,
      height: 60,
    });
  });

  it('finds the nearest edge within tolerance using placement coordinates', () => {
    const session = createSampleSession();
    // Collar attach edge is at x=60 in piece coords -> x=651.7+60=711.7 in sheet coords, y in [58.3, 498.3]
    const hit = findNearestEdge(session, { x: 713, y: 200 }, 10);
    expect(hit?.ref).toEqual({ pieceId: 'collar', edgeId: 'e-collar-attach' });
    expect(hit?.lengthMm).toBeCloseTo(440);

    const miss = findNearestEdge(session, { x: 900, y: 900 }, 10);
    expect(miss).toBeNull();
  });
});
