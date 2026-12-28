import {
  DRAG_THRESHOLD_PX,
  EMPTY_SELECTION,
  buildSheetDragRect,
  clampPointToBounds,
  edgeKey,
  isBoxDrag,
  isDragSelectionTool,
  selectedEdgeSet,
} from './selection';
import { DEFAULT_VIEWPORT } from './viewport';

describe('selection helpers', () => {
  it('enables box selection only for ask and select tools', () => {
    expect(isDragSelectionTool('ask')).toBe(true);
    expect(isDragSelectionTool('select')).toBe(true);
    expect(isDragSelectionTool('length')).toBe(false);
    expect(isDragSelectionTool('tape')).toBe(false);
  });

  it('distinguishes click from drag using pixel threshold', () => {
    expect(isBoxDrag({ x: 10, y: 10 }, { x: 11, y: 11 })).toBe(false);
    expect(isBoxDrag({ x: 10, y: 10 }, { x: 10 + DRAG_THRESHOLD_PX, y: 10 })).toBe(true);
  });

  it('converts screen drag corners to normalized sheet mm rect', () => {
    const start = { x: 82.8 + 108, y: 36 + 54 }; // sheet (100, 50)
    const end = { x: 82.8, y: 36 }; // sheet (0, 0)
    const rect = buildSheetDragRect(start, end, DEFAULT_VIEWPORT);
    expect(rect.x).toBeCloseTo(0, 6);
    expect(rect.y).toBeCloseTo(0, 6);
    expect(rect.width).toBeCloseTo(100, 6);
    expect(rect.height).toBeCloseTo(50, 6);
  });

  it('builds unique edge keys and lookup set', () => {
    const refs = [
      { pieceId: 'front', edgeId: 'e-front-neck' },
      { pieceId: 'front', edgeId: 'e-front-shoulder' },
    ];
    const set = selectedEdgeSet(refs);
    expect(set.has(edgeKey({ pieceId: 'front', edgeId: 'e-front-neck' }))).toBe(true);
    expect(set.has(edgeKey({ pieceId: 'collar', edgeId: 'e-collar-attach' }))).toBe(false);
    expect(EMPTY_SELECTION).toEqual({ area: null, edges: [] });
  });

  it('clamps drag endpoints inside canvas bounds', () => {
    expect(clampPointToBounds({ x: -20, y: 1200 }, 958, 750)).toEqual({ x: 0, y: 750 });
    expect(clampPointToBounds({ x: 1400, y: -15 }, 958, 750)).toEqual({ x: 958, y: 0 });
    expect(clampPointToBounds({ x: 200, y: 300 }, 958, 750)).toEqual({ x: 200, y: 300 });
  });
});
