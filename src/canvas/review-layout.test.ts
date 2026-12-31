import { createNeckRaisePreview, createSampleSession } from './test-fixture';
import {
  computePatternDiffBounds,
  pickAnchorPieceBounds,
  placeDecisionBox,
  revealChangedBounds,
  type ScreenRect,
} from './review-layout';
import { DEFAULT_VIEWPORT, panViewport, zoomViewportAt } from './viewport';

const CANVAS = { width: 960, height: 750 };
const BOX = { width: 300, height: 42 };

function overlaps(a: ScreenRect, b: ScreenRect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

describe('review-layout pure positioning', () => {
  it('computes diff bounds per changed piece and union bounds from computePatternDiff', () => {
    const before = createSampleSession();
    const preview = createNeckRaisePreview(before);
    const result = computePatternDiffBounds(before.pattern, preview.after.pattern);

    expect(result.pieces.map((p) => p.pieceId).sort()).toEqual(['collar', 'front']);
    expect(result.unionSheetBounds).not.toBeNull();
    expect(result.unionSheetBounds!.x).toBeLessThanOrEqual(0.01);
    expect(result.unionSheetBounds!.x + result.unionSheetBounds!.width).toBeCloseTo(711.7, 0);
  });

  it('picks the largest-changed visible piece when multiple pieces change', () => {
    const pieces = [
      { pieceId: 'small', sheetBounds: { x: 100, y: 100, width: 40, height: 40 }, changeSize: 50 },
      { pieceId: 'big-visible', sheetBounds: { x: 300, y: 100, width: 120, height: 200 }, changeSize: 400 },
      { pieceId: 'huge-offscreen', sheetBounds: { x: 5000, y: 100, width: 500, height: 500 }, changeSize: 2000 },
    ];

    const picked = pickAnchorPieceBounds(pieces, DEFAULT_VIEWPORT, CANVAS);
    expect(picked?.pieceId).toBe('big-visible');

    // When every piece is off-screen, falls back to the largest-changed piece overall
    const pannedFar = panViewport(DEFAULT_VIEWPORT, -2000, 0);
    const fallback = pickAnchorPieceBounds(
      pieces.slice(0, 2),
      pannedFar,
      CANVAS,
    );
    expect(fallback?.pieceId).toBe('big-visible');
  });

  it('chooses bottom, then top, then right, then left without covering the changed lines', () => {
    // 1. Centered target -> prefers bottom
    const centerTarget: ScreenRect = { left: 380, top: 280, right: 540, bottom: 380 };
    const bottom = placeDecisionBox(centerTarget, BOX, CANVAS);
    expect(bottom.placement).toBe('bottom');
    expect(bottom.top).toBeGreaterThan(centerTarget.bottom);
    expect(overlaps(centerTarget, { left: bottom.left, top: bottom.top, right: bottom.left + BOX.width, bottom: bottom.top + BOX.height })).toBe(false);

    // 2. Target near bottom dock -> falls back to top
    const nearBottom: ScreenRect = { left: 380, top: 560, right: 540, bottom: 680 };
    const top = placeDecisionBox(nearBottom, BOX, CANVAS);
    expect(top.placement).toBe('top');
    expect(top.top + BOX.height).toBeLessThan(nearBottom.top);
    expect(overlaps(nearBottom, { left: top.left, top: top.top, right: top.left + BOX.width, bottom: top.top + BOX.height })).toBe(false);

    // 3. Target spans full height on left side -> neither bottom nor top fits -> picks right
    const tallLeft: ScreenRect = { left: 40, top: 20, right: 200, bottom: 670 };
    const right = placeDecisionBox(tallLeft, BOX, CANVAS);
    expect(right.placement).toBe('right');
    expect(right.left).toBeGreaterThan(tallLeft.right);
    expect(overlaps(tallLeft, { left: right.left, top: right.top, right: right.left + BOX.width, bottom: right.top + BOX.height })).toBe(false);

    // 4. Target spans full height on right side -> bottom, top, right do not fit -> picks left
    const tallRight: ScreenRect = { left: 720, top: 20, right: 920, bottom: 670 };
    const left = placeDecisionBox(tallRight, BOX, CANVAS);
    expect(left.placement).toBe('left');
    expect(left.left + BOX.width).toBeLessThan(tallRight.left);
    expect(overlaps(tallRight, { left: left.left, top: left.top, right: left.left + BOX.width, bottom: left.top + BOX.height })).toBe(false);
  });

  it('stays inside canvas margins when the changed area is off-screen or covers the entire view', () => {
    const offRight: ScreenRect = { left: 1500, top: 300, right: 1700, bottom: 400 };
    const clampedRight = placeDecisionBox(offRight, BOX, CANVAS);
    expect(clampedRight.placement).toBe('clamped');
    expect(clampedRight.left + BOX.width).toBeLessThanOrEqual(CANVAS.width - 12);
    expect(clampedRight.left).toBeGreaterThanOrEqual(12);
    expect(clampedRight.top).toBeGreaterThanOrEqual(12);

    const offTop: ScreenRect = { left: 400, top: -400, right: 500, bottom: -200 };
    const clampedTop = placeDecisionBox(offTop, BOX, CANVAS);
    expect(clampedTop.placement).toBe('clamped');
    expect(clampedTop.top).toBe(12);
    expect(clampedTop.left).toBeGreaterThanOrEqual(12);
    expect(clampedTop.left + BOX.width).toBeLessThanOrEqual(CANVAS.width - 12);
  });

  it('does not move the viewport when changed bounds are already visible, and pans or fits when outside view', () => {
    const visibleBounds = { x: 100, y: 100, width: 200, height: 200 };
    expect(revealChangedBounds(DEFAULT_VIEWPORT, visibleBounds, CANVAS.width, CANVAS.height)).toBe(DEFAULT_VIEWPORT);

    // Panned away so changed bounds are off-screen -> pans without changing scale
    const pannedAway = panViewport(DEFAULT_VIEWPORT, -1500, 0);
    const revealedPan = revealChangedBounds(pannedAway, visibleBounds, CANVAS.width, CANVAS.height);
    expect(revealedPan.scale).toBeCloseTo(pannedAway.scale, 6);
    expect(revealedPan.offsetX).not.toBeCloseTo(pannedAway.offsetX, 1);

    // Heavily zoomed in so changed bounds are larger than viewport -> zooms out to fit
    const zoomedIn = zoomViewportAt(DEFAULT_VIEWPORT, { x: 100, y: 100 }, 8);
    const revealedFit = revealChangedBounds(zoomedIn, { x: 0, y: 0, width: 800, height: 700 }, CANVAS.width, CANVAS.height);
    expect(revealedFit.scale).toBeLessThan(zoomedIn.scale);
  });
});
