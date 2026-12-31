import type { ConfirmedSeam, Pattern, PatternError, PatternPiece, Point, SeamKind, SeamLineRef, SeamPair, SeamPart } from '../../shared/pattern';
import { err, ok, type Result } from '../../shared/result';
import { distance, dot, last, length, sub } from '../geometry';
import { upDirection } from '../neck';
import { isUnconfirmed } from '../piece-kind';

/** Lines that differ more than this cannot be sewn together, whatever the user has chosen. */
const MAX_RATIO = 2;
const SAME_POINT = 1e-6;

const refuse = (message: string) => err({ code: 'invalid-adjustment', message } as const);

/** The points that the lines of a piece are read from: its outline, or its sewing line. */
function ringOf({ outline, edges }: PatternPiece): readonly Point[] {
  const first = edges[0]?.points[0];
  if (!first || outline.includes(first)) return outline.slice(0, -1);
  const points = edges.flatMap((edge) => edge.points).filter((p, i, all) => !i || distance(p, all[i - 1]!) > SAME_POINT);
  return points.length > 1 && distance(points[0]!, last(points)) <= SAME_POINT ? points.slice(0, -1) : points;
}

function placeIn(ring: readonly Point[], p: Point): number {
  const own = ring.indexOf(p);
  return own >= 0 ? own : ring.findIndex((other) => distance(other, p) <= SAME_POINT);
}

/** Null when the points are not one line of this piece. */
function refOf(piece: PatternPiece, { points, copies }: SeamPart): SeamLineRef | null {
  const ring = ringOf(piece), places = points.map((p) => placeIn(ring, p)), n = ring.length;
  if (places.length < 2 || places.includes(-1)) return null;
  const steps = places.slice(1).map((place, i) => (place - places[i]! + n) % n).filter((step) => step);
  const isForward = steps.every((step) => step < n / 2), isBackward = steps.every((step) => step > n / 2);
  if (!steps.length || isForward === isBackward) return null;
  const count = 1 + steps.reduce((sum, step) => sum + (isForward ? step : n - step), 0);
  if (count > n) return null;
  return { pieceId: piece.id, start: isForward ? places[0]! : last(places), count, of: n, copies, ...(isForward ? {} : { isReversed: true as const }) };
}

const placesOf = ({ start, count, of }: SeamLineRef) => Array.from({ length: count }, (_, i) => (start + i) % of);

/** Two lines that only meet at a corner share one point. */
export function sharesLine(x: SeamLineRef, y: SeamLineRef): boolean {
  if (x.pieceId !== y.pieceId || x.of !== y.of) return false;
  const places = new Set(placesOf(y));
  return placesOf(x).filter((place) => places.has(place)).length > 1;
}

/** The body is sewn to the left and to the right sleeve, or to one of several sleeves, but is drawn once. */
const isOnceOnly = (kind: SeamKind, side: 'a' | 'b') => kind !== 'armhole-cap' || side === 'b';

/** Whether both cannot be true, because a line would be sewn twice. */
export const contradicts = (one: ConfirmedSeam, other: ConfirmedSeam): boolean => (['a', 'b'] as const).some((x) => (['a', 'b'] as const).some((y) =>
  (isOnceOnly(one.kind, x) || isOnceOnly(other.kind, y)) && one[x].some((line) => other[y].some((next) => sharesLine(line, next)))));

function partFrom(pattern: Pattern, ref: SeamLineRef): SeamPart | null {
  const piece = pattern.pieces.find(({ id }) => id === ref.pieceId), ring = piece ? ringOf(piece) : [];
  if (!piece || ring.length !== ref.of || ref.count < 2 || ref.count > ref.of || !Number.isInteger(ref.start) || ref.start < 0 || ref.start >= ref.of) return null;
  const forward = placesOf(ref).map((i) => ring[i]!), points = ref.isReversed ? [...forward].reverse() : forward;
  const isOn = (p: Point) => forward.some((q) => distance(p, q) <= SAME_POINT);
  const edgeIds = piece.edges.filter((edge) => edge.points.every(isOn)).map(({ id }) => id);
  return { pieceId: piece.id, pieceName: piece.name, edgeIds, points, copies: ref.copies };
}

const idOf = (refs: readonly SeamLineRef[]) => refs.map(({ pieceId, start, count }) => `${pieceId}/${start}~${count}`).join(',');

/** The confirmed seams of this drawing. An answer for another size, or for a piece that is now drawn another way, is left out. */
export function confirmedPairs(pattern: Pattern, answers: readonly ConfirmedSeam[]): SeamPair[] {
  return answers.flatMap(({ kind, a, b }) => {
    const [first, second] = [a, b].map((refs) => refs.map((ref) => partFrom(pattern, ref)));
    const isFound = (parts: readonly (SeamPart | null)[] | undefined): parts is SeamPart[] => !!parts?.length && parts.every((part) => part);
    return isFound(first) && isFound(second) ? [{ id: `${kind}:${idOf(a)}|${idOf(b)}`, kind, a: first, b: second, isConfirmed: true as const }] : [];
  });
}

/** The places of the lines of a pair, to compare it with an answer. Null when a line skips points. */
export function answerOf(pattern: Pattern, { kind, a, b }: Pick<SeamPair, 'kind' | 'a' | 'b'>): ConfirmedSeam | null {
  const refs = [a, b].map((parts) => parts.map((part) => {
    const piece = pattern.pieces.find(({ id }) => id === part.pieceId);
    return piece ? refOf(piece, part) : null;
  }));
  return refs.every((side) => side.every((ref) => ref)) ? { kind, a: refs[0] as SeamLineRef[], b: refs[1] as SeamLineRef[] } : null;
}

/** Joins lines of one piece that follow each other. They all run with the outline here. */
function joined(refs: readonly SeamLineRef[]): SeamLineRef[] {
  for (const [i, line] of refs.entries()) {
    const next = refs.findIndex((other, j) => j !== i && other.pieceId === line.pieceId && other.copies === line.copies &&
      other.start === (line.start + line.count - 1) % line.of && line.count + other.count - 1 <= line.of);
    if (next >= 0) return joined([...refs.filter((_, j) => j !== i && j !== next), { ...line, count: line.count + refs[next]!.count - 1 }]);
  }
  return [...refs];
}

/** Seams run up from the hem, and a shoulder rises to the neck. An armhole runs up one body and down the other. */
function directed(pattern: Pattern, ref: SeamLineRef, isDown: boolean): SeamLineRef {
  const { isReversed: _, ...forward } = ref, piece = pattern.pieces.find(({ id }) => id === ref.pieceId)!; // `refOf` has found it
  const points = partFrom(pattern, forward)!.points;
  const isRising = dot(sub(last(points), points[0]!), upDirection(piece)) >= 0;
  return isRising === isDown ? { ...forward, isReversed: true } : forward;
}

function choiceProblem(pattern: Pattern, { kind, a, b }: ConfirmedSeam): string | null {
  if (a.some((line) => b.some((other) => sharesLine(line, other)))) return '양쪽에 같은 선을 골랐습니다. 서로 다른 두 선을 골라 주세요.';
  if (kind === 'armhole-cap' && (a.length > 2 || b.length > 1)) return '암홀은 앞판과 뒤판에서 한 선씩, 소매산은 한 선만 골라 주세요. 옆판이 있는 암홀은 아직 짝지을 수 없습니다.';
  const unread = kind === 'neck-collar' ? undefined : pattern.pieces.find((piece) => isUnconfirmed(piece) && [...a, ...b].some(({ pieceId }) => pieceId === piece.id));
  if (unread) return `‘${unread.name}’의 위아래를 먼저 확인해 주세요.`;
  const total = (refs: readonly SeamLineRef[]) => refs.reduce((sum, ref) => sum + ref.copies * length(partFrom(pattern, ref)!.points), 0);
  const ratio = total(a) / total(b);
  return ratio > MAX_RATIO || ratio < 1 / MAX_RATIO ? '두 선의 길이가 두 배 넘게 달라 함께 봉제할 수 없습니다. 고른 선을 확인해 주세요.' : null;
}

/** All answers with this one, or the reason in Korean why these lines cannot be a seam. */
export function confirm(pattern: Pattern, answers: readonly ConfirmedSeam[], choice: Pick<SeamPair, 'kind' | 'a' | 'b'>): Result<readonly ConfirmedSeam[], PatternError> {
  if (!choice.a.length || !choice.b.length) return refuse('함께 봉제할 선을 양쪽에서 하나 이상 골라 주세요.');
  const found = answerOf(pattern, choice);
  if (!found) return refuse('고른 선을 도면에서 찾을 수 없습니다. 선을 다시 골라 주세요.');
  const plain = (refs: readonly SeamLineRef[]) => joined(refs.map(({ isReversed: _, ...ref }) => ref));
  const lines = { kind: choice.kind, a: plain(found.a), b: plain(found.b) };
  const problem = choiceProblem(pattern, lines);
  if (problem) return refuse(problem);
  const answer = { ...lines, a: lines.a.map((ref, i) => directed(pattern, ref, choice.kind === 'armhole-cap' && i > 0)), b: lines.b.map((ref) => directed(pattern, ref, false)) };
  return ok([...answers.filter((other) => !contradicts(other, answer)), answer]);
}
