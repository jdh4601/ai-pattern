import type { Pattern, Point } from '../shared/pattern';
import { alignedAfterMatrix, computePatternDiff, type PieceDiff } from './preview-diff';
import { computeUpMarkItems } from './UpMarks';
import {
  IDENTITY_MATRIX,
  applyPlacement,
  piecePlacementMap,
  sheetToScreen,
  type Matrix,
  type Viewport,
} from './viewport';

export interface ScreenRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export type Segment2D = readonly [Point, Point];

export interface PlacementObstacles {
  readonly changedSegments: readonly Segment2D[];
  readonly outlineSegments: readonly Segment2D[];
  readonly upMarkRects: readonly ScreenRect[];
}

export const EMPTY_OBSTACLES: PlacementObstacles = {
  changedSegments: [],
  outlineSegments: [],
  upMarkRects: [],
};

export function hasPrimaryLineChange(diff: PieceDiff): boolean {
  return (
    diff.outlinePaths.length > 0 ||
    diff.beforeOutlinePaths.length > 0 ||
    diff.internalPaths.length > 0 ||
    diff.beforeInternalPaths.length > 0 ||
    diff.seamPaths.length > 0
  );
}

function appendScreenSegments(
  out: Segment2D[],
  points: readonly Point[],
  matrix: Matrix,
  viewport: Viewport,
  closed: boolean,
) {
  if (points.length < 2) return;
  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i += 1) {
    const a = sheetToScreen(applyPlacement(points[i]!, matrix), viewport);
    const b = sheetToScreen(applyPlacement(points[(i + 1) % points.length]!, matrix), viewport);
    out.push([a, b]);
  }
}

export function buildPlacementObstacles(
  basePattern: Pattern,
  afterPattern: Pattern,
  viewport: Viewport,
): PlacementObstacles {
  const changedSegments: Segment2D[] = [];
  const outlineSegments: Segment2D[] = [];
  const placements = piecePlacementMap(basePattern);

  for (const piece of basePattern.pieces) {
    const matrix = placements.get(piece.id) ?? IDENTITY_MATRIX;
    appendScreenSegments(outlineSegments, piece.outline, matrix, viewport, true);
  }

  for (const diff of computePatternDiff(basePattern, afterPattern)) {
    const matrix = alignedAfterMatrix(basePattern, afterPattern, diff.pieceId);
    const lineGroups = [
      ...diff.outlinePaths,
      ...diff.beforeOutlinePaths,
      ...diff.internalPaths,
      ...diff.beforeInternalPaths,
      ...diff.seamPaths,
    ];
    for (const line of lineGroups) {
      appendScreenSegments(changedSegments, line, matrix, viewport, false);
    }
    if (!hasPrimaryLineChange(diff) && diff.grainline) {
      appendScreenSegments(changedSegments, diff.grainline, matrix, viewport, false);
    }
  }

  const upMarkRects = computeUpMarkItems(basePattern, viewport).map((item) => item.rect);
  return { changedSegments, outlineSegments, upMarkRects };
}

export function rectsOverlap(a: ScreenRect, b: ScreenRect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

export function rectOverlapArea(a: ScreenRect, b: ScreenRect): number {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Liang-Barsky exact length of a line segment that falls inside `rect`. */
function clippedSegmentLengthInRect(a: Point, b: Point, rect: ScreenRect): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const clips: readonly [number, number][] = [
    [-dx, a.x - rect.left],
    [dx, rect.right - a.x],
    [-dy, a.y - rect.top],
    [dy, rect.bottom - a.y],
  ];
  for (const [p, q] of clips) {
    if (p === 0) {
      if (q < 0) return 0;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return 0;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return 0;
        if (r < t1) t1 = r;
      }
    }
  }
  return t1 >= t0 ? Math.hypot(dx, dy) * (t1 - t0) : 0;
}

export function sumSegmentOverlap(segments: readonly Segment2D[], rect: ScreenRect): number {
  let total = 0;
  for (const [a, b] of segments) {
    if (
      Math.max(a.x, b.x) < rect.left ||
      Math.min(a.x, b.x) > rect.right ||
      Math.max(a.y, b.y) < rect.top ||
      Math.min(a.y, b.y) > rect.bottom
    ) {
      continue;
    }
    total += clippedSegmentLengthInRect(a, b, rect);
  }
  return total;
}

export function distRectToRect(a: ScreenRect, b: ScreenRect): number {
  const dx = Math.max(0, a.left - b.right, b.left - a.right);
  const dy = Math.max(0, a.top - b.bottom, b.top - a.bottom);
  return Math.hypot(dx, dy);
}
