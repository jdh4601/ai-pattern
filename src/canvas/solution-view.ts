import { formatCm } from '../shared/measure';
import type { EdgeRef, Pattern, Point, SolutionPreview } from '../shared/pattern';
import { edgeKey } from './selection';
import { IDENTITY_MATRIX, applyPlacement, piecePlacementMap, type Matrix } from './viewport';

export const SOLUTION_WIDTH = 400;
export const SOLUTION_HEIGHT = 168;

export interface SolutionView {
  readonly collarHorizontal: boolean;
  readonly rotateDeg: 0 | -90;
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly focusPieceIds: readonly string[];
  readonly beforeCollarCm: string;
  readonly afterCollarCm: string;
}

export function alignedBeforeMatrix(before: Pattern, after: Pattern, pieceId: string): Matrix {
  const afterMap = piecePlacementMap(after);
  const beforeMap = piecePlacementMap(before);
  return afterMap.get(pieceId) ?? beforeMap.get(pieceId) ?? IDENTITY_MATRIX;
}

export function isCollarOnlyChange(preview: SolutionPreview): boolean {
  if (preview.adjustment.kind === 'match-collar') return true;
  if (preview.changedEdges.length === 0) return false;
  const pieceRoles = new Map(preview.after.pattern.pieces.map((p) => [p.id, p.role]));
  return preview.changedEdges.every((ref) => pieceRoles.get(ref.pieceId) === 'collar');
}

function rotatePoint(p: Point, rotateDeg: 0 | -90): Point {
  return rotateDeg === -90 ? { x: p.y, y: -p.x } : p;
}

function boundsOf(points: readonly Point[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  return { minX, minY, maxX, maxY };
}

function pickFocusEdges(preview: SolutionPreview): readonly EdgeRef[] {
  const frontPiece = preview.after.pattern.pieces.find((p) => p.role === 'front');
  if (frontPiece) {
    const frontEdges = preview.changedEdges.filter((ref) => ref.pieceId === frontPiece.id);
    if (frontEdges.length > 0) return frontEdges;
  }
  return preview.changedEdges;
}

function collectEdgePoints(pattern: Pattern, refs: readonly EdgeRef[], alignTo?: Pattern): Point[] {
  const keySet = new Set(refs.map(edgeKey));
  const afterMap = alignTo ? piecePlacementMap(alignTo) : piecePlacementMap(pattern);
  const ownMap = piecePlacementMap(pattern);
  const out: Point[] = [];

  for (const piece of pattern.pieces) {
    const matrix = afterMap.get(piece.id) ?? ownMap.get(piece.id) ?? IDENTITY_MATRIX;
    for (const edge of piece.edges) {
      if (!keySet.has(edgeKey({ pieceId: piece.id, edgeId: edge.id }))) continue;
      for (const pt of edge.points) out.push(applyPlacement(pt, matrix));
    }
  }
  return out;
}

function collectCollarPoints(preview: SolutionPreview): { pieceId: string | null; points: Point[] } {
  const afterCollar = preview.after.pattern.pieces.find((p) => p.role === 'collar');
  const beforeCollar = preview.before.pattern.pieces.find((p) => p.role === 'collar');
  if (!afterCollar) return { pieceId: null, points: [] };

  const matrix = alignedBeforeMatrix(preview.before.pattern, preview.after.pattern, afterCollar.id);
  const pts: Point[] = afterCollar.outline.map((p) => applyPlacement(p, matrix));
  if (beforeCollar) {
    for (const p of beforeCollar.outline) pts.push(applyPlacement(p, matrix));
  }
  return { pieceId: afterCollar.id, points: pts };
}

export function computeSolutionView(
  preview: SolutionPreview,
  width = SOLUTION_WIDTH,
  height = SOLUTION_HEIGHT,
): SolutionView {
  const beforeCollarCm = formatCm(preview.measurementsBefore.collarLength);
  const afterCollarCm = formatCm(preview.measurementsAfter.collarLength);

  if (isCollarOnlyChange(preview)) {
    const { pieceId, points } = collectCollarPoints(preview);
    const rawBounds = boundsOf(points);
    const spanX = rawBounds.maxX - rawBounds.minX;
    const spanY = rawBounds.maxY - rawBounds.minY;
    const rotateDeg: 0 | -90 = spanY > spanX ? -90 : 0;
    const rotated = points.map((p) => rotatePoint(p, rotateDeg));
    const b = boundsOf(rotated);
    const w = Math.max(1, b.maxX - b.minX);
    const h = Math.max(1, b.maxY - b.minY);
    const padX = 20;
    const padTop = 20;
    const padBottom = 34;
    const scale = Math.min((width - padX * 2) / w, (height - padTop - padBottom) / h);
    const offsetX = (width - w * scale) / 2 - b.minX * scale;
    const offsetY = padTop + (height - padTop - padBottom - h * scale) / 2 - b.minY * scale;
    return {
      collarHorizontal: true,
      rotateDeg,
      scale,
      offsetX,
      offsetY,
      focusPieceIds: pieceId ? [pieceId] : [],
      beforeCollarCm,
      afterCollarCm,
    };
  }

  const focusRefs = pickFocusEdges(preview);
  const points = [
    ...collectEdgePoints(preview.before.pattern, focusRefs, preview.after.pattern),
    ...collectEdgePoints(preview.after.pattern, focusRefs),
  ];
  const raw = boundsOf(points);
  const spanX = Math.max(20, raw.maxX - raw.minX);
  const spanY = Math.max(20, raw.maxY - raw.minY);
  const margin = Math.max(45, Math.max(spanX, spanY) * 0.55);
  const boxW = spanX + margin * 2;
  const boxH = spanY + margin * 2;
  const scale = Math.min(width / boxW, height / boxH);
  const centerX = (raw.minX + raw.maxX) / 2;
  const centerY = (raw.minY + raw.maxY) / 2;
  const offsetX = width / 2 - centerX * scale;
  const offsetY = height / 2 - centerY * scale;
  const focusPieceIds = [...new Set(focusRefs.map((r) => r.pieceId))];

  return {
    collarHorizontal: false,
    rotateDeg: 0,
    scale,
    offsetX,
    offsetY,
    focusPieceIds,
    beforeCollarCm,
    afterCollarCm,
  };
}
