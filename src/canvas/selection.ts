import type { EdgeRef, Point, Rect } from '../shared/pattern';
import { NO_SELECTION, selectedEdges } from '../shared/selection';
import type { PatternSelection, Tool } from '../shared/ui';
import { normalizeRect } from './geometry';
import { screenToSheet, type Viewport } from './viewport';

export const DRAG_THRESHOLD_PX = 3;

export function isDragSelectionTool(tool: Tool): boolean {
  return tool === 'select';
}

export function isBoxDrag(startScreen: Point, endScreen: Point): boolean {
  return Math.hypot(endScreen.x - startScreen.x, endScreen.y - startScreen.y) >= DRAG_THRESHOLD_PX;
}

export function clampPointToBounds(point: Point, width: number, height: number): Point {
  return {
    x: Math.min(Math.max(point.x, 0), width),
    y: Math.min(Math.max(point.y, 0), height),
  };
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

export function resolveDragSelection(
  current: PatternSelection,
  area: Rect,
  edges: readonly EdgeRef[],
  additive: boolean,
): PatternSelection | null {
  if (!additive) {
    return edges.length > 0 ? { areas: [{ area, edges }] } : NO_SELECTION;
  }
  if (edges.length === 0) return null;
  const existing = selectedEdgeSet(selectedEdges(current));
  if (!edges.some((edge) => !existing.has(edgeKey(edge)))) return null;
  return { areas: [...current.areas, { area, edges }] };
}
