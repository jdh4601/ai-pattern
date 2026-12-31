import type { Pattern, PatternSession, Point, SeamKind, SeamLengthChange, SeamPair, SeamStatus } from '../../shared/pattern';
import { rulesOf } from '../rules';
import { biggestTurn } from './length';
import { statusOf, type Limit } from './limits';
import { followed } from './walk';

/** Millimetres or degrees that are only rounding: a change that moves a seam less than this has left it alone. */
const LEFT_ALONE = 0.05;

/** The drawing that the seams of a kind are compared with, so that many small changes do not add up unnoticed. */
export function originOf(session: PatternSession, kind?: SeamKind): Pattern {
  return rulesOf(session).countsFromOriginal ? jointOriginOf(session, kind) : session.pattern;
}

/** Joints have counted from the opened drawing in every version with a number. */
function jointOriginOf({ pattern, baseline }: PatternSession, kind?: SeamKind): Pattern {
  if (!baseline) return pattern;
  const from = kind === 'shoulder' ? baseline.shoulder : kind === 'neck-collar' ? baseline.collar ?? baseline.original : baseline.original;
  return from.pattern;
}

/** The same seam in the drawing that it is compared with, or null when that is the drawing before this change. */
export function startOf(before: PatternSession, pair: SeamPair): { pattern: Pattern; pair: SeamPair } | null {
  return rulesOf(before).countsFromOriginal ? jointStartOf(before, pair) : null;
}

export function jointStartOf(before: PatternSession, pair: SeamPair): { pattern: Pattern; pair: SeamPair } | null {
  const pattern = jointOriginOf(before, pair.kind), start = pattern === before.pattern ? null : followed(before.pattern, pattern, pair);
  return start && { pattern, pair: start };
}

/** The difference since the opened drawing. A difference that this change leaves alone was told when it was made. */
export function gapSince(step: SeamLengthChange, whole: SeamLengthChange): SeamLengthChange {
  const earlier = whole.newGap - step.newGap;
  if (Math.abs(step.newGap) <= LEFT_ALONE || Math.abs(earlier) <= LEFT_ALONE) return step;
  return { ...whole, isFromOriginal: true, ...(Math.abs(whole.newGap) < Math.abs(earlier) ? { isCloser: true } : {}) };
}

/** Coming closer to the opened drawing is never refused, however far away it still is. */
export function judgeGap({ newGap, isCloser }: Pick<SeamLengthChange, 'newGap' | 'isCloser'>, limit: Limit): SeamStatus {
  const status = statusOf(newGap, limit);
  return isCloser && status === 'unresolved' ? 'warning' : status;
}

export interface Bend { change: number; isFromOriginal?: true; isCloser?: true }

/** The largest new corner inside a line since the opened drawing. The three lines have the same points, before and after the changes. */
export function bendSince(from: readonly Point[] | undefined, before: readonly Point[], after: readonly Point[]): Bend {
  const step = biggestTurn(before, after);
  if (!from || step <= LEFT_ALONE) return { change: step };
  const earlier = biggestTurn(from, before), whole = biggestTurn(from, after);
  if (earlier <= LEFT_ALONE) return { change: step };
  return { change: whole, isFromOriginal: true, ...(whole < earlier ? { isCloser: true } : {}) };
}

export const largestBend = (bends: readonly Bend[]): Bend => bends.reduce((a, b) => (b.change > a.change ? b : a), { change: 0 });

export function judgeBend({ change, isCloser }: Bend, limit: Limit): SeamStatus {
  const status = statusOf(change, limit);
  return isCloser && status === 'unresolved' ? 'warning' : status;
}
