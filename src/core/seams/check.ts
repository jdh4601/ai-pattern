import { formatCm } from '../../shared/measure';
import type {
  MeasuredSeam, Pattern, PatternSession, SeamCheck, SeamKind, SeamLength, SeamLengthChange, SeamOverview, SeamPair, SeamPart, SeamQuestion,
} from '../../shared/pattern';
import { length } from '../geometry';
import { COLLAR, judgeCollar } from './collar';
import { easingOf, jointsSince } from './kink';
import { statusOf, worst, type Limit } from './limits';
import { findSeams, type SeamFindings } from './pairs';
import { bendSince, gapSince, judgeBend, jointStartOf, judgeGap, largestBend, startOf } from './since';
import { uncheckedSeams } from './unchecked';
import { followed, sectionsOf, unmatchedOf, walk, type Walk } from './walk';

/** Set by the pattern maker for woven fabric in rounds/plan-maker.md. Knits allow more, but the file does not name the fabric. */
export const SEAM: Limit = [1, 2];

export const SEAM_NAMES: Readonly<Record<SeamKind, string>> = {
  side: '옆선', shoulder: '어깨선', 'armhole-cap': '암홀과 소매산', 'neck-collar': '목둘레와 카라',
  underarm: '소매 옆선', inseam: '바지 안쪽 옆선(인심)', outseam: '바지 바깥쪽 옆선(아웃심)',
};

const total = (parts: readonly SeamPart[]) => parts.reduce((sum, { points, copies }) => sum + copies * length(points), 0);
const compare = (a: number, b: number): SeamLength => ({ a, b, difference: b - a, ratio: b / a });
const measure = ({ a, b }: SeamPair) => compare(total(a), total(b));

/** A collar is 2 lines long when it is drawn up to its fold. */
function find({ pattern, measurements, options }: PatternSession): SeamFindings {
  const attach = pattern.pieces.flatMap(({ edges }) => edges).find(({ role }) => role === 'collar-attach');
  return findSeams(pattern, measurements.ok && attach ? Math.round(measurements.value.collarLength / length(attach.points)) : 1, options.seamPairs);
}

export const provenSeams = (session: PatternSession): readonly SeamPair[] => find(session).pairs;

const isCutLine = (pattern: Pattern, { a, b }: SeamPair) => [...a, ...b].some(({ pieceId, points }) =>
  pattern.pieces.find(({ id }) => id === pieceId)!.outline.includes(points[0]!)); // the pair was found in this pattern

/** Every seam that the drawing proves, with its lengths, and the reasons for those that it does not prove. */
export function measureSeams(session: PatternSession): Required<SeamOverview> {
  const { pairs, questions } = find(session);
  const seams = pairs.map((pair): MeasuredSeam => {
    const walked = walk(session.pattern, pair);
    return {
      pair, length: measure(pair), isCuttingLine: isCutLine(session.pattern, pair), unmatchedNotches: unmatchedOf(session.pattern, walked),
      sections: (sectionsOf(session.pattern, walked) ?? []).map(([a, b]) => compare(a, b)),
    };
  });
  return { seams, questions, unchecked: uncheckedSeams(session.pattern, pairs) };
}

const changeOf = (before: SeamLength, after: SeamLength): SeamLengthChange => ({ before, after, newGap: after.difference - before.difference });

/** Degrees inside a seam that should run smoothly, set by the pattern maker in rounds/plan-maker.md. */
const BEND: Limit = [2, 3];
const SMOOTH: ReadonlySet<SeamKind> = new Set(['side', 'underarm', 'inseam', 'outseam']);

function bendOf(from: SeamPair | undefined, pair: SeamPair, next: SeamPair): Pick<SeamCheck, 'bend'> {
  if (!SMOOTH.has(pair.kind)) return {};
  const now = [...next.a, ...next.b], start = from && [...from.a, ...from.b];
  const bend = largestBend([...pair.a, ...pair.b].map(({ points }, i) => bendSince(start?.[i]!.points, points, now[i]!.points)));
  return { bend: { ...bend, status: judgeBend(bend, BEND) } };
}

/** The lengths between the notches of `walked` in two drawings, or null when a notch has left its seam. */
function sectionChanges(from: Pattern, start: SeamPair, after: Pattern, next: SeamPair, walked: Walk): SeamLengthChange[] | null {
  const old = sectionsOf(from, { ...walked, pair: start }), now = sectionsOf(after, { ...walked, pair: next });
  return old && now && old.map(([a, b], i) => changeOf(compare(a, b), compare(...now[i]!)));
}

/** The collar keeps the ratio that it had, so its difference is measured from there. */
const collarGap = ({ before, after }: SeamLengthChange): SeamLengthChange => ({ before, after, newGap: after.b - after.a * before.ratio });

function checkCollar(pair: SeamPair, step: SeamLengthChange, whole: SeamLengthChange | null, collarRatio?: number): SeamCheck {
  if (collarRatio !== undefined) {
    const newGap = step.after.b - step.after.a * collarRatio;
    return { pair, ...step, newGap, sections: [], joints: [], status: statusOf(newGap, COLLAR) };
  }
  const own = collarGap(step), seam = whole ? gapSince(own, collarGap(whole)) : own, { status, ...note } = judgeCollar(seam);
  return { pair, ...seam, sections: [], joints: [], ...note, status: seam.isCloser && status === 'unresolved' ? 'warning' : status };
}

function checkSeam(session: PatternSession, after: Pattern, pair: SeamPair, collarRatio?: number): SeamCheck | null {
  const before = session.pattern, next = followed(before, after, pair), start = startOf(session, pair);
  if (!next) return null;
  const step = changeOf(measure(pair), measure(next)), whole = start && changeOf(measure(start.pair), measure(next));
  if (pair.kind === 'neck-collar') return checkCollar(pair, step, whole, collarRatio);
  const plain = whole ? gapSince(step, whole) : step;
  const walked = walk(before, pair), following = followed(before, after, walked.pair)!; // it has the same lines as `pair`
  const own = sectionChanges(before, walked.pair, after, following, walked);
  const from = own && start && followed(before, start.pattern, walked.pair);
  const all = from && sectionChanges(start.pattern, from, after, following, walked);
  const sections = (own ?? []).map((section, i) => (all ? gapSince(section, all[i]!) : section));
  const joints = jointsSince(jointStartOf(session, pair)?.pattern ?? before, before, after, pair, next);
  const status = worst([...[plain, ...sections].map((change) => judgeGap(change, SEAM)), ...joints.map((joint) => joint.status)]);
  const found = { ...bendOf(start?.pair, pair, next), unmatchedNotches: unmatchedOf(before, walked) };
  if (own) return { pair, ...plain, sections, joints, ...found, status };
  return { pair, ...plain, sections, joints, ...found, status: worst([status, 'warning']), note: '노치가 봉제선에서 벗어나 노치 사이의 길이를 비교하지 못했습니다.' };
}

function changedPieces(before: Pattern, after: Pattern): ReadonlySet<string> {
  return new Set(before.pieces.filter((piece) => {
    const next = after.pieces.find(({ id }) => id === piece.id);
    return !next || next.outline.length !== piece.outline.length ||
      piece.outline.some((p, i) => p.x !== next.outline[i]!.x || p.y !== next.outline[i]!.y);
  }).map(({ id }) => id));
}

export interface SeamReport { seams: readonly SeamCheck[]; seamQuestions: readonly SeamQuestion[] }

/** Compares the seams of two versions of one drawing. `collarRatio` is the ratio to the neck that the user asked for. */
export function checkSeams(before: PatternSession, after: PatternSession, collarRatio?: number): SeamReport {
  const { pairs, questions } = find(before);
  const changed = changedPieces(before.pattern, after.pattern);
  const checked = pairs.map((pair) => ({ pair, check: checkSeam(before, after.pattern, pair, collarRatio) }));
  const lost = checked.filter(({ check }) => !check).map(({ pair: { kind, a, b } }): SeamQuestion =>
    ({ kind, reason: '수정한 뒤 봉제선을 다시 찾지 못해 길이를 비교하지 못했습니다.', candidates: [...a, ...b] }));
  return {
    seams: checked.flatMap(({ check }) => check ?? []),
    seamQuestions: [...questions.filter(({ candidates }) => !candidates.length || candidates.some(({ pieceId }) => changed.has(pieceId))), ...lost],
  };
}

const namesOf = (parts: readonly SeamPart[]) => [...new Set(parts.map(({ pieceName }) => `‘${pieceName}’`))].join('·');

function lengthWarning(whole: SeamCheck, where: string): string | null {
  const { pair, sections, note } = whole;
  if (pair.kind === 'neck-collar') return note ? `${where}: ${note}` : null;
  const largest = [whole, ...sections].reduce((x, y) => (Math.abs(y.newGap) > Math.abs(x.newGap) ? y : x)), size = formatCm(Math.abs(largest.newGap));
  if (statusOf(largest.newGap, SEAM) === 'ok') return note ? `${where}: ${note}` : null;
  if (largest.isCloser) return `${where}의 길이 차이가 줄었지만 아직 원본보다 ${size}cm 다릅니다. 맞물리는 조각을 함께 고쳐 주세요.`;
  return `${where}의 길이 차이가 ${largest.isFromOriginal ? `원본보다 ${size}cm 달라집니다` : `새로 ${size}cm 생깁니다`}. 맞물리는 조각을 함께 고쳐 주세요.`;
}

const placeOf = ({ pair }: SeamCheck) => `${SEAM_NAMES[pair.kind]}(${namesOf(pair.a)}와 ${namesOf(pair.b)})`;

/** The new differences in length, which are part of `seamWarnings`. */
export const lengthWarnings = ({ seams }: Pick<SeamReport, 'seams'>): string[] =>
  [...new Set(seams.filter(({ status }) => status !== 'ok').flatMap((seam) => lengthWarning(seam, placeOf(seam)) ?? []))];

/** Said before anything else, because a sleeve that does not fit its armhole cannot be sewn. */
export const unsewableWarnings = ({ seams }: Pick<SeamReport, 'seams'>): string[] =>
  (seams.some(({ pair, sections, ...whole }) => pair.kind === 'armhole-cap' && [whole, ...sections].some(({ newGap }) => statusOf(newGap, SEAM) === 'unresolved'))
    ? [`이대로는 봉제할 수 없습니다. 암홀과 소매산의 길이 차이가 기준인 ${SEAM[1]}mm를 넘습니다. 소매를 먼저 맞춰 주세요.`] : []);

/** Kinks of more than 3° inside a seam. They are not refused, but settled before cutting. `told` are pieces that have their own sentence. */
export const bendWarnings = (seams: readonly SeamCheck[], told: readonly string[]): string[] => [...new Set(seams
  .filter(({ pair, bend }) => bend?.status === 'unresolved' && ![...pair.a, ...pair.b].some(({ pieceName }) => told.includes(pieceName)))
  .map((seam) => `${placeOf(seam)} 안에 ${seam.bend!.isFromOriginal ? '원본보다 ' : ''}${seam.bend!.change.toFixed(1)}° 꺾임이 새로 생깁니다. 재단 전에 봉제선을 곡선으로 다시 다듬거나 조정량을 줄여 주세요.`))];

/** What no longer fits. Both sides of a garment give the same sentence, which is said once. */
export const seamWarnings = ({ seams }: SeamReport): string[] => [...new Set(seams.filter(({ status }) => status !== 'ok').flatMap((seam) => {
  const where = placeOf(seam);
  const kinks = seam.joints.filter(({ status }) => status !== 'ok').map(({ at, change, isFromOriginal, ...angles }) => easingOf(angles)
    ? `${where}: ${at}의 이음각이 ${isFromOriginal ? '원본의 ' : ''}${angles.before.toFixed(1)}°에서 ${angles.after.toFixed(1)}°로 바뀌어 ${easingOf(angles) === 'straight' ? '거의 곧게 됩니다' : '더 완만해집니다'}. 의도한 모양인지 확인해 주세요.`
    : `${where}: 봉제했을 때 ${at}에 ${isFromOriginal ? '원본보다 ' : ''}${Math.abs(change).toFixed(1)}° 꺾임이 새로 생깁니다. 이음선을 자연스럽게 다듬어 주세요.`);
  return [lengthWarning(seam, where) ?? [], kinks].flat();
}))];
