import {
  DEFAULT_OFFSET_X,
  DEFAULT_OFFSET_Y,
  DEFAULT_PX_PER_CM,
  DEFAULT_SCALE,
  DEFAULT_VIEWPORT,
  MAX_SCALE,
  MIN_SCALE,
  SCALE_AT_100_PERCENT,
  ZOOM_STEP_FACTOR,
  applyPlacement,
  applyWheelToViewport,
  computePatternBounds,
  computePrimaryPatternBounds,
  computeRulerTicks,
  effectiveMinScale,
  fitPatternViewport,
  formatZoomPercent,
  isAtMaxScale,
  isAtMinScale,
  isMouseWheelZoom,
  panViewport,
  screenToSheet,
  sheetToScreen,
  shouldFitAfterApply,
  zoomViewportAt,
  zoomViewportAtCenter,
} from './viewport';
import { createSampleSession } from './test-fixture';

describe('viewport math', () => {
  it('uses default 10.8px/cm scale and (82.8, 36) origin', () => {
    expect(DEFAULT_PX_PER_CM).toBeCloseTo(10.8);
    expect(DEFAULT_SCALE).toBeCloseTo(1.08);
    expect(DEFAULT_OFFSET_X).toBeCloseTo(82.8);
    expect(DEFAULT_OFFSET_Y).toBeCloseTo(36);
    expect(sheetToScreen({ x: 0, y: 0 }, DEFAULT_VIEWPORT)).toEqual({ x: 82.8, y: 36 });
    expect(sheetToScreen({ x: 100, y: 50 }, DEFAULT_VIEWPORT)).toEqual({
      x: 82.8 + 108,
      y: 36 + 54,
    });
  });

  it('round-trips sheet and screen coordinates', () => {
    const vp = { scale: 2.5, offsetX: 120, offsetY: -45 };
    const sheet = { x: 134.5, y: 278.25 };
    const screen = sheetToScreen(sheet, vp);
    const back = screenToSheet(screen, vp);
    expect(back.x).toBeCloseTo(sheet.x, 6);
    expect(back.y).toBeCloseTo(sheet.y, 6);
  });

  it('applies placement affine matrix x\' = a*x + c*y + e, y\' = b*x + d*y + f', () => {
    const p = applyPlacement({ x: 10, y: 20 }, { a: 0, b: 1, c: -1, d: 0, e: 100, f: 50 });
    expect(p).toEqual({ x: 80, y: 60 });
  });

  it('zooms around the cursor point without drifting the sheet point under cursor', () => {
    const cursor = { x: 300, y: 240 };
    const beforeSheet = screenToSheet(cursor, DEFAULT_VIEWPORT);
    const zoomed = zoomViewportAt(DEFAULT_VIEWPORT, cursor, 1.5);
    expect(zoomed.scale).toBeCloseTo(DEFAULT_SCALE * 1.5, 6);
    const afterSheet = screenToSheet(cursor, zoomed);
    expect(afterSheet.x).toBeCloseTo(beforeSheet.x, 6);
    expect(afterSheet.y).toBeCloseTo(beforeSheet.y, 6);
  });

  it('clamps zoom scale between MIN_SCALE and MAX_SCALE', () => {
    const huge = zoomViewportAt(DEFAULT_VIEWPORT, { x: 100, y: 100 }, 1000);
    expect(huge.scale).toBe(MAX_SCALE);
    const tiny = zoomViewportAt(DEFAULT_VIEWPORT, { x: 100, y: 100 }, 0.0001);
    expect(tiny.scale).toBe(MIN_SCALE);
  });

  it('pans viewport offsets directly', () => {
    const panned = panViewport(DEFAULT_VIEWPORT, 25, -40);
    expect(panned).toEqual({
      scale: DEFAULT_SCALE,
      offsetX: DEFAULT_OFFSET_X + 25,
      offsetY: DEFAULT_OFFSET_Y - 40,
    });
  });

  it('zooms on pinch (ctrlKey), Cmd+scroll (metaKey), and mouse wheel (deltaX=0, wheelDeltaY multiple of 120), while trackpad scroll pans in all directions', () => {
    const pointer = { x: 400, y: 300 };

    // Mouse wheel: deltaX=0 and wheelDeltaY is a multiple of 120 -> zooms
    expect(
      isMouseWheelZoom({ deltaX: 0, deltaY: -100, wheelDeltaY: 120, ctrlKey: false, metaKey: false, shiftKey: false }),
    ).toBe(true);
    const mouseWheelIn = applyWheelToViewport(
      DEFAULT_VIEWPORT,
      { deltaX: 0, deltaY: -100, wheelDeltaY: 120, ctrlKey: false, metaKey: false, shiftKey: false },
      pointer,
    );
    expect(mouseWheelIn.scale).toBeGreaterThan(DEFAULT_VIEWPORT.scale);

    // Pinch (ctrlKey) -> zooms
    const pinchOut = applyWheelToViewport(
      DEFAULT_VIEWPORT,
      { deltaX: 0, deltaY: 20, wheelDeltaY: -60, ctrlKey: true, metaKey: false, shiftKey: false },
      pointer,
    );
    expect(pinchOut.scale).toBeLessThan(DEFAULT_VIEWPORT.scale);

    // Cmd + scroll (metaKey) -> zooms
    const cmdScrollIn = applyWheelToViewport(
      DEFAULT_VIEWPORT,
      { deltaX: 0, deltaY: -24, wheelDeltaY: 72, ctrlKey: false, metaKey: true, shiftKey: false },
      pointer,
    );
    expect(cmdScrollIn.scale).toBeGreaterThan(DEFAULT_VIEWPORT.scale);

    // Trackpad pure vertical scroll (deltaX=0, wheelDeltaY NOT a multiple of 120) -> pans!
    const trackpadVertical = applyWheelToViewport(
      DEFAULT_VIEWPORT,
      { deltaX: 0, deltaY: 18, wheelDeltaY: -54, ctrlKey: false, metaKey: false, shiftKey: false },
      pointer,
    );
    expect(trackpadVertical.scale).toBe(DEFAULT_VIEWPORT.scale);
    expect(trackpadVertical.offsetX).toBeCloseTo(DEFAULT_OFFSET_X);
    expect(trackpadVertical.offsetY).toBeCloseTo(DEFAULT_OFFSET_Y - 18);

    // Mac trackpad vertical scroll where wheelDeltaY === deltaY * -3 happens to be -120 -> MUST pan, not zoom!
    expect(
      isMouseWheelZoom({ deltaX: 0, deltaY: 40, wheelDeltaY: -120, ctrlKey: false, metaKey: false, shiftKey: false }),
    ).toBe(false);
    const trackpadDelta40 = applyWheelToViewport(
      DEFAULT_VIEWPORT,
      { deltaX: 0, deltaY: 40, wheelDeltaY: -120, ctrlKey: false, metaKey: false, shiftKey: false },
      pointer,
    );
    expect(trackpadDelta40.scale).toBe(DEFAULT_VIEWPORT.scale);
    expect(trackpadDelta40.offsetY).toBeCloseTo(DEFAULT_OFFSET_Y - 40);

    // Trackpad diagonal scroll -> pans in both axes
    const trackpadDiagonal = applyWheelToViewport(
      DEFAULT_VIEWPORT,
      { deltaX: 18, deltaY: -12, wheelDeltaY: 36, ctrlKey: false, metaKey: false, shiftKey: false },
      pointer,
    );
    expect(trackpadDiagonal.scale).toBe(DEFAULT_VIEWPORT.scale);
    expect(trackpadDiagonal.offsetX).toBeCloseTo(DEFAULT_OFFSET_X - 18);
    expect(trackpadDiagonal.offsetY).toBeCloseTo(DEFAULT_OFFSET_Y + 12);
  });

  it('fits every piece including distant auxiliary pieces cleanly into 958x750 canvas', () => {
    const session = createSampleSession();
    const allBounds = computePatternBounds(session.pattern);
    const primaryBounds = computePrimaryPatternBounds(session.pattern);

    // All bounds includes the distant sleeve up to x=1250; primary bounds stops at collar x=711.7
    expect(allBounds!.width).toBeCloseTo(1250, 1);
    expect(primaryBounds!.x).toBeCloseTo(0, 1);
    expect(primaryBounds!.y).toBeCloseTo(0, 1);
    expect(primaryBounds!.width).toBeCloseTo(711.7, 1);
    expect(primaryBounds!.height).toBeCloseTo(760, 1);

    // 1416x850 window -> 958x750 drawing area
    const fitted = fitPatternViewport(session.pattern, 958, 750);
    // Expected scale fits 1250mm width into 878px usable width (0.7024 px/mm)
    expect(fitted.scale).toBeCloseTo(878 / 1250, 4);

    const topLeft = sheetToScreen({ x: allBounds!.x, y: allBounds!.y }, fitted);
    const bottomRight = sheetToScreen(
      {
        x: allBounds!.x + allBounds!.width,
        y: allBounds!.y + allBounds!.height,
      },
      fitted,
    );
    // Clean margins around 40px left/right and vertically centered inside the usable height above the bottom bar
    expect(topLeft.x).toBeCloseTo(40, 1);
    expect(958 - bottomRight.x).toBeCloseTo(40, 1);
    expect(topLeft.y).toBeGreaterThanOrEqual(40);
    expect(750 - bottomRight.y).toBeGreaterThanOrEqual(88);
  });

  it('leaves extra bottom clearance in fitPatternViewport so tall patterns do not hide behind the bottom bars', () => {
    const session = createSampleSession();
    const tallOnly = {
      ...session.pattern,
      pieces: [session.pattern.pieces[0]!],
    };
    const fitted = fitPatternViewport(tallOnly, 958, 750);
    const bounds = computePatternBounds(tallOnly)!;
    const topLeft = sheetToScreen({ x: bounds.x, y: bounds.y }, fitted);
    const bottomRight = sheetToScreen({ x: bounds.x + bounds.width, y: bounds.y + bounds.height }, fitted);
    expect(topLeft.y).toBeCloseTo(40, 1);
    expect(750 - bottomRight.y).toBeCloseTo(88, 1);
  });

  it('fits patterns wider than 6m below MIN_SCALE and clamps zoom/wheel smoothly at effectiveMinScale', () => {
    const session = createSampleSession();
    const huge = {
      ...session.pattern,
      pieces: [
        {
          ...session.pattern.pieces[0]!,
          outline: [
            { x: 0, y: 0 },
            { x: 7000, y: 0 },
            { x: 7000, y: 800 },
            { x: 0, y: 800 },
          ],
        },
      ],
      placements: [{ pieceId: session.pattern.pieces[0]!.id, matrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } }],
    };
    const minScale = effectiveMinScale(huge, 958, 750);
    expect(minScale).toBeLessThan(MIN_SCALE);
    const fitted = fitPatternViewport(huge, 958, 750);
    expect(fitted.scale).toBeCloseTo(minScale, 5);
    expect(isAtMinScale(fitted.scale, minScale)).toBe(true);

    const bounds = computePatternBounds(huge)!;
    const left = sheetToScreen({ x: bounds.x, y: bounds.y }, fitted).x;
    const right = sheetToScreen({ x: bounds.x + bounds.width, y: bounds.y }, fitted).x;
    expect(left).toBeCloseTo(40, 1);
    expect(958 - right).toBeCloseTo(40, 1);

    // Zooming out by wheel from fitted stays at minScale (must NOT jump up to 0.15)
    const wheeledOut = applyWheelToViewport(
      fitted,
      { deltaX: 0, deltaY: 120, wheelDeltaY: -120, ctrlKey: false, metaKey: false, shiftKey: false },
      { x: 479, y: 375 },
      minScale,
    );
    expect(wheeledOut.scale).toBeCloseTo(minScale, 5);

    // Zooming in by center increases cleanly above minScale
    const zoomedIn = zoomViewportAtCenter(fitted, 958, 750, ZOOM_STEP_FACTOR, minScale);
    expect(zoomedIn.scale).toBeGreaterThan(minScale);
    expect(isAtMinScale(zoomedIn.scale, minScale)).toBe(false);
  });

  it('zooms around the viewport center and formats percentage against SCALE_AT_100_PERCENT', () => {
    const center = { x: 479, y: 375 };
    const beforeSheet = screenToSheet(center, DEFAULT_VIEWPORT);
    const zoomedIn = zoomViewportAtCenter(DEFAULT_VIEWPORT, 958, 750, ZOOM_STEP_FACTOR);
    expect(zoomedIn.scale).toBeCloseTo(DEFAULT_SCALE * ZOOM_STEP_FACTOR, 6);
    const afterSheet = screenToSheet(center, zoomedIn);
    expect(afterSheet.x).toBeCloseTo(beforeSheet.x, 6);
    expect(afterSheet.y).toBeCloseTo(beforeSheet.y, 6);

    expect(formatZoomPercent(SCALE_AT_100_PERCENT)).toBe('100%');
    expect(formatZoomPercent(DEFAULT_SCALE)).toBe('108%');
    expect(isAtMinScale(MIN_SCALE)).toBe(true);
    expect(isAtMinScale(MIN_SCALE + 0.1)).toBe(false);
    expect(isAtMaxScale(MAX_SCALE)).toBe(true);
    expect(isAtMaxScale(MAX_SCALE - 0.1)).toBe(false);
  });

  it('falls back to all pieces when front, back and collar are all absent', () => {
    const session = createSampleSession();
    const onlyOther = {
      ...session.pattern,
      pieces: session.pattern.pieces.filter((p) => p.role === 'other'),
    };
    const bounds = computePrimaryPatternBounds(onlyOther);
    expect(bounds).toEqual({ x: 900, y: 0, width: 350, height: 300 });
  });

  it('computes 1cm minor ticks and 5cm major labeled ticks synced with viewport', () => {
    const ticks = computeRulerTicks(958, DEFAULT_OFFSET_X, DEFAULT_SCALE);
    const zeroTick = ticks.find((t) => t.cm === 0);
    const fiveTick = ticks.find((t) => t.cm === 5);
    const oneTick = ticks.find((t) => t.cm === 1);
    const negFiveTick = ticks.find((t) => t.cm === -5);

    expect(zeroTick).toEqual({ cm: 0, positionPx: 82.8, major: true, label: '0' });
    expect(fiveTick?.major).toBe(true);
    expect(fiveTick?.label).toBe('5');
    expect(fiveTick?.positionPx).toBeCloseTo(82.8 + 54, 4);
    expect(oneTick?.major).toBe(false);
    expect(oneTick?.label).toBeNull();
    expect(oneTick?.positionPx).toBeCloseTo(82.8 + 10.8, 4);
    expect(negFiveTick?.major).toBe(true);
    expect(negFiveTick?.label).toBe('-5');
    expect(negFiveTick?.positionPx).toBeCloseTo(82.8 - 54, 4);
  });

  it('keeps viewport on apply when the new pattern remains in view, and refits only when it escapes view', () => {
    const session = createSampleSession();
    const fitted = fitPatternViewport(session.pattern, 958, 750);

    // 1. Both before and after fit cleanly inside viewport -> keep viewport
    expect(shouldFitAfterApply(session.pattern, session.pattern, fitted, 958, 750)).toBe(false);

    // 2. Zoomed in on front neck (before already overflows viewport, after still intersects) -> keep viewport
    const zoomedIn = zoomViewportAt(fitted, { x: 200, y: 120 }, 3);
    expect(shouldFitAfterApply(session.pattern, session.pattern, zoomedIn, 958, 750)).toBe(false);

    // 3. Pattern was fitted inside viewport, then a huge lengthening pushes it past the bottom -> refit
    const muchLonger = {
      ...session.pattern,
      pieces: session.pattern.pieces.map((p) =>
        p.id === 'front'
          ? { ...p, outline: p.outline.map((pt) => (pt.y > 500 ? { ...pt, y: pt.y + 200 } : pt)) }
          : p,
      ),
    };
    expect(shouldFitAfterApply(session.pattern, muchLonger, fitted, 958, 750)).toBe(true);

    // 4. User panned completely away from the pattern -> refit
    const pannedAway = panViewport(fitted, 3000, 3000);
    expect(shouldFitAfterApply(session.pattern, session.pattern, pannedAway, 958, 750)).toBe(true);
  });

  it.each([0.001, 0.005, 0.01, 0.03, 0.06, 0.1, 0.15, 0.4, 1, 5])('keeps ruler labels apart at scale %d', (scale) => {
    const majors = computeRulerTicks(1200, 60, scale).filter(({ major }) => major);
    const gaps = majors.slice(1).map(({ positionPx }, i) => positionPx - majors[i]!.positionPx);
    expect(gaps.length).toBeGreaterThan(0);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(32);
  });

  it('shows both ends of an 80 m wide piece and its scale below 1%', () => {
    const samplePattern = createSampleSession().pattern;
    const pattern = {
      ...samplePattern,
      pieces: [{ ...samplePattern.pieces[0]!, outline: [{ x: 0, y: 0 }, { x: 80_000, y: 0 }, { x: 80_000, y: 500 }, { x: 0, y: 500 }] }],
      placements: [],
    };
    const viewport = fitPatternViewport(pattern, 660, 600);
    expect(sheetToScreen({ x: 0, y: 0 }, viewport).x).toBeGreaterThanOrEqual(39);
    expect(sheetToScreen({ x: 80_000, y: 0 }, viewport).x).toBeLessThanOrEqual(621);
    expect(formatZoomPercent(viewport.scale)).toBe('0.7%');
  });
});
