import type { Pattern, Point, Rect } from '../shared/pattern';
import { distanceBetween } from './geometry';
import { alignedAfterMatrix, computePatternDiff, type PieceDiff } from './preview-diff';
import { applyPlacement, clampScale, sheetToScreen, type Matrix, type Viewport } from './viewport';

export interface ScreenRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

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
const MARGIN = 12;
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

  includePolylines(diff.outlinePaths, true);
  includePolylines(diff.beforeOutlinePaths, false);
  includePolylines(diff.internalPaths, true);
  includePolylines(diff.beforeInternalPaths, false);
  includePolylines(diff.seamPaths, true);
  if (diff.grainline) {
    includePoint(diff.grainline[0]);
    includePoint(diff.grainline[1]);
    changeSize += polylineLength(diff.grainline, matrix);
  }
  for (const notch of diff.notches) {
    includePoint(notch.point);
    changeSize += 1;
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

export function pickAnchorPieceBounds(
  pieces: readonly PieceDiffBounds[],
  viewport: Viewport,
  canvas: BoxSize,
): PieceDiffBounds | null {
  if (pieces.length === 0) return null;
  const visible = pieces.filter((piece) => intersectsCanvas(rectToScreen(piece.sheetBounds, viewport), canvas));
  const pool = visible.length > 0 ? visible : pieces;
  return pool.reduce((best, current) => (current.changeSize > best.changeSize ? current : best));
}

function rectsOverlap(a: ScreenRect, b: ScreenRect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function clamp(value: number, min: number, max: number): number {
  return max < min ? min : Math.max(min, Math.min(max, value));
}

export function placeDecisionBox(
  target: ScreenRect,
  box: BoxSize,
  canvas: BoxSize,
  safeBottomInset = 68,
): DecisionBoxPosition {
  const minX = MARGIN;
  const maxX = Math.max(minX, canvas.width - MARGIN - box.width);
  const minY = MARGIN;
  const maxY = Math.max(minY, canvas.height - safeBottomInset - box.height);
  const centerX = (target.left + target.right - box.width) / 2;
  const centerY = (target.top + target.bottom - box.height) / 2;

  if (!intersectsCanvas(target, canvas)) {
    return { left: clamp(centerX, minX, maxX), top: clamp(centerY, minY, maxY), placement: 'clamped' };
  }

  const candidates: readonly { readonly placement: DecisionPlacement; readonly left: number; readonly top: number }[] = [
    { placement: 'bottom', left: clamp(centerX, minX, maxX), top: target.bottom + GAP },
    { placement: 'top', left: clamp(centerX, minX, maxX), top: target.top - GAP - box.height },
    { placement: 'right', left: target.right + GAP, top: clamp(centerY, minY, maxY) },
    { placement: 'left', left: target.left - GAP - box.width, top: clamp(centerY, minY, maxY) },
  ];

  for (const c of candidates) {
    const inside = c.left >= minX && c.left <= maxX && c.top >= minY && c.top <= maxY;
    const candidateRect: ScreenRect = { left: c.left, top: c.top, right: c.left + box.width, bottom: c.top + box.height };
    if (inside && !rectsOverlap(candidateRect, target)) {
      return c;
    }
  }

  return { left: clamp(centerX, minX, maxX), top: clamp(centerY, minY, maxY), placement: 'clamped' };
}

/** Moves the viewport only when the changed area does not fit inside the visible view. */
export function revealChangedBounds(
  viewport: Viewport,
  bounds: Rect | null,
  width: number,
  height: number,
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
      );
  const offsetX = REVEAL_MARGIN + (usableW - bounds.width * scale) / 2 - bounds.x * scale;
  const offsetY = REVEAL_MARGIN + (usableH - bounds.height * scale) / 2 - bounds.y * scale;
  return { scale, offsetX, offsetY };
}
