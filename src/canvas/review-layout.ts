import type { Pattern, Point, Rect } from '../shared/pattern';
import { distanceBetween } from './geometry';
import { alignedAfterMatrix, computePatternDiff, type PieceDiff } from './preview-diff';
import {
  EMPTY_OBSTACLES,
  buildPlacementObstacles,
  distRectToRect,
  hasPrimaryLineChange,
  rectOverlapArea,
  rectsOverlap,
  sumSegmentOverlap,
  type PlacementObstacles,
  type ScreenRect,
  type Segment2D,
} from './review-obstacles';
import { applyPlacement, clampScale, sheetToScreen, type Matrix, type Viewport } from './viewport';

export { buildPlacementObstacles, type PlacementObstacles, type ScreenRect, type Segment2D };

export interface BoxSize {
  readonly width: number;
  readonly height: number;
}

export interface PieceDiffBounds {
  readonly pieceId: string;
  readonly sheetBounds: Rect;
  readonly changeSize: number;
}

export interface PatternDiffBounds {
  readonly pieces: readonly PieceDiffBounds[];
  readonly unionSheetBounds: Rect | null;
}

export type DecisionPlacement = 'bottom' | 'top' | 'right' | 'left' | 'clamped';

export interface DecisionBoxPosition {
  readonly left: number;
  readonly top: number;
  readonly placement: DecisionPlacement;
}

const GAP = 12;
const MARK_GAP = 6;
const MARGIN = 12;
const OUTLINE_HYSTERESIS_PX = 24;
const REVEAL_MARGIN = 40;
const REVEAL_BOTTOM_MARGIN = 84;
const VISIBLE_MARGIN = 16;
const VISIBLE_BOTTOM_MARGIN = 64;

function polylineLength(points: readonly Point[], matrix: Matrix): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += distanceBetween(applyPlacement(points[i - 1]!, matrix), applyPlacement(points[i]!, matrix));
  }
  return total;
}

function computePieceMetrics(diff: PieceDiff, matrix: Matrix): PieceDiffBounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let changeSize = 0;

  const includePoint = (raw: Point) => {
    const p = applyPlacement(raw, matrix);
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  };
  const includePolylines = (lines: readonly (readonly Point[])[], countLength: boolean) => {
    for (const line of lines) {
      for (const pt of line) includePoint(pt);
      if (countLength) changeSize += polylineLength(line, matrix);
    }
  };

  if (hasPrimaryLineChange(diff)) {
    includePolylines(diff.outlinePaths, true);
    includePolylines(diff.beforeOutlinePaths, false);
    includePolylines(diff.internalPaths, true);
    includePolylines(diff.beforeInternalPaths, false);
    includePolylines(diff.seamPaths, true);
  } else {
    if (diff.grainline) {
      includePoint(diff.grainline[0]);
      includePoint(diff.grainline[1]);
      changeSize += polylineLength(diff.grainline, matrix);
    }
    for (const notch of diff.notches) {
      includePoint(notch.point);
      changeSize += 1;
    }
  }

  if (!Number.isFinite(minX)) return null;
  const width = maxX - minX;
  const height = maxY - minY;
  return {
    pieceId: diff.pieceId,
    sheetBounds: { x: minX, y: minY, width, height },
    changeSize: changeSize > 0 ? changeSize : Math.max(width + height, 1),
  };
}

export function computePatternDiffBounds(basePattern: Pattern, afterPattern: Pattern): PatternDiffBounds {
  const diffs = computePatternDiff(basePattern, afterPattern);
  const pieces: PieceDiffBounds[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const diff of diffs) {
    const matrix = alignedAfterMatrix(basePattern, afterPattern, diff.pieceId);
    const metrics = computePieceMetrics(diff, matrix);
    if (!metrics) continue;
    pieces.push(metrics);
    const b = metrics.sheetBounds;
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.width > maxX) maxX = b.x + b.width;
    if (b.y + b.height > maxY) maxY = b.y + b.height;
  }

  return {
    pieces,
    unionSheetBounds: Number.isFinite(minX)
      ? { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
      : null,
  };
}

export function rectToScreen(bounds: Rect, viewport: Viewport): ScreenRect {
  const tl = sheetToScreen({ x: bounds.x, y: bounds.y }, viewport);
  const br = sheetToScreen({ x: bounds.x + bounds.width, y: bounds.y + bounds.height }, viewport);
  return { left: tl.x, top: tl.y, right: br.x, bottom: br.y };
}

function intersectsCanvas(rect: ScreenRect, canvas: BoxSize): boolean {
  return rect.right > 0 && rect.left < canvas.width && rect.bottom > 0 && rect.top < canvas.height;
}

function largestChange(pool: readonly PieceDiffBounds[]): PieceDiffBounds {
  return pool.reduce((best, current) => (current.changeSize > best.changeSize ? current : best));
}

export function pickAnchorPieceBounds(
  pieces: readonly PieceDiffBounds[],
  viewport: Viewport,
  canvas: BoxSize,
  focusPieceIds: readonly string[] = [],
): PieceDiffBounds | null {
  if (pieces.length === 0) return null;
  const visible = pieces.filter((piece) => intersectsCanvas(rectToScreen(piece.sheetBounds, viewport), canvas));
  if (focusPieceIds.length > 0) {
    const focusSet = new Set(focusPieceIds);
    const visibleFocused = visible.filter((piece) => focusSet.has(piece.pieceId));
    if (visibleFocused.length > 0) return largestChange(visibleFocused);
  }
  return largestChange(visible.length > 0 ? visible : pieces);
}

function clamp(value: number, min: number, max: number): number {
  return max < min ? min : Math.max(min, Math.min(max, value));
}

interface ScoredCandidate {
  readonly placement: DecisionPlacement;
  readonly left: number;
  readonly top: number;
  readonly inside: boolean;
  readonly clean: boolean;
  readonly changedHit: number;
  readonly markHit: number;
  readonly outlineHit: number;
  readonly dist: number;
  readonly order: number;
}

function evaluateCandidate(
  placement: DecisionPlacement,
  left: number,
  top: number,
  box: BoxSize,
  bounds: { readonly minX: number; readonly maxX: number; readonly minY: number; readonly maxY: number },
  target: ScreenRect,
  obstacles: PlacementObstacles,
  order: number,
): ScoredCandidate {
  const rect: ScreenRect = { left, top, right: left + box.width, bottom: top + box.height };
  const inside = left >= bounds.minX && left <= bounds.maxX && top >= bounds.minY && top <= bounds.maxY;
  const changedHit = sumSegmentOverlap(obstacles.changedSegments, rect);
  const outlineHit = sumSegmentOverlap(obstacles.outlineSegments, rect);
  let markHit = 0;
  for (const mark of obstacles.upMarkRects) markHit += rectOverlapArea(rect, mark);
  const overlapsTarget = rectsOverlap(rect, target);
  const clean = inside && changedHit === 0 && markHit === 0 && !overlapsTarget;
  return { placement, left, top, inside, clean, changedHit, markHit, outlineHit, dist: distRectToRect(rect, target), order };
}

function nudgePastMarks(
  placement: 'bottom' | 'top' | 'right' | 'left',
  left: number,
  top: number,
  box: BoxSize,
  obstacles: PlacementObstacles,
): { readonly left: number; readonly top: number } | null {
  const rect: ScreenRect = { left, top, right: left + box.width, bottom: top + box.height };
  const hitMarks = obstacles.upMarkRects.filter((m) => rectsOverlap(rect, m));
  if (hitMarks.length === 0) return null;
  if (placement === 'top') return { left, top: Math.min(...hitMarks.map((m) => m.top)) - MARK_GAP - box.height };
  if (placement === 'bottom') return { left, top: Math.max(...hitMarks.map((m) => m.bottom)) + MARK_GAP };
  if (placement === 'left') return { left: Math.min(...hitMarks.map((m) => m.left)) - MARK_GAP - box.width, top };
  return { left: Math.max(...hitMarks.map((m) => m.right)) + MARK_GAP, top };
}

/** Hides the fewest lines first, then stays closest to the change. */
function compareClean(a: ScoredCandidate, b: ScoredCandidate): number {
  if (Math.abs(a.outlineHit - b.outlineHit) > 0.5) return a.outlineHit - b.outlineHit;
  if (Math.abs(a.dist - b.dist) > 0.5) return a.dist - b.dist;
  return a.order - b.order;
}

function compareFallback(a: ScoredCandidate, b: ScoredCandidate): number {
  if (Math.abs(a.changedHit - b.changedHit) > 0.5) return a.changedHit - b.changedHit;
  if (Math.abs(a.markHit - b.markHit) > 0.5) return a.markHit - b.markHit;
  if (Math.abs(a.outlineHit - b.outlineHit) > 0.5) return a.outlineHit - b.outlineHit;
  if (Math.abs(a.dist - b.dist) > 0.5) return a.dist - b.dist;
  return a.order - b.order;
}

export function placeDecisionBox(
  target: ScreenRect,
  box: BoxSize,
  canvas: BoxSize,
  safeBottomInset = 68,
  obstacles: PlacementObstacles = EMPTY_OBSTACLES,
  preferredPlacement: DecisionPlacement | null = null,
  anchorPieceRect: ScreenRect | null = null,
): DecisionBoxPosition {
  const bounds = {
    minX: MARGIN,
    maxX: Math.max(MARGIN, canvas.width - MARGIN - box.width),
    minY: MARGIN,
    maxY: Math.max(MARGIN, canvas.height - safeBottomInset - box.height),
  };
  const centerX = (target.left + target.right - box.width) / 2;
  const centerY = (target.top + target.bottom - box.height) / 2;

  if (!intersectsCanvas(target, canvas)) {
    return { left: clamp(centerX, bounds.minX, bounds.maxX), top: clamp(centerY, bounds.minY, bounds.maxY), placement: 'clamped' };
  }

  const pieceOuter = anchorPieceRect ?? target;
  const primarySpecs: readonly {
    readonly placement: 'bottom' | 'top' | 'right' | 'left';
    readonly left: number;
    readonly top: number;
    readonly outerLeft: number;
    readonly outerTop: number;
  }[] = [
    {
      placement: 'bottom',
      left: clamp(centerX, bounds.minX, bounds.maxX),
      top: target.bottom + GAP,
      outerLeft: clamp(centerX, bounds.minX, bounds.maxX),
      outerTop: pieceOuter.bottom + GAP,
    },
    {
      placement: 'top',
      left: clamp(centerX, bounds.minX, bounds.maxX),
      top: target.top - GAP - box.height,
      outerLeft: clamp(centerX, bounds.minX, bounds.maxX),
      outerTop: pieceOuter.top - GAP - box.height,
    },
    {
      placement: 'right',
      left: target.right + GAP,
      top: clamp(centerY, bounds.minY, bounds.maxY),
      outerLeft: pieceOuter.right + GAP,
      outerTop: clamp(centerY, bounds.minY, bounds.maxY),
    },
    {
      placement: 'left',
      left: target.left - GAP - box.width,
      top: clamp(centerY, bounds.minY, bounds.maxY),
      outerLeft: pieceOuter.left - GAP - box.width,
      outerTop: clamp(centerY, bounds.minY, bounds.maxY),
    },
  ];

  const primaryScored = primarySpecs.map((spec, idx) => {
    const tries: [number, number][] = [[spec.left, spec.top]];
    if (spec.outerLeft !== spec.left || spec.outerTop !== spec.top) {
      tries.push([spec.outerLeft, spec.outerTop]);
    }
    const candidates: ScoredCandidate[] = [];
    for (const [lx, ty] of tries) {
      const base = evaluateCandidate(spec.placement, lx, ty, box, bounds, target, obstacles, idx);
      candidates.push(base);
      const nudged = nudgePastMarks(spec.placement, lx, ty, box, obstacles);
      if (nudged) {
        candidates.push(evaluateCandidate(spec.placement, nudged.left, nudged.top, box, bounds, target, obstacles, idx));
      }
    }
    const clean = candidates.filter((c) => c.clean).sort((a, b) =>
      Math.abs(a.outlineHit - b.outlineHit) > 0.5 ? a.outlineHit - b.outlineHit : a.dist - b.dist,
    );
    return clean[0] ?? candidates[0]!;
  });

  const cleanOnes = primaryScored.filter((c) => c.clean).sort(compareClean);
  if (cleanOnes.length > 0) {
    const best = cleanOnes[0]!;
    const kept = preferredPlacement ? cleanOnes.find((c) => c.placement === preferredPlacement) : undefined;
    const picked = kept && kept.outlineHit <= best.outlineHit + OUTLINE_HYSTERESIS_PX ? kept : best;
    return { left: picked.left, top: picked.top, placement: picked.placement };
  }

  const clampedX = clamp(centerX, bounds.minX, bounds.maxX);
  const clampedY = clamp(centerY, bounds.minY, bounds.maxY);
  const fallbackCoords: readonly [number, number][] = [
    [clampedX, clamp(target.bottom + GAP, bounds.minY, bounds.maxY)],
    [clampedX, clamp(target.top - GAP - box.height, bounds.minY, bounds.maxY)],
    [clamp(target.right + GAP, bounds.minX, bounds.maxX), clampedY],
    [clamp(target.left - GAP - box.width, bounds.minX, bounds.maxX), clampedY],
    [clampedX, bounds.minY], [clampedX, bounds.maxY], [bounds.minX, clampedY], [bounds.maxX, clampedY],
    [bounds.minX, bounds.minY], [bounds.maxX, bounds.minY], [bounds.minX, bounds.maxY], [bounds.maxX, bounds.maxY],
  ];
  const bestFallback = fallbackCoords
    .map(([left, top], idx) => evaluateCandidate('clamped', left, top, box, bounds, target, obstacles, idx))
    .sort(compareFallback)[0]!;
  return { left: bestFallback.left, top: bestFallback.top, placement: 'clamped' };
}

/** Moves the viewport only when the changed area does not fit inside the visible view. */
export function revealChangedBounds(
  viewport: Viewport,
  bounds: Rect | null,
  width: number,
  height: number,
  minScale?: number,
): Viewport {
  if (!bounds || width <= REVEAL_MARGIN * 2 || height <= REVEAL_MARGIN + REVEAL_BOTTOM_MARGIN) {
    return viewport;
  }
  const rect = rectToScreen(bounds, viewport);
  const alreadyVisible =
    rect.left >= VISIBLE_MARGIN &&
    rect.top >= VISIBLE_MARGIN &&
    rect.right <= width - VISIBLE_MARGIN &&
    rect.bottom <= height - VISIBLE_BOTTOM_MARGIN;
  if (alreadyVisible) return viewport;

  const usableW = Math.max(1, width - REVEAL_MARGIN * 2);
  const usableH = Math.max(1, height - REVEAL_MARGIN - REVEAL_BOTTOM_MARGIN);
  const fitsAtCurrentScale = bounds.width * viewport.scale <= usableW && bounds.height * viewport.scale <= usableH;
  const scale = fitsAtCurrentScale
    ? viewport.scale
    : clampScale(
        Math.min(
          bounds.width > 0 ? usableW / bounds.width : viewport.scale,
          bounds.height > 0 ? usableH / bounds.height : viewport.scale,
        ),
        minScale,
      );
  const offsetX = REVEAL_MARGIN + (usableW - bounds.width * scale) / 2 - bounds.x * scale;
  const offsetY = REVEAL_MARGIN + (usableH - bounds.height * scale) / 2 - bounds.y * scale;
  return { scale, offsetX, offsetY };
}
