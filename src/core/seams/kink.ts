import type { Pattern, PatternPiece, Point, SeamJoint, SeamKind, SeamPair, SeamPart, SeamStatus } from '../../shared/pattern';
import { add, cross, distance, dot, last, norm, scale, sub } from '../geometry';
import { statusOf, type Limit } from './limits';
import { followed } from './walk';

/** Degrees at places where seams meet, set by the pattern maker in rounds/plan-maker.md. */
const JOINT: Limit = [3, 5];
/** Directions are taken over this length, so that a tiny segment does not look like a corner. */
const CHORD = 8;

/** Where the lower ends of a sewn sleeve seam meet. */
export const CUFF_END = '소매부리';

/** The start and the end of a seam. A cap of a set-in sleeve ends where the side seams already do. */
const ENDS: Readonly<Partial<Record<SeamKind, readonly [string, string]>>> = {
  side: ['옆선 밑단', '겨드랑이'], shoulder: ['어깨 끝', '옆목점'], 'armhole-cap': ['래글런 겨드랑이', '래글런 목선'],
  underarm: [CUFF_END, '소매 겨드랑이'], inseam: ['바지 안쪽 밑단', '밑위점'], outseam: ['바지 바깥쪽 밑단', '바지 허리'],
};

function ringOf(piece: PatternPiece): Point[] {
  const points = piece.edges.flatMap((edge) => edge.points).filter((p, i, all) => !i || distance(p, all[i - 1]!) > 1e-6);
  return points.length > 1 && distance(points[0]!, last(points)) <= 1e-6 ? points.slice(0, -1) : points;
}

/** The point `CHORD` along the closed ring from the corner. */
function reach(ring: readonly Point[], index: number, step: 1 | -1): Point {
  let left = CHORD, at = ring[index]!;
  for (let i = 1; i < ring.length; i += 1) {
    const next = ring[(index + step * i + ring.length) % ring.length]!, size = distance(at, next);
    if (size >= left) return add(at, scale(sub(next, at), left / size));
    left -= size;
    at = next;
  }
  return at;
}

/** Degrees inside the piece at one of its corners. */
function innerAngle(piece: PatternPiece, corner: Point): number | null {
  const ring = ringOf(piece);
  const index = ring.findIndex((p) => distance(p, corner) <= 1e-6);
  if (index < 0) return null;
  const forward = sub(reach(ring, index, 1), corner), back = sub(reach(ring, index, -1), corner);
  const area = ring.reduce((sum, p, i) => sum + cross(p, ring[(i + 1) % ring.length]!), 0);
  if (!area || !norm(forward) || !norm(back)) return null;
  const turn = Math.atan2(Math.sign(area) * cross(forward, back), dot(forward, back)) * 180 / Math.PI;
  return turn < 0 ? turn + 360 : turn;
}

function angleAt(pattern: Pattern, parts: readonly SeamPart[], end: 0 | 1): number | null {
  const angles = parts.map(({ pieceId, points }) => {
    const piece = pattern.pieces.find(({ id }) => id === pieceId);
    return piece ? innerAngle(piece, end ? last(points) : points[0]!) : null;
  });
  return angles.reduce<number | null>((sum, angle) => (sum === null || angle === null ? null : sum + angle), 0);
}

export const isStraighter = ({ before, after }: Pick<SeamJoint, 'before' | 'after'>): boolean => Math.abs(after - 180) < Math.abs(before - 180);

/**
 * How a joint loses its kink, by the rule at the end of rounds/fit-rules-maker.md: it comes closer to a smooth line on its own side,
 * or ends almost straight beyond it. Null when it does neither, such as a corner that turns to the other side.
 */
export function easingOf({ before, after }: Pick<SeamJoint, 'before' | 'after'>): 'smoother' | 'straight' | null {
  if ((before - 180) * (after - 180) < 0) return Math.abs(after - 180) <= JOINT[0] ? 'straight' : null;
  return isStraighter({ before, after }) ? 'smoother' : null;
}

/** A joint that loses its kink is mentioned, but not refused. */
export function judgeJoint(before: number, after: number): SeamStatus {
  const status = statusOf(after - before, JOINT);
  return status === 'unresolved' && easingOf({ before, after }) ? 'warning' : status;
}

/** Degrees that are only rounding: a change that moves a joint less than this has left it alone. */
const LEFT_ALONE = 0.05;

/** The joints that a change moves, compared with the drawing `from` that the earlier changes started from. */
export function jointsSince(from: Pattern, before: Pattern, after: Pattern, pair: SeamPair, next: SeamPair): SeamJoint[] {
  const step = jointsOf(before, after, pair, next), start = followed(before, from, pair);
  if (from === before || !start) return step;
  const since = jointsOf(from, after, start, next);
  return step.map((joint, i) => {
    const whole = since[i];
    return !whole || Math.abs(joint.change) <= LEFT_ALONE || Math.abs(whole.before - joint.before) <= LEFT_ALONE ? joint : { ...whole, isFromOriginal: true };
  });
}

/** The angles of the two sewn pieces together, at both ends of their seam. 180° means a smooth line across it. */
export function jointsOf(before: Pattern, after: Pattern, pair: SeamPair, next: SeamPair): SeamJoint[] {
  const names = ENDS[pair.kind];
  if (!names || pair.a.length !== 1 || pair.b.length !== 1) return [];
  return names.flatMap((at, i) => {
    const end = i ? 1 : 0;
    const old = angleAt(before, [...pair.a, ...pair.b], end), now = angleAt(after, [...next.a, ...next.b], end);
    return old === null || now === null ? [] : [{ at, before: old, after: now, change: now - old, status: judgeJoint(old, now) }];
  });
}
