import type { LengthComparison, PatternPiece, Point } from '../../shared/pattern';
import { cross, dot, length, sub } from '../geometry';
import { readSeams } from './shape';
import { bendSince, judgeBend, largestBend, type Bend } from './since';

/** The new turning angle inside an otherwise continuous side seam. */
function turn(points: readonly Point[], i: number): number {
  const a = sub(points[i]!, points[i - 1]!), b = sub(points[i + 1]!, points[i]!);
  return Math.atan2(cross(a, b), dot(a, b)) * 180 / Math.PI;
}

/** Degrees of the largest new corner between the ends of a line. */
export function biggestTurn(before: readonly Point[], after: readonly Point[]): number {
  return Math.max(0, ...before.slice(1, -1).map((_, i) => {
    const difference = turn(after, i + 1) - turn(before, i + 1);
    return Math.abs(((difference + 540) % 360) - 180);
  }));
}

export interface SideLengthCheck {
  /** Korean name of the side seams of this piece. */
  name: string;
  bend: Bend;
  /** A new kink that is to be settled before cutting. */
  isSharp: boolean;
  lengths: readonly LengthComparison[];
  /** Short sleeves have no room between their notches for a smoother change, so a kink is reported and not refused. */
  warning: string | null;
}

/** Follows original side points rather than redetecting their boundaries after the change. */
export function checkLengthSides(before: PatternPiece, after: PatternPiece, original?: PatternPiece): SideLengthCheck {
  const shape = readSeams(before);
  const lines = shape?.sides.flatMap(({ points }) => {
    const indices = points.map(p => before.outline.indexOf(p));
    if (indices.some(i => i < 0 || i >= after.outline.length)) return [];
    const changed = indices.map(i => after.outline[i]!);
    const from = original?.outline.length === before.outline.length ? indices.map(i => original.outline[i]!) : undefined;
    return [{ lengths: { before: length(points), after: length(changed) }, bend: bendSince(from, points, changed) }];
  }) ?? [];
  const biggest = largestBend(lines.map(({ bend }) => bend)), status = judgeBend(biggest, [2, 3]);
  const name = shape?.part === 'sleeve' ? '소매 옆선' : '옆선';
  return {
    name, bend: biggest, isSharp: status === 'unresolved', lengths: lines.map(({ lengths }) => lengths),
    warning: status === 'ok' ? null : `‘${before.name}’ ${name} 안에 ${biggest.isFromOriginal ? '원본보다 ' : ''}${biggest.change.toFixed(1)}° 꺾임이 새로 생깁니다. ${status === 'unresolved' ? '재단 전에 옆선을 곡선으로 다시 다듬거나 조정량을 줄여 주세요.' : '옆선이 매끈한지 확인해 주세요.'}`,
  };
}
