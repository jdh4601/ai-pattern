import type { EdgeRef, PatternSession, Point, Rect } from '../shared/pattern';
import { IDENTITY_MATRIX, applyPlacement, piecePlacementMap } from './viewport';

export function pointsToPath(points: readonly Point[], closed: boolean): string {
  if (points.length === 0) return '';
  const commands = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`);
  return closed ? `${commands.join(' ')} Z` : commands.join(' ');
}

export function distanceBetween(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function polylineLength(points: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += distanceBetween(points[i - 1]!, points[i]!);
  }
  return total;
}

export function polylineMidpoint(points: readonly Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return points[0]!;
  const half = polylineLength(points) / 2;
  let travelled = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const seg = distanceBetween(a, b);
    if (travelled + seg >= half && seg > 0) {
      const t = (half - travelled) / seg;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    travelled += seg;
  }
  return points[points.length - 1]!;
}

export function grainlinePaths(start: Point, end: Point, headSizeMm = 5): string {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return '';
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy * (headSizeMm * 0.55);
  const py = ux * (headSizeMm * 0.55);

  const a1 = { x: start.x + ux * headSizeMm + px, y: start.y + uy * headSizeMm + py };
  const a2 = { x: start.x + ux * headSizeMm - px, y: start.y + uy * headSizeMm - py };
  const b1 = { x: end.x - ux * headSizeMm + px, y: end.y - uy * headSizeMm + py };
  const b2 = { x: end.x - ux * headSizeMm - px, y: end.y - uy * headSizeMm - py };

  return [
    `M ${start.x} ${start.y} L ${end.x} ${end.y}`,
    `M ${a1.x} ${a1.y} L ${start.x} ${start.y} L ${a2.x} ${a2.y}`,
    `M ${b1.x} ${b1.y} L ${end.x} ${end.y} L ${b2.x} ${b2.y}`,
  ].join(' ');
}

export function normalizeRect(start: Point, end: Point): Rect {
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  return { x, y, width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y) };
}

function pointToSegmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return distanceBetween(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return distanceBetween(p, { x: a.x + t * dx, y: a.y + t * dy });
}

export interface EdgeHit {
  readonly ref: EdgeRef;
  readonly sheetPoints: readonly Point[];
  readonly lengthMm: number;
  readonly midpoint: Point;
  readonly distanceMm: number;
}

export function findNearestEdge(
  session: PatternSession,
  sheetPoint: Point,
  maxDistanceMm: number,
): EdgeHit | null {
  const matrices = piecePlacementMap(session.pattern);
  let best: EdgeHit | null = null;

  for (const piece of session.pattern.pieces) {
    const matrix = matrices.get(piece.id) ?? IDENTITY_MATRIX;
    for (const edge of piece.edges) {
      if (edge.points.length < 2) continue;
      const sheetPoints = edge.points.map((p) => applyPlacement(p, matrix));
      let minDist = Infinity;
      for (let i = 1; i < sheetPoints.length; i++) {
        const d = pointToSegmentDistance(sheetPoint, sheetPoints[i - 1]!, sheetPoints[i]!);
        if (d < minDist) minDist = d;
      }
      if (minDist <= maxDistanceMm && (!best || minDist < best.distanceMm)) {
        best = {
          ref: { pieceId: piece.id, edgeId: edge.id },
          sheetPoints,
          lengthMm: polylineLength(sheetPoints),
          midpoint: polylineMidpoint(sheetPoints),
          distanceMm: minDist,
        };
      }
    }
  }
  return best;
}

export function findNearestEdgeInSessions(
  sessions: readonly PatternSession[],
  sheetPoint: Point,
  maxDistanceMm: number,
): EdgeHit | null {
  let best: EdgeHit | null = null;
  for (const session of sessions) {
    const hit = findNearestEdge(session, sheetPoint, maxDistanceMm);
    if (hit && (!best || hit.distanceMm <= best.distanceMm)) {
      best = hit;
    }
  }
  return best;
}
