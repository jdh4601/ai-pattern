import type { Pattern, PatternPiece, PatternSession, Point } from '../shared/pattern';
import { distanceBetween } from './geometry';
import { IDENTITY_MATRIX, piecePlacementMap, type Matrix } from './viewport';

const MOVE_EPS = 1e-3;
const COLLINEAR_EPS = 0.05;
const NOTCH_HALF_MM = 2.5;

export interface NotchMark {
  readonly point: Point;
  readonly normal: Point | null;
}

export interface PieceDiff {
  readonly pieceId: string;
  readonly beforeOutlinePaths: readonly (readonly Point[])[];
  readonly outlinePaths: readonly (readonly Point[])[];
  readonly diffFill: { readonly before: readonly Point[]; readonly after: readonly Point[] } | null;
  readonly beforeInternalPaths: readonly (readonly Point[])[];
  readonly internalPaths: readonly (readonly Point[])[];
  readonly seamPaths: readonly (readonly Point[])[];
  readonly grainline: readonly [Point, Point] | null;
  readonly notches: readonly NotchMark[];
}

type Segment = readonly [Point, Point];

function pointsEqual(a: Point, b: Point, eps = MOVE_EPS): boolean {
  return distanceBetween(a, b) <= eps;
}

function samePolyline(a: readonly Point[], b: readonly Point[]): boolean {
  return a.length === b.length && a.every((p, i) => pointsEqual(p, b[i]!));
}

function perpendicularDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len <= MOVE_EPS) return distanceBetween(p, a);
  return Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len;
}

function diffSegment(
  b0: Point,
  b1: Point,
  a0: Point,
  a1: Point,
  trimCollinear: boolean,
): readonly Segment[] {
  if (pointsEqual(a0, a1)) return [];
  if (pointsEqual(b0, a0) && pointsEqual(b1, a1)) return [];
  if (!trimCollinear) return [[a0, a1]];

  const dx = b1.x - b0.x;
  const dy = b1.y - b0.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= MOVE_EPS * MOVE_EPS) return [[a0, a1]];
  if (perpendicularDistance(a0, b0, b1) > COLLINEAR_EPS || perpendicularDistance(a1, b0, b1) > COLLINEAR_EPS) {
    return [[a0, a1]];
  }

  const project = (p: Point) => ((p.x - b0.x) * dx + (p.y - b0.y) * dy) / lenSq;
  const t0 = project(a0);
  const t1 = project(a1);
  const epsT = MOVE_EPS / Math.sqrt(lenSq);
  const out: Segment[] = [];
  if (t0 <= t1) {
    if (t0 < -epsT) out.push([a0, t1 <= 0 ? a1 : b0]);
    if (t1 > 1 + epsT) out.push([t0 >= 1 ? a0 : b1, a1]);
  } else {
    if (t0 > 1 + epsT) out.push([a0, t1 >= 1 ? a1 : b1]);
    if (t1 < -epsT) out.push([t0 <= 0 ? a0 : b0, a1]);
  }
  return out.filter(([s, e]) => !pointsEqual(s, e));
}

function mergeSegments(segments: readonly Segment[], closed: boolean): readonly (readonly Point[])[] {
  const paths: Point[][] = [];
  for (const [start, end] of segments) {
    const current = paths[paths.length - 1];
    if (current && pointsEqual(current[current.length - 1]!, start)) {
      current.push(end);
    } else {
      paths.push([start, end]);
    }
  }
  if (closed && paths.length > 1) {
    const first = paths[0]!;
    const last = paths[paths.length - 1]!;
    if (pointsEqual(last[last.length - 1]!, first[0]!)) {
      paths[0] = [...last, ...first.slice(1)];
      paths.pop();
    }
  }
  return paths;
}

export function diffPolyline(
  before: readonly Point[],
  after: readonly Point[],
  closed: boolean,
  trimCollinear: boolean,
): readonly (readonly Point[])[] {
  if (after.length < 2) return [];
  if (before.length !== after.length) {
    return samePolyline(before, after) ? [] : [closed && !pointsEqual(after[0]!, after[after.length - 1]!) ? [...after, after[0]!] : after];
  }
  const n = after.length;
  const count = closed && !pointsEqual(before[0]!, before[n - 1]!) ? n : n - 1;
  const segments: Segment[] = [];
  for (let i = 0; i < count; i++) {
    const next = (i + 1) % n;
    segments.push(...diffSegment(before[i]!, before[next]!, after[i]!, after[next]!, trimCollinear));
  }
  return mergeSegments(segments, closed);
}

function diffInternalLines(
  before: readonly (readonly Point[])[],
  after: readonly (readonly Point[])[],
): readonly (readonly Point[])[] {
  if (before.length === after.length) {
    return after.flatMap((line, i) => diffPolyline(before[i]!, line, false, false));
  }
  const used = new Set<number>();
  const out: (readonly Point[])[] = [];
  for (const line of after) {
    const match = before.findIndex((candidate, i) => !used.has(i) && samePolyline(candidate, line));
    if (match >= 0) {
      used.add(match);
    } else if (line.length >= 2) {
      out.push(line);
    }
  }
  return out;
}

function segmentMatchesAny(seg: Segment, polylines: readonly (readonly Point[])[], closed: boolean): boolean {
  const [s0, s1] = seg;
  for (const poly of polylines) {
    if (poly.length < 2) continue;
    const count = closed && !pointsEqual(poly[0]!, poly[poly.length - 1]!) ? poly.length : poly.length - 1;
    for (let i = 0; i < count; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      if ((pointsEqual(s0, a) && pointsEqual(s1, b)) || (pointsEqual(s0, b) && pointsEqual(s1, a))) {
        return true;
      }
    }
  }
  return false;
}

function diffStandaloneEdges(beforePiece: PatternPiece | undefined, afterPiece: PatternPiece): readonly (readonly Point[])[] {
  const beforeById = new Map(beforePiece?.edges.map((e) => [e.id, e]) ?? []);
  const outlineList = afterPiece.outline.length >= 2 ? [afterPiece.outline] : [];
  const segments: Segment[] = [];
  for (const edge of afterPiece.edges) {
    const beforeEdge = beforeById.get(edge.id);
    const changed = beforeEdge
      ? diffPolyline(beforeEdge.points, edge.points, false, false)
      : edge.points.length >= 2 ? [edge.points] : [];
    for (const path of changed) {
      for (let i = 1; i < path.length; i++) {
        const seg: Segment = [path[i - 1]!, path[i]!];
        if (!segmentMatchesAny(seg, outlineList, true) && !segmentMatchesAny(seg, afterPiece.internalLines, false)) {
          segments.push(seg);
        }
      }
    }
  }
  return mergeSegments(segments, false);
}

function nearestNormal(point: Point, outline: readonly Point[], internals: readonly (readonly Point[])[]): Point | null {
  let bestDist = Infinity;
  let bestNormal: Point | null = null;
  const check = (poly: readonly Point[], closed: boolean) => {
    if (poly.length < 2) return;
    const count = closed && !pointsEqual(poly[0]!, poly[poly.length - 1]!) ? poly.length : poly.length - 1;
    for (let i = 0; i < count; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lenSq = dx * dx + dy * dy;
      if (lenSq <= MOVE_EPS * MOVE_EPS) continue;
      const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lenSq));
      const dist = distanceBetween(point, { x: a.x + t * dx, y: a.y + t * dy });
      if (dist < bestDist) {
        const len = Math.sqrt(lenSq);
        bestDist = dist;
        bestNormal = { x: -dy / len, y: dx / len };
      }
    }
  };
  check(outline, true);
  for (const line of internals) check(line, false);
  return bestDist <= 5 ? bestNormal : null;
}

function diffNotches(
  before: readonly Point[],
  after: readonly Point[],
  afterOutline: readonly Point[],
  afterInternals: readonly (readonly Point[])[],
): readonly NotchMark[] {
  const moved: Point[] = [];
  if (before.length === after.length) {
    after.forEach((p, i) => {
      if (!pointsEqual(before[i]!, p)) moved.push(p);
    });
  } else {
    const used = new Set<number>();
    for (const p of after) {
      const idx = before.findIndex((candidate, i) => !used.has(i) && pointsEqual(candidate, p));
      if (idx >= 0) used.add(idx);
      else moved.push(p);
    }
  }
  return moved.map((point) => ({ point, normal: nearestNormal(point, afterOutline, afterInternals) }));
}

function diffGrainline(
  before: PatternPiece['grainline'],
  after: PatternPiece['grainline'],
): readonly [Point, Point] | null {
  if (!after) return null;
  if (!before) return after;
  return pointsEqual(before[0], after[0]) && pointsEqual(before[1], after[1]) ? null : after;
}

export function notchTickPath(mark: NotchMark, halfMm = NOTCH_HALF_MM): string {
  const { point, normal } = mark;
  if (normal) {
    const x1 = point.x - normal.x * halfMm;
    const y1 = point.y - normal.y * halfMm;
    const x2 = point.x + normal.x * halfMm;
    const y2 = point.y + normal.y * halfMm;
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  return `M ${point.x - halfMm} ${point.y} L ${point.x + halfMm} ${point.y} M ${point.x} ${point.y - halfMm} L ${point.x} ${point.y + halfMm}`;
}

export function alignedAfterMatrix(base: Pattern, after: Pattern, pieceId: string): Matrix {
  const baseMap = piecePlacementMap(base);
  const afterMap = piecePlacementMap(after);
  return baseMap.get(pieceId) ?? afterMap.get(pieceId) ?? IDENTITY_MATRIX;
}

export function alignSessionToBase(base: Pattern, session: PatternSession): PatternSession {
  const placements = session.pattern.pieces.map((piece) => ({
    pieceId: piece.id,
    matrix: alignedAfterMatrix(base, session.pattern, piece.id),
  }));
  return {
    ...session,
    pattern: { ...session.pattern, placements },
  };
}

export function computePieceDiff(beforePiece: PatternPiece | undefined, afterPiece: PatternPiece): PieceDiff | null {
  const beforeOutlinePaths = beforePiece
    ? diffPolyline(afterPiece.outline, beforePiece.outline, true, true)
    : [];
  const outlinePaths = beforePiece
    ? diffPolyline(beforePiece.outline, afterPiece.outline, true, true)
    : afterPiece.outline.length >= 2
      ? [[...afterPiece.outline, afterPiece.outline[0]!]]
      : [];
  const outlineChanged =
    beforePiece !== undefined &&
    beforePiece.outline.length >= 3 &&
    afterPiece.outline.length >= 3 &&
    !samePolyline(beforePiece.outline, afterPiece.outline);
  const diffFill = outlineChanged ? { before: beforePiece.outline, after: afterPiece.outline } : null;
  const beforeInternalPaths = beforePiece
    ? diffInternalLines(afterPiece.internalLines, beforePiece.internalLines)
    : [];
  const internalPaths = beforePiece
    ? diffInternalLines(beforePiece.internalLines, afterPiece.internalLines)
    : afterPiece.internalLines.filter((line) => line.length >= 2);
  const seamPaths = diffStandaloneEdges(beforePiece, afterPiece);
  const grainline = diffGrainline(beforePiece?.grainline ?? null, afterPiece.grainline);
  const notches = diffNotches(
    beforePiece?.notches ?? [],
    afterPiece.notches,
    afterPiece.outline,
    afterPiece.internalLines,
  );
  if (
    beforeOutlinePaths.length === 0 &&
    outlinePaths.length === 0 &&
    !diffFill &&
    beforeInternalPaths.length === 0 &&
    internalPaths.length === 0 &&
    seamPaths.length === 0 &&
    !grainline &&
    notches.length === 0
  ) {
    return null;
  }
  return {
    pieceId: afterPiece.id,
    beforeOutlinePaths,
    outlinePaths,
    diffFill,
    beforeInternalPaths,
    internalPaths,
    seamPaths,
    grainline,
    notches,
  };
}

export function computePatternDiff(basePattern: Pattern, afterPattern: Pattern): readonly PieceDiff[] {
  const beforeById = new Map(basePattern.pieces.map((p) => [p.id, p]));
  const diffs: PieceDiff[] = [];
  for (const afterPiece of afterPattern.pieces) {
    const diff = computePieceDiff(beforeById.get(afterPiece.id), afterPiece);
    if (diff) diffs.push(diff);
  }
  return diffs;
}
