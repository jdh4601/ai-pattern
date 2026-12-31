import type { Pattern, PatternPiece, PiecePlacement, Point, Rect } from '../shared/pattern';

export const DEFAULT_PX_PER_CM = 10.8;
export const DEFAULT_SCALE = DEFAULT_PX_PER_CM / 10; // 1.08 px per sheet mm
export const DEFAULT_OFFSET_X = 82.8;
export const DEFAULT_OFFSET_Y = 36;
export const MIN_SCALE = 0.15;
export const ABS_MIN_SCALE = 0.001;
export const MAX_SCALE = 20;
/** Extra bottom margin reserved for the bottom zoom/review bars so fitted hems stay visible above them. */
export const BOTTOM_BAR_INSET = 48;
/**
 * 100% is 1 CSS px per 1 sheet mm (10 px per 1 cm on the ruler).
 * Using a fixed physical ratio keeps the same garment length at the same percentage
 * regardless of window size or which pattern is open, and puts full-garment drafting
 * in a readable 40%-200% range (15% min to 2000% max).
 */
export const SCALE_AT_100_PERCENT = 1;
export const ZOOM_STEP_FACTOR = 1.25;
const SCALE_EPS = 1e-6;

const PRIMARY_ROLES = new Set(['front', 'back', 'collar']);

export interface Viewport {
  /** Pixels per sheet millimetre. */
  readonly scale: number;
  /** Screen X (px) where sheet X = 0 appears. */
  readonly offsetX: number;
  /** Screen Y (px) where sheet Y = 0 appears. */
  readonly offsetY: number;
}

export const DEFAULT_VIEWPORT: Viewport = {
  scale: DEFAULT_SCALE,
  offsetX: DEFAULT_OFFSET_X,
  offsetY: DEFAULT_OFFSET_Y,
};

export interface WheelInput {
  readonly deltaX: number;
  readonly deltaY: number;
  readonly wheelDeltaY?: number;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
}

export interface RulerTick {
  readonly cm: number;
  readonly positionPx: number;
  readonly major: boolean;
  readonly label: string | null;
}

export type Matrix = PiecePlacement['matrix'];

export const IDENTITY_MATRIX: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

export function applyPlacement(point: Point, matrix: Matrix): Point {
  return {
    x: matrix.a * point.x + matrix.c * point.y + matrix.e,
    y: matrix.b * point.x + matrix.d * point.y + matrix.f,
  };
}

export function placementMatrixString(matrix: Matrix): string {
  return `matrix(${matrix.a} ${matrix.b} ${matrix.c} ${matrix.d} ${matrix.e} ${matrix.f})`;
}

export function piecePlacementMap(pattern: Pattern): ReadonlyMap<string, Matrix> {
  return new Map(pattern.placements.map((p) => [p.pieceId, p.matrix]));
}

export function sheetToScreen(point: Point, viewport: Viewport): Point {
  return {
    x: point.x * viewport.scale + viewport.offsetX,
    y: point.y * viewport.scale + viewport.offsetY,
  };
}

export function screenToSheet(point: Point, viewport: Viewport): Point {
  return {
    x: (point.x - viewport.offsetX) / viewport.scale,
    y: (point.y - viewport.offsetY) / viewport.scale,
  };
}

export function clampScale(scale: number, minScale = MIN_SCALE): number {
  return Math.min(MAX_SCALE, Math.max(minScale, scale));
}

export function zoomViewportAt(
  viewport: Viewport,
  screenPoint: Point,
  factor: number,
  minScale = MIN_SCALE,
): Viewport {
  const nextScale = clampScale(viewport.scale * factor, minScale);
  const ratio = nextScale / viewport.scale;
  return {
    scale: nextScale,
    offsetX: screenPoint.x - (screenPoint.x - viewport.offsetX) * ratio,
    offsetY: screenPoint.y - (screenPoint.y - viewport.offsetY) * ratio,
  };
}

export function zoomViewportAtCenter(
  viewport: Viewport,
  width: number,
  height: number,
  factor: number,
  minScale = MIN_SCALE,
): Viewport {
  return zoomViewportAt(viewport, { x: width / 2, y: height / 2 }, factor, minScale);
}

export function formatZoomPercent(scale: number): string {
  const percent = (scale / SCALE_AT_100_PERCENT) * 100;
  return percent < 1 ? `${percent.toFixed(1)}%` : `${Math.round(percent)}%`;
}

export function isAtMinScale(scale: number, minScale = MIN_SCALE): boolean {
  return scale <= minScale + SCALE_EPS;
}

export function isAtMaxScale(scale: number): boolean {
  return scale >= MAX_SCALE - SCALE_EPS;
}

export function panViewport(viewport: Viewport, dx: number, dy: number): Viewport {
  return {
    scale: viewport.scale,
    offsetX: viewport.offsetX + dx,
    offsetY: viewport.offsetY + dy,
  };
}

export function isMouseWheelZoom(wheel: WheelInput): boolean {
  return (
    wheel.deltaX === 0 &&
    wheel.deltaY !== 0 &&
    typeof wheel.wheelDeltaY === 'number' &&
    wheel.wheelDeltaY !== 0 &&
    wheel.wheelDeltaY % 120 === 0 &&
    wheel.wheelDeltaY !== wheel.deltaY * -3
  );
}

export function applyWheelToViewport(
  viewport: Viewport,
  wheel: WheelInput,
  pointer: Point,
  minScale = MIN_SCALE,
): Viewport {
  if (wheel.ctrlKey) {
    return zoomViewportAt(viewport, pointer, Math.exp(-wheel.deltaY * 0.01), minScale);
  }
  if (wheel.metaKey) {
    return zoomViewportAt(viewport, pointer, Math.exp(-wheel.deltaY * 0.004), minScale);
  }
  if (!wheel.shiftKey && isMouseWheelZoom(wheel)) {
    return zoomViewportAt(viewport, pointer, Math.exp(-wheel.deltaY * 0.0025), minScale);
  }
  if (wheel.deltaX !== 0 || wheel.deltaY !== 0) {
    return panViewport(viewport, -wheel.deltaX, -wheel.deltaY);
  }
  return viewport;
}

function boundsForPieces(pieces: readonly PatternPiece[], matrices: ReadonlyMap<string, Matrix>): Rect | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const piece of pieces) {
    const matrix = matrices.get(piece.id) ?? IDENTITY_MATRIX;
    for (const raw of piece.outline) {
      const p = applyPlacement(raw, matrix);
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }

  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function computePatternBounds(pattern: Pattern): Rect | null {
  return boundsForPieces(pattern.pieces, piecePlacementMap(pattern));
}

export function computePrimaryPatternBounds(pattern: Pattern): Rect | null {
  const primary = pattern.pieces.filter((p) => p.role !== null && PRIMARY_ROLES.has(p.role));
  const targets = primary.length > 0 ? primary : pattern.pieces;
  return boundsForPieces(targets, piecePlacementMap(pattern));
}

function screenRect(bounds: Rect, viewport: Viewport) {
  const topLeft = sheetToScreen({ x: bounds.x, y: bounds.y }, viewport);
  const bottomRight = sheetToScreen({ x: bounds.x + bounds.width, y: bounds.y + bounds.height }, viewport);
  return { left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y };
}

function boundsFitsInViewport(bounds: Rect, viewport: Viewport, width: number, height: number): boolean {
  const rect = screenRect(bounds, viewport);
  return rect.left >= 0 && rect.top >= 0 && rect.right <= width && rect.bottom <= height;
}

function boundsIntersectsViewport(bounds: Rect, viewport: Viewport, width: number, height: number): boolean {
  const rect = screenRect(bounds, viewport);
  return rect.right > 0 && rect.left < width && rect.bottom > 0 && rect.top < height;
}

export function shouldFitAfterApply(
  beforePattern: Pattern,
  afterPattern: Pattern,
  viewport: Viewport,
  width: number,
  height: number,
): boolean {
  if (width <= 0 || height <= 0) return false;
  const afterBounds = computePatternBounds(afterPattern);
  if (!afterBounds) return false;
  if (!boundsIntersectsViewport(afterBounds, viewport, width, height)) return true;
  const beforeBounds = computePatternBounds(beforePattern);
  if (
    beforeBounds &&
    boundsFitsInViewport(beforeBounds, viewport, width, height) &&
    !boundsFitsInViewport(afterBounds, viewport, width, height)
  ) {
    return true;
  }
  return false;
}

export function effectiveMinScale(
  pattern: Pattern,
  width: number,
  height: number,
  padding = 40,
  bottomExtra = BOTTOM_BAR_INSET,
): number {
  const bounds = computePatternBounds(pattern);
  const bottomPadding = padding + bottomExtra;
  if (!bounds || width <= padding * 2 || height <= padding + bottomPadding) return MIN_SCALE;
  const usableW = Math.max(1, width - padding * 2);
  const usableH = Math.max(1, height - padding - bottomPadding);
  const scaleW = bounds.width > 0 ? usableW / bounds.width : MIN_SCALE;
  const scaleH = bounds.height > 0 ? usableH / bounds.height : MIN_SCALE;
  return Math.min(MIN_SCALE, Math.max(ABS_MIN_SCALE, Math.min(scaleW, scaleH)));
}

export function fitPatternViewport(
  pattern: Pattern,
  width: number,
  height: number,
  padding = 40,
  bottomExtra = BOTTOM_BAR_INSET,
): Viewport {
  const bounds = computePatternBounds(pattern);
  const bottomPadding = padding + bottomExtra;
  if (!bounds || width <= padding * 2 || height <= padding + bottomPadding) return DEFAULT_VIEWPORT;
  const usableW = Math.max(1, width - padding * 2);
  const usableH = Math.max(1, height - padding - bottomPadding);
  const scaleW = bounds.width > 0 ? usableW / bounds.width : DEFAULT_SCALE;
  const scaleH = bounds.height > 0 ? usableH / bounds.height : DEFAULT_SCALE;
  const minScale = effectiveMinScale(pattern, width, height, padding, bottomExtra);
  const scale = clampScale(Math.min(scaleW, scaleH), minScale);
  const offsetX = padding + (usableW - bounds.width * scale) / 2 - bounds.x * scale;
  const offsetY = padding + (usableH - bounds.height * scale) / 2 - bounds.y * scale;
  return { scale, offsetX, offsetY };
}

/** Ruler steps in cm, finest first. The first one whose labels stand far enough apart is used. */
const RULER_STEPS = [
  { minor: 1, major: 5 }, { minor: 1, major: 10 }, { minor: 5, major: 25 }, { minor: 10, major: 50 },
  { minor: 20, major: 100 }, { minor: 50, major: 250 }, { minor: 100, major: 500 }, { minor: 200, major: 1000 },
  { minor: 500, major: 2500 }, { minor: 1000, major: 5000 },
] as const;
const MIN_LABEL_GAP_PX = 35;

export function computeRulerTicks(
  lengthPx: number,
  offsetPx: number,
  scalePxPerMm: number,
): readonly RulerTick[] {
  const pxPerCm = scalePxPerMm * 10;
  if (lengthPx <= 0 || pxPerCm <= 0) return [];

  const { minor: minorStepCm, major: majorStepCm } =
    RULER_STEPS.find(({ major }) => major * pxPerCm >= MIN_LABEL_GAP_PX) ?? RULER_STEPS[RULER_STEPS.length - 1]!;
  const startCm = Math.floor(-offsetPx / pxPerCm / minorStepCm) * minorStepCm;
  const endCm = Math.ceil((lengthPx - offsetPx) / pxPerCm / minorStepCm) * minorStepCm;
  const ticks: RulerTick[] = [];

  for (let cm = startCm; cm <= endCm; cm += minorStepCm) {
    const positionPx = offsetPx + cm * pxPerCm;
    if (positionPx < -20 || positionPx > lengthPx + 20) continue;
    const major = cm % majorStepCm === 0;
    ticks.push({ cm, positionPx, major, label: major ? String(cm) : null });
  }
  return ticks;
}
