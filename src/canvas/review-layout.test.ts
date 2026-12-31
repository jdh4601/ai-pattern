import { patternEngine } from '../core';
import { templateText } from '../core/testing-templates';
import type { Adjustment } from '../shared/pattern';
import { createNeckRaisePreview, createSampleSession } from './test-fixture';
import {
  buildPlacementObstacles,
  computePatternDiffBounds,
  pickAnchorPieceBounds,
  placeDecisionBox,
  rectToScreen,
  revealChangedBounds,
  type PlacementObstacles,
  type ScreenRect,
} from './review-layout';
import { computeSolutionView } from './solution-view';
import { DEFAULT_VIEWPORT, computePatternBounds, fitPatternViewport, panViewport, zoomViewportAt } from './viewport';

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

  it('prefers visible focusPieceIds over a longer secondary changed piece and falls back when off-screen', () => {
    const before = createSampleSession();
    const preview = createNeckRaisePreview(before);
    const { pieces } = computePatternDiffBounds(before.pattern, preview.after.pattern);
    const { focusPieceIds } = computeSolutionView(preview);

    // Even though collar has a longer changed line than front neck, focusPieceIds picks 'front'
    expect(focusPieceIds).toEqual(['front']);
    const picked = pickAnchorPieceBounds(pieces, DEFAULT_VIEWPORT, CANVAS, focusPieceIds);
    expect(picked?.pieceId).toBe('front');

    // When 'front' is panned completely off-screen to the left, falls back to visible 'collar'
    const pannedLeft = panViewport(DEFAULT_VIEWPORT, -500, 0);
    const fallback = pickAnchorPieceBounds(pieces, pannedLeft, CANVAS, focusPieceIds);
    expect(fallback?.pieceId).toBe('collar');
  });

  it('ignores grainline and notches in diff bounds when outline/internal/seam changed, and uses them only when nothing else changed', () => {
    const before = createSampleSession();
    const baseFront = before.pattern.pieces.find((p) => p.id === 'front')!;
    // Move neck (top y=40..80) AND shift grainline near bottom (y=600..700)
    const afterBoth = {
      ...before.pattern,
      pieces: before.pattern.pieces.map((p) =>
        p.id !== 'front'
          ? p
          : {
              ...p,
              outline: p.outline.map((pt, idx) => (idx === 0 ? { x: pt.x, y: pt.y - 5 } : pt)),
              grainline: [{ x: 100, y: 600 }, { x: 100, y: 700 }] as const,
            },
      ),
    };
    const diffWithOutline = computePatternDiffBounds(before.pattern, afterBoth);
    const frontDiff = diffWithOutline.pieces.find((p) => p.pieceId === 'front')!;
    // Bounds must stay near top neck (y < 200), NOT stretched down to grainline at y=700
    expect(frontDiff.sheetBounds.y + frontDiff.sheetBounds.height).toBeLessThan(200);

    // When ONLY grainline changes, bounds come from grainline
    const afterGrainOnly = {
      ...before.pattern,
      pieces: before.pattern.pieces.map((p) =>
        p.id !== 'front'
          ? p
          : {
              ...p,
              outline: baseFront.outline,
              grainline: [{ x: 100, y: 600 }, { x: 100, y: 700 }] as const,
            },
      ),
    };
    const diffGrainOnly = computePatternDiffBounds(before.pattern, afterGrainOnly);
    const frontGrainDiff = diffGrainOnly.pieces.find((p) => p.pieceId === 'front')!;
    expect(frontGrainDiff.sheetBounds.height).toBeCloseTo(100, 1);
  });

  it('picks the clean side with least outline overlap, avoids UpMarks, keeps sticky placement on small pan, and avoids center fallback', () => {
    const target: ScreenRect = { left: 300, top: 250, right: 440, bottom: 320 };
    // Put dense piece outlines directly below target, nothing above -> must pick 'top' over 'bottom'
    const obstacles: PlacementObstacles = {
      changedSegments: [],
      outlineSegments: [
        [{ x: 250, y: 340 }, { x: 500, y: 340 }],
        [{ x: 250, y: 355 }, { x: 500, y: 355 }],
      ],
      upMarkRects: [],
    };
    const chosen = placeDecisionBox(target, BOX, CANVAS, 68, obstacles);
    expect(chosen.placement).toBe('top');

    // Add an UpMark right above target -> must NOT overlap the UpMark
    const upMark: ScreenRect = { left: 340, top: 215, right: 400, bottom: 235 };
    const withMark = placeDecisionBox(target, BOX, CANVAS, 68, {
      ...obstacles,
      upMarkRects: [upMark],
    });
    const boxRect: ScreenRect = {
      left: withMark.left,
      top: withMark.top,
      right: withMark.left + BOX.width,
      bottom: withMark.top + BOX.height,
    };
    expect(overlaps(boxRect, upMark)).toBe(false);

    // Sticky placement: if previous placement 'right' is still clean with 0 outline hit, keep 'right' on small move
    const sticky = placeDecisionBox(target, BOX, CANVAS, 68, {
      changedSegments: [],
      outlineSegments: [],
      upMarkRects: [],
    }, 'right');
    expect(sticky.placement).toBe('right');

    // Huge target where all 4 normal sides go out of bounds -> must NOT sit dead center on changed lines
    const hugeTarget: ScreenRect = { left: 100, top: 40, right: 860, bottom: 660 };
    const centerLine: PlacementObstacles = {
      changedSegments: [[{ x: 300, y: 350 }, { x: 660, y: 350 }]],
      outlineSegments: [],
      upMarkRects: [],
    };
    const fallback = placeDecisionBox(hugeTarget, BOX, CANVAS, 68, centerLine);
    const fbRect: ScreenRect = {
      left: fallback.left,
      top: fallback.top,
      right: fallback.left + BOX.width,
      bottom: fallback.top + BOX.height,
    };
    // Must not overlap the center changed line at y=350
    expect(fbRect.bottom <= 350 || fbRect.top >= 350).toBe(true);
  });

  it('stays next to the change instead of the far side of a tall piece when a neighbour is beside it', () => {
    const shoulder: ScreenRect = { left: 300, top: 200, right: 440, bottom: 260 };
    const piece: ScreenRect = { left: 280, top: 200, right: 460, bottom: 560 };
    const hem: PlacementObstacles = {
      changedSegments: [],
      outlineSegments: [[{ x: 280, y: 230 }, { x: 280, y: 560 }], [{ x: 280, y: 560 }, { x: 460, y: 560 }], [{ x: 480, y: 230 }, { x: 700, y: 230 }]],
      upMarkRects: [{ left: 340, top: 170, right: 400, bottom: 190 }],
    };
    const pos = placeDecisionBox(shoulder, BOX, CANVAS, 68, hem, null, piece);
    expect(pos.placement).toBe('top');
    expect(shoulder.top - (pos.top + BOX.height)).toBeLessThanOrEqual(40);
  });

  it('places the decision box cleanly on real public templates (SS17 & GMX) across adjustment types at 1440x900 and 1280x800', () => {
    const cases: readonly { readonly file: string; readonly label: string; readonly adjustment: Adjustment }[] = [
      {
        file: 'SS17_M_POLO_REG_ASTM.DXF',
        label: 'SS17 shoulder',
        adjustment: { kind: 'change-shoulder-slope', mm: 10, pieceNames: ['SS17_M POLO REG FR', 'SS17_M POLO REG BK'] },
      },
      {
        file: 'SS17_M_POLO_REG_ASTM.DXF',
        label: 'SS17 sleeve length',
        adjustment: { kind: 'change-length', mm: -20, pieceNames: ['SS17_M POLO REG SL1'] },
      },
      {
        file: 'SS17_M_POLO_REG_ASTM.DXF',
        label: 'SS17 armhole',
        adjustment: { kind: 'change-armhole', basis: 'depth', mm: -10 },
      },
      {
        file: 'GMX1016S18_AAMA.DXF',
        label: 'GMX body width',
        adjustment: {
          kind: 'change-width',
          part: 'body',
          basis: 'girth',
          mm: 20,
          pieces: [
            { pieceName: 'GMX1016S18FR', copies: 1 },
            { pieceName: 'GMX1016S18BK', copies: 1 },
          ],
        },
      },
      {
        file: 'GMX1016S18_AAMA.DXF',
        label: 'GMX compound',
        adjustment: {
          kind: 'compound',
          steps: [
            { kind: 'change-length', mm: -20, pieceNames: ['GMX1016S18FR', 'GMX1016S18BK'] },
            { kind: 'change-length', mm: -15, pieceNames: ['GMX1016S18SS', 'GMX1016S18SS1'] },
          ],
        },
      },
    ];

    const canvases = [
      { width: 982, height: 800 }, // 1440x900 window
      { width: 822, height: 700 }, // 1280x800 window
    ];

    for (const c of cases) {
      const opened = patternEngine.open(templateText(c.file));
      expect(opened.ok).toBe(true);
      if (!opened.ok) continue;
      const preview = patternEngine.preview(opened.value, c.adjustment);
      expect(preview.ok).toBe(true);
      if (!preview.ok) continue;

      const diffBounds = computePatternDiffBounds(opened.value.pattern, preview.value.after.pattern);
      const { focusPieceIds } = computeSolutionView(preview.value);

      for (const canvas of canvases) {
        const vp = fitPatternViewport(opened.value.pattern, canvas.width, canvas.height);
        const anchor = pickAnchorPieceBounds(diffBounds.pieces, vp, canvas, focusPieceIds);
        expect(anchor).not.toBeNull();
        const anchorPiece = opened.value.pattern.pieces.find((p) => p.id === anchor!.pieceId);
        const anchorPieceBounds = anchorPiece ? computePatternBounds({ ...opened.value.pattern, pieces: [anchorPiece] }) : null;
        const anchorPieceRect = anchorPieceBounds ? rectToScreen(anchorPieceBounds, vp) : null;
        const obstacles = buildPlacementObstacles(opened.value.pattern, preview.value.after.pattern, vp);
        const pos = placeDecisionBox(rectToScreen(anchor!.sheetBounds, vp), BOX, canvas, 68, obstacles, null, anchorPieceRect);
        const boxRect: ScreenRect = {
          left: pos.left,
          top: pos.top,
          right: pos.left + BOX.width,
          bottom: pos.top + BOX.height,
        };
        expect(boxRect.left).toBeGreaterThanOrEqual(12);
        expect(boxRect.right).toBeLessThanOrEqual(canvas.width - 12);
        expect(boxRect.top).toBeGreaterThanOrEqual(12);
        expect(boxRect.bottom).toBeLessThanOrEqual(canvas.height - 68);
        for (const mark of obstacles.upMarkRects) {
          expect(overlaps(boxRect, mark)).toBe(false);
        }
      }
    }
  });
});
