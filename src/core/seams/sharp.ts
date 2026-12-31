import type { PatternSession } from '../../shared/pattern';
import { checkSeams, SEAM_NAMES } from './check';
import { checkLengthSides } from './length';
import { statusOf } from './limits';
import { originOf, type Bend } from './since';

/** Degrees of a new corner inside a side seam beyond which it is refused, like the angle of a joint. */
const SHARP = 5;

const isSharp = ({ change, isCloser }: Bend) => !isCloser && statusOf(change, [SHARP, SHARP]) === 'unresolved';

/** Why the sides of the changed pieces are bent too much, or null. Corners of the opened drawing do not count. */
export function sharpProblem(before: PatternSession, after: PatternSession): string | null {
  const original = originOf(before);
  const sides = before.pattern.pieces.flatMap((piece) => {
    const next = after.pattern.pieces.find(({ id }) => id === piece.id);
    if (!next) return [];
    const { name, bend } = checkLengthSides(piece, next, original.pieces.find(({ id }) => id === piece.id));
    return [{ place: `‘${piece.name}’ ${name}`, bend }];
  });
  // The user can have confirmed a seam of a piece whose sides cannot be read.
  const seams = checkSeams(before, after).seams.flatMap(({ pair, bend }) => (bend ? [{ place: `‘${pair.a[0]!.pieceName}’와 ‘${pair.b[0]!.pieceName}’의 ${SEAM_NAMES[pair.kind]}`, bend }] : []));
  const [worst] = [...sides, ...seams].filter(({ bend }) => isSharp(bend)).sort((a, b) => b.bend.change - a.bend.change);
  if (!worst) return null;
  const size = `${worst.bend.change.toFixed(1)}°`;
  return `${worst.place} 안${worst.bend.isFromOriginal ? `의 꺾임이 원본보다 ${size} 커져` : `에 ${size} 꺾임이 새로 생겨`} 기준(${SHARP}°)을 넘습니다.`;
}
