import { formatCm } from '../../shared/measure';
import type {
  MeasuredSeam, Pattern, PatternSession, SeamCheck, SeamKind, SeamLength, SeamLengthChange, SeamPair, SeamPart, SeamQuestion, SeamStatus,
} from '../../shared/pattern';
import { length } from '../geometry';
import { findSeams, type SeamFindings } from './pairs';
import { followed, sectionsOf, walk } from './walk';

/**
 * New differences in millimetres that need a warning and that must not be cut, as the pattern maker set them for
 * woven fabric in docs/pattern-cad/rounds/plan-maker.md. Knits allow more, but the file does not name the fabric.
 */
type Limit = readonly [warning: number, unresolved: number];
const SEAM: Limit = [1, 2], COLLAR: Limit = [1, 1.5];
const ROUNDING = 0.05;

export const SEAM_NAMES: Readonly<Record<SeamKind, string>> = {
  side: '옆선', shoulder: '어깨선', 'armhole-cap': '암홀과 소매산', 'neck-collar': '목둘레와 카라',
  underarm: '소매 옆선', inseam: '바지 안쪽 옆선(인심)', outseam: '바지 바깥쪽 옆선(아웃심)',
};

const total = (parts: readonly SeamPart[]) => parts.reduce((sum, { points, copies }) => sum + copies * length(points), 0);
const compare = (a: number, b: number): SeamLength => ({ a, b, difference: b - a, ratio: b / a });
const measure = ({ a, b }: SeamPair) => compare(total(a), total(b));

export const statusOf = (value: number, [warning, unresolved]: Limit, tolerance = ROUNDING): SeamStatus =>
  (Math.abs(value) > unresolved + tolerance ? 'unresolved' : Math.abs(value) > warning + tolerance ? 'warning' : 'ok');
const worst = (statuses: readonly SeamStatus[]): SeamStatus =>
  (statuses.includes('unresolved') ? 'unresolved' : statuses.includes('warning') ? 'warning' : 'ok');

/** A collar is 2 lines long when it is drawn up to its fold. */
function find({ pattern, measurements }: PatternSession): SeamFindings {
  const attach = pattern.pieces.flatMap(({ edges }) => edges).find(({ role }) => role === 'collar-attach');
  return findSeams(pattern, measurements.ok && attach ? Math.round(measurements.value.collarLength / length(attach.points)) : 1);
}

const isCutLine = (pattern: Pattern, { a, b }: SeamPair) => [...a, ...b].some(({ pieceId, points }) =>
  pattern.pieces.find(({ id }) => id === pieceId)!.outline.includes(points[0]!)); // the pair was found in this pattern

/** Every seam that the drawing proves, with its lengths, and the reasons for those that it does not prove. */
export function measureSeams(session: PatternSession): { seams: readonly MeasuredSeam[]; questions: readonly SeamQuestion[] } {
  const { pairs, questions } = find(session);
  const seams = pairs.map((pair): MeasuredSeam => ({
    pair, length: measure(pair), isCuttingLine: isCutLine(session.pattern, pair),
    sections: (sectionsOf(session.pattern, walk(session.pattern, pair)) ?? []).map(([a, b]) => compare(a, b)),
  }));
  return { seams, questions };
}

const changeOf = (before: SeamLength, after: SeamLength): SeamLengthChange => ({ before, after, newGap: after.difference - before.difference });

function checkSeam(before: Pattern, after: Pattern, pair: SeamPair): SeamCheck | null {
  const next = followed(before, after, pair);
  if (!next) return null;
  const isCollar = pair.kind === 'neck-collar';
  const plain = changeOf(measure(pair), measure(next));
  const seam = isCollar ? { ...plain, newGap: plain.after.b - plain.after.a * plain.before.ratio } : plain;
  const walked = walk(before, pair);
  const following = followed(before, after, walked.pair)!; // it has the same lines as `pair`
  const old = sectionsOf(before, walked), now = sectionsOf(after, { ...walked, pair: following });
  const sections = old && now ? old.map(([a, b], i) => changeOf(compare(a, b), compare(...now[i]!))) : [];
  const status = worst([statusOf(seam.newGap, isCollar ? COLLAR : SEAM), ...sections.map(({ newGap }) => statusOf(newGap, SEAM))]);
  if (old && now) return { pair, ...seam, sections, status };
  return { pair, ...seam, sections, status: worst([status, 'warning']), note: '노치가 봉제선에서 벗어나 노치 사이의 길이를 비교하지 못했습니다.' };
}

function changedPieces(before: Pattern, after: Pattern): ReadonlySet<string> {
  return new Set(before.pieces.filter((piece) => {
    const next = after.pieces.find(({ id }) => id === piece.id);
    return !next || next.outline.length !== piece.outline.length ||
      piece.outline.some((p, i) => p.x !== next.outline[i]!.x || p.y !== next.outline[i]!.y);
  }).map(({ id }) => id));
}

export interface SeamReport { seams: readonly SeamCheck[]; seamQuestions: readonly SeamQuestion[] }

/** Compares the seams of two versions of one drawing. */
export function checkSeams(before: PatternSession, after: PatternSession): SeamReport {
  const { pairs, questions } = find(before);
  const changed = changedPieces(before.pattern, after.pattern);
  const checked = pairs.map((pair) => ({ pair, check: checkSeam(before.pattern, after.pattern, pair) }));
  const lost = checked.filter(({ check }) => !check).map(({ pair: { kind, a, b } }): SeamQuestion =>
    ({ kind, reason: '수정한 뒤 봉제선을 다시 찾지 못해 길이를 비교하지 못했습니다.', candidates: [...a, ...b] }));
  return {
    seams: checked.flatMap(({ check }) => check ?? []),
    seamQuestions: [...questions.filter(({ candidates }) => !candidates.length || candidates.some(({ pieceId }) => changed.has(pieceId))), ...lost],
  };
}

const namesOf = (parts: readonly SeamPart[]) => [...new Set(parts.map(({ pieceName }) => `‘${pieceName}’`))].join('·');

/** One sentence for every seam that no longer fits. */
export const seamWarnings = ({ seams }: SeamReport): string[] => seams.filter(({ status }) => status !== 'ok').map(({ pair, newGap, sections, note }) => {
  const largest = [newGap, ...sections.map((section) => section.newGap)].reduce((x, y) => (Math.abs(y) > Math.abs(x) ? y : x));
  const where = `${SEAM_NAMES[pair.kind]}(${namesOf(pair.a)}와 ${namesOf(pair.b)})`;
  return note && statusOf(largest, SEAM) === 'ok' ? `${where}: ${note}`
    : `${where}의 길이 차이가 새로 ${formatCm(Math.abs(largest))}cm 생깁니다. 맞물리는 조각을 함께 고쳐 주세요.`;
});
