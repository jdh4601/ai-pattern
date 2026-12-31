import type { ConfirmedSeam, PatternSession, SeamKind, SeamLineRef, SeamPair, SeamPart } from '../../shared/pattern';
import { length } from '../geometry';
import { measureSeams, SEAM_NAMES } from './check';
import { answerOf, confirmedPairs, contradicts, sharesLine } from './confirmed';

/** Sewn lines seldom differ more than this share. The pattern maker set it in rounds/M1-maker-1.md. */
const USUAL_SHARE = 0.05;

const namesOf = (parts: readonly SeamPart[]) => [...new Set(parts.map(({ pieceName }) => `‘${pieceName}’`))].join('·');

/** Every line of the one lies on a line of the other. */
const covers = (some: readonly SeamLineRef[], all: readonly SeamLineRef[]) => some.every((line) => all.some((other) => sharesLine(line, other)));
const isSame = (x: ConfirmedSeam, y: ConfirmedSeam) =>
  x.kind === y.kind && (['a', 'b'] as const).every((side) => covers(x[side], y[side]) && covers(y[side], x[side]));

/** What to ask before these lines become a seam: seams that would lose a line, and lengths that hardly fit. */
export function cautionsFor(session: PatternSession, kind: SeamKind, a: readonly SeamPart[], b: readonly SeamPart[]): readonly string[] {
  const choice = answerOf(session.pattern, { kind, a, b });
  if (!choice) return []; // confirmSeam gives the reason
  const lost = measureSeams(session).seams.filter(({ pair }) => {
    const known = answerOf(session.pattern, pair);
    return known && contradicts(known, choice) && !isSame(known, choice);
  });
  const taken = lost.map(({ pair }) => `고른 선은 이미 ${SEAM_NAMES[pair.kind]}(${namesOf(pair.a)}와 ${namesOf(pair.b)}) 짝에 있습니다. 바꾸면 이 짝은 더 이상 검사하지 않습니다.`);
  const total = (parts: readonly SeamPart[]) => parts.reduce((sum, { points, copies }) => sum + copies * length(points), 0);
  const [first, second] = [total(a), total(b)], gap = Math.abs(first - second), share = gap / Math.max(first, second);
  const uneven = kind !== 'neck-collar' && share > USUAL_SHARE
    ? [`두 쪽의 길이가 ${gap.toFixed(1)}mm(${(100 * share).toFixed(1)}%) 다릅니다. 함께 봉제하는 선이 맞는지 확인해 주세요.`] : [];
  return [...new Set([...taken, ...uneven])];
}

/** All confirmed seams without this one. */
export function removeSeam({ pattern, options }: PatternSession, pair: SeamPair): readonly ConfirmedSeam[] {
  return (options.seamPairs ?? []).filter((answer) => !confirmedPairs(pattern, [answer]).some(({ id }) => id === pair.id));
}
