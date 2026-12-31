import type { SeamKind, SeamPair, SeamPart } from '../../shared/pattern';
import { length } from '../geometry';
import { reversed } from './shape';

/** More suggestions than this are no help. The user can still choose any line. */
const MOST = 6;

export const totalOf = (parts: readonly SeamPart[]) => parts.reduce((sum, { points, copies }) => sum + copies * length(points), 0);
const idOf = (parts: readonly SeamPart[]) => parts.map(({ pieceId, edgeIds }) => `${pieceId}/${edgeIds.join('+')}`).join(',');
export const pairOf = (kind: SeamKind, a: readonly SeamPart[], b: readonly SeamPart[]): SeamPair => ({ id: `${kind}:${idOf(a)}|${idOf(b)}`, kind, a, b });

/** The pairs whose ratio fits, the most equal lengths first. */
function fitting(pairs: readonly SeamPair[], [low, high]: readonly [number, number]): SeamPair[] {
  const rated = pairs.map((pair) => ({ pair, ratio: totalOf(pair.b) / totalOf(pair.a) }));
  const gap = (ratio: number) => 1 - Math.min(ratio, 1 / ratio);
  return rated.filter(({ ratio }) => ratio >= low && ratio <= high).sort((x, y) => gap(x.ratio) - gap(y.ratio)).slice(0, MOST).map(({ pair }) => pair);
}

const couples = <T>(items: readonly T[]): [T, T][] => items.flatMap((x, i) => items.slice(i + 1).map((y): [T, T] => [x, y]));

/** Two lines sewn along their whole length. Lines of one piece are only suggested when there is no other piece. */
export function straightOptions(kind: SeamKind, lines: readonly SeamPart[], share: number): SeamPair[] {
  const isOne = new Set(lines.map(({ pieceId }) => pieceId)).size === 1;
  return fitting(couples(lines).filter(([x, y]) => isOne || x.pieceId !== y.pieceId).map(([x, y]) => pairOf(kind, [x], [y])), [1 - share, 1 / (1 - share)]);
}

/** Two bodies and the cap of one sleeve. */
export function capOptions(armholes: readonly SeamPart[], caps: readonly SeamPart[], range: readonly [number, number]): SeamPair[] {
  const bodies = couples(armholes).filter(([x, y]) => x.pieceId !== y.pieceId)
    .map(([x, y]) => [x, { ...y, ...reversed(y) }]); // up the first body and down the other one
  return fitting(bodies.flatMap((armhole) => caps.map((cap) => pairOf('armhole-cap', armhole, [cap]))), range);
}

export const collarOptions = (neck: readonly SeamPart[], collars: readonly SeamPart[], range: readonly [number, number]): SeamPair[] =>
  fitting(collars.map((collar) => pairOf('neck-collar', neck, [collar])), range);
