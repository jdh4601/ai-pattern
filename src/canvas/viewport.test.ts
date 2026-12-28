import {
  DEFAULT_OFFSET_X,
  DEFAULT_OFFSET_Y,
  DEFAULT_PX_PER_CM,
  DEFAULT_SCALE,
  DEFAULT_VIEWPORT,
  MAX_SCALE,
  MIN_SCALE,
  applyPlacement,
  applyWheelToViewport,
  computePatternBounds,
  computeRulerTicks,
  fitPatternViewport,
  panViewport,
  screenToSheet,
  sheetToScreen,
  zoomViewportAt,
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

  it('handles wheel zoom, pinch zoom, and trackpad pan', () => {
    const pointer = { x: 400, y: 300 };
    const wheelIn = applyWheelToViewport(
      DEFAULT_VIEWPORT,
      { deltaX: 0, deltaY: -100, ctrlKey: false, metaKey: false, shiftKey: false },
      pointer,
    );
    expect(wheelIn.scale).toBeGreaterThan(DEFAULT_VIEWPORT.scale);

    const pinchOut = applyWheelToViewport(
      DEFAULT_VIEWPORT,
      { deltaX: 0, deltaY: 20, ctrlKey: true, metaKey: false, shiftKey: false },
      pointer,
    );
    expect(pinchOut.scale).toBeLessThan(DEFAULT_VIEWPORT.scale);

    const trackpadPan = applyWheelToViewport(
      DEFAULT_VIEWPORT,
      { deltaX: 18, deltaY: -12, ctrlKey: false, metaKey: false, shiftKey: false },
      pointer,
    );
    expect(trackpadPan.scale).toBe(DEFAULT_VIEWPORT.scale);
    expect(trackpadPan.offsetX).toBeCloseTo(DEFAULT_OFFSET_X - 18);
    expect(trackpadPan.offsetY).toBeCloseTo(DEFAULT_OFFSET_Y + 12);
  });

  it('computes pattern bounds and fits all pieces into viewport', () => {
    const session = createSampleSession();
    const bounds = computePatternBounds(session.pattern);
    expect(bounds).toEqual({ x: 0, y: 30, width: 360, height: 470 });

    const fitted = fitPatternViewport(session.pattern, 960, 750, 36);
    const topLeft = sheetToScreen({ x: bounds!.x, y: bounds!.y }, fitted);
    const bottomRight = sheetToScreen(
      { x: bounds!.x + bounds!.width, y: bounds!.y + bounds!.height },
      fitted,
    );
    expect(topLeft.x).toBeGreaterThanOrEqual(35.9);
    expect(topLeft.y).toBeGreaterThanOrEqual(35.9);
    expect(bottomRight.x).toBeLessThanOrEqual(960 - 35.9);
    expect(bottomRight.y).toBeLessThanOrEqual(750 - 35.9);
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
});
