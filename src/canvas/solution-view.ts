import { formatCm } from '../shared/measure';
import type { EdgeRef, EdgeRole, EngineAdjustment, Measurements, Pattern, Point, SolutionPreview } from '../shared/pattern';
import { edgeKey } from './selection';
import { IDENTITY_MATRIX, applyPlacement, piecePlacementMap, type Matrix } from './viewport';

export const SOLUTION_WIDTH = 400;
export const SOLUTION_HEIGHT = 168;

const FRONT_FOCUS_ROLES = new Set<EdgeRole>(['front-neck', 'front-shoulder', 'front-armhole']);
const NECK_CHANGE_ROLES = new Set<EdgeRole>(['front-neck', 'back-neck', 'front-shoulder', 'back-shoulder']);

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

export function filterHighlightedChangedEdges(preview: SolutionPreview<EngineAdjustment>): readonly EdgeRef[] {
  const pieces = new Map(preview.after.pattern.pieces.map((p) => [p.id, p]));
  if (preview.adjustment.kind === 'change-length' || preview.adjustment.kind === 'change-armhole' || preview.adjustment.kind === 'change-width') return preview.changedEdges;
  return preview.changedEdges.filter((ref) => {
    const piece = pieces.get(ref.pieceId);
    if (!piece) return false;
    if (piece.role === 'collar') return true;
    const edge = piece.edges.find((e) => e.id === ref.edgeId);
    if (!edge) return false;
    if (piece.role === 'front' || piece.role === 'back') return edge.role !== 'other';
    return true;
  });
}

export function isCollarOnlyChange(preview: SolutionPreview<EngineAdjustment>): boolean {
  if (preview.adjustment.kind === 'match-collar') return true;
  const highlighted = filterHighlightedChangedEdges(preview);
  if (highlighted.length === 0) return false;
  const pieceRoles = new Map(preview.after.pattern.pieces.map((p) => [p.id, p.role]));
  return highlighted.every((ref) => pieceRoles.get(ref.pieceId) === 'collar');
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

function collectCollarPoints(preview: SolutionPreview<EngineAdjustment>): { pieceId: string | null; points: Point[] } {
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

function hasNecklineChange(preview: SolutionPreview<EngineAdjustment>, highlighted: readonly EdgeRef[]): boolean {
  if (preview.adjustment.kind === 'raise-front-neck' || preview.adjustment.kind === 'narrow-neck') {
    return true;
  }
  const pieces = new Map(preview.after.pattern.pieces.map((p) => [p.id, p]));
  return highlighted.some((ref) => {
    const edge = pieces.get(ref.pieceId)?.edges.find((e) => e.id === ref.edgeId);
    return edge ? NECK_CHANGE_ROLES.has(edge.role) : false;
  });
}

function collectFrontUpperRefs(pattern: Pattern): { pieceId: string; refs: readonly EdgeRef[] } | null {
  const front = pattern.pieces.find((p) => p.role === 'front');
  if (!front) return null;
  const refs = front.edges
    .filter((e) => FRONT_FOCUS_ROLES.has(e.role))
    .map((e) => ({ pieceId: front.id, edgeId: e.id }));
  return refs.length > 0 ? { pieceId: front.id, refs } : null;
}

function fitBoundsBox(
  points: readonly Point[],
  width: number,
  height: number,
  padX: number,
  padTop: number,
  padBottom: number,
) {
  const b = boundsOf(points);
  const w = Math.max(1, b.maxX - b.minX);
  const h = Math.max(1, b.maxY - b.minY);
  const scale = Math.min((width - padX * 2) / w, (height - padTop - padBottom) / h);
  const offsetX = (width - w * scale) / 2 - b.minX * scale;
  const offsetY = padTop + (height - padTop - padBottom - h * scale) / 2 - b.minY * scale;
  return { scale, offsetX, offsetY };
}

const collarCm = (measurements: Measurements | null): string => (measurements ? formatCm(measurements.collarLength) : '');

/** The first changed piece, because all changed pieces together would be too small to compare. */
function collectMovedOutline({ before, after, changedEdges }: SolutionPreview<EngineAdjustment>): { pieceId: string; points: readonly Point[] } | null {
  const changedIds = new Set(changedEdges.map(({ pieceId }) => pieceId));
  const next = after.pattern.pieces.find(({ id }) => changedIds.has(id));
  const old = before.pattern.pieces.find(({ id }) => id === next?.id);
  if (!next || !old || old.outline.length !== next.outline.length) return null;
  const matrix = alignedBeforeMatrix(before.pattern, after.pattern, next.id);
  const points = next.outline.flatMap((p, i) => {
    const was = old.outline[i]!; // both outlines have the same length
    return Math.hypot(p.x - was.x, p.y - was.y) > 0.01 ? [applyPlacement(p, matrix), applyPlacement(was, matrix)] : [];
  });
  return points.length > 0 ? { pieceId: next.id, points } : null;
}

function collectArmhole(preview: SolutionPreview<EngineAdjustment>) {
  const focus = preview.armhole?.focus;
  if (!focus) return null;
  const { pieceId, vertexIndices } = focus;
  const before = preview.before.pattern.pieces.find(p => p.id === pieceId);
  const after = preview.after.pattern.pieces.find(p => p.id === pieceId);
  if (!before || !after || before.outline.length !== after.outline.length) return null;
  const matrix = alignedBeforeMatrix(preview.before.pattern, preview.after.pattern, pieceId);
  const points = vertexIndices.flatMap(i => [before.outline[i]!, after.outline[i]!]);
  return { pieceId, points: points.map(p => applyPlacement(p, matrix)) };
}

export function computeSolutionView(
  preview: SolutionPreview<EngineAdjustment>,
  width = SOLUTION_WIDTH,
  height = SOLUTION_HEIGHT,
): SolutionView {
  const beforeCollarCm = collarCm(preview.measurementsBefore);
  const afterCollarCm = collarCm(preview.measurementsAfter);

  if (isCollarOnlyChange(preview)) {
    const { pieceId, points } = collectCollarPoints(preview);
    const raw = boundsOf(points);
    const rotateDeg: 0 | -90 = raw.maxY - raw.minY > raw.maxX - raw.minX ? -90 : 0;
    const rotated = points.map((p) => rotatePoint(p, rotateDeg));
    const fitted = fitBoundsBox(rotated, width, height, 16, 18, 28);
    return {
      collarHorizontal: true,
      rotateDeg,
      ...fitted,
      focusPieceIds: pieceId ? [pieceId] : [],
      beforeCollarCm,
      afterCollarCm,
    };
  }

  const focus = preview.adjustment.kind === 'change-length' || preview.adjustment.kind === 'change-width'
    ? collectMovedOutline(preview) : collectArmhole(preview);
  if (focus) {
    return {
      collarHorizontal: false, rotateDeg: 0, ...fitBoundsBox(focus.points, width, height, 20, 14, 14),
      focusPieceIds: [focus.pieceId], beforeCollarCm, afterCollarCm,
    };
  }

  const highlighted = filterHighlightedChangedEdges(preview);
  const frontUpper = hasNecklineChange(preview, highlighted)
    ? collectFrontUpperRefs(preview.after.pattern)
    : null;
  const focusRefs = frontUpper ? frontUpper.refs : highlighted;
  const focusPieceIds = frontUpper
    ? [frontUpper.pieceId]
    : [...new Set(highlighted.map((r) => r.pieceId))];

  const points = [
    ...collectEdgePoints(preview.before.pattern, focusRefs, preview.after.pattern),
    ...collectEdgePoints(preview.after.pattern, focusRefs),
  ];
  const fitted = fitBoundsBox(points, width, height, 20, 14, 14);

  return {
    collarHorizontal: false,
    rotateDeg: 0,
    ...fitted,
    focusPieceIds,
    beforeCollarCm,
    afterCollarCm,
  };
}
