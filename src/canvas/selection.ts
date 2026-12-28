import type { EdgeRef, Point, Rect } from '../shared/pattern';
import type { PatternSelection, Tool } from '../shared/ui';
import { normalizeRect } from './geometry';
import { screenToSheet, type Viewport } from './viewport';

export const DRAG_THRESHOLD_PX = 3;
export const EMPTY_SELECTION: PatternSelection = { area: null, edges: [] };

export function isDragSelectionTool(tool: Tool): boolean {
  return tool === 'ask' || tool === 'select';
}

export function isBoxDrag(startScreen: Point, endScreen: Point): boolean {
  return Math.hypot(endScreen.x - startScreen.x, endScreen.y - startScreen.y) >= DRAG_THRESHOLD_PX;
}

export function buildSheetDragRect(startScreen: Point, endScreen: Point, viewport: Viewport): Rect {
  return normalizeRect(screenToSheet(startScreen, viewport), screenToSheet(endScreen, viewport));
}

export function edgeKey(ref: EdgeRef): string {
  return `${ref.pieceId}/${ref.edgeId}`;
}

export function selectedEdgeSet(edges: readonly EdgeRef[]): ReadonlySet<string> {
  return new Set(edges.map(edgeKey));
}
