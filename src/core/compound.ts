import type { Adjustment, PatternError, PatternSession, PieceLengthComparison, SingleAdjustment, SolutionPreview } from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import { pieceLength } from './hem';
import type { Measured } from './measured-notes';
import { refusalOf } from './refusals';
import { rulesOf } from './rules';
import { checkSeams } from './seams/check';
import type { Draft } from './solutions';

type Compound = Extract<Adjustment, { kind: 'compound' }>;
type Change = (session: PatternSession, step: SingleAdjustment, first: PatternSession) => Result<Draft, PatternError>;

const NAMES: Readonly<Record<SingleAdjustment['kind'], string>> = {
  'raise-front-neck': '앞목 올리기', 'narrow-neck': '목너비 줄이기', 'match-collar': '카라 길이', 'change-length': '기장',
  'change-armhole': '암홀', 'change-width': '품·소매통', 'change-shoulder-slope': '어깨 경사', 'shift-shoulder-seam': '어깨선 위치',
  'change-body-balance': '앞뒤 기장 밸런스', 'change-sleeve-cap': '소매산 높이',
};

const isCap = ({ kind }: SingleAdjustment) => kind === 'change-sleeve-cap';
const isSleeveWidth = (step: SingleAdjustment) => step.kind === 'change-width' && step.part === 'sleeve';
/** These fit the cap to the armhole, so they come after every step that changes the armhole. */
const fitsCap = (step: SingleAdjustment) => isCap(step) || isSleeveWidth(step);

/** What a step changes. Without names it is the whole garment. */
function piecesOf(step: SingleAdjustment): readonly string[] {
  if ('pieceNames' in step) return step.pieceNames;
  return step.kind === 'change-width' ? step.pieces.map(({ pieceName }) => pieceName) : [];
}

function isRepeated(a: SingleAdjustment, b: SingleAdjustment): boolean {
  if (a.kind !== b.kind) return false;
  const names = piecesOf(b);
  return !names.length || piecesOf(a).some((name) => names.includes(name));
}

/** Combinations that the pattern maker rules out in rounds/fit-rules-maker.md and M1F-maker-1.md. */
function problemOf(steps: readonly SingleAdjustment[]): string | null {
  if (!Array.isArray(steps) || steps.length < 2 || steps.length > 4) return '한 번에 묶을 수 있는 수정은 2~4개입니다.';
  if (steps.some((step, i) => steps.slice(i + 1).some((other) => isRepeated(step, other)))) return '같은 부위의 같은 수정을 두 번 묶을 수 없습니다. 조정량을 하나로 합쳐 주세요.';
  if (steps.some((step) => isSleeveWidth(step) && steps.some((other) => isCap(other) && piecesOf(other).some((name) => piecesOf(step).includes(name))))) {
    return '소매통을 바꾸면 소매산 높이가 암홀 길이에 맞춰 정해지므로 소매통과 소매산 높이를 함께 정할 수 없습니다. 둘 중 하나만 골라 주세요. 묶음 전체를 적용하지 않았습니다.';
  }
  const armhole = steps.find((step) => step.kind === 'change-armhole');
  const cap = steps.find((step) => step.kind === 'change-sleeve-cap');
  if (armhole && cap) {
    if (armhole.mm > 0 && cap.mm > 0) return '암홀을 키우면서 소매산을 함께 높이면 팔을 들기 더 어려워져 묶을 수 없습니다.';
    if (armhole.mm < 0 && cap.mm > 0) return '암홀을 줄이는 수정과 소매산을 높이는 수정은 둘 다 소매통을 줄여 함께 묶을 수 없습니다. 하나를 먼저 가봉한 뒤 따로 조정해 주세요.';
  }
  return null;
}

const ARMHOLE_CAP_NOTE = '암홀 수정과 소매산 높이 수정을 함께 묶었습니다. 암홀 수정에서 소매산이 이미 조정되었는지와 최종 소매통·이세를 가봉에서 함께 확인해 주세요.';

const isArmhole = ({ kind }: SingleAdjustment) => kind === 'change-armhole';

/** The caps come last, because their length follows from the armhole that the other steps leave. */
const inOrder = (steps: readonly SingleAdjustment[]) =>
  steps.map((step, i) => ({ step, place: i + 1 })).sort((a, b) => Number(fitsCap(a.step)) - Number(fitsCap(b.step)));

/** A sleeve that is not named stays as it was, so the armhole of another step can leave it too long or too short. */
function capProblem(before: PatternSession, after: PatternSession): string | null {
  const seam = checkSeams(before, after).seams.find(({ pair, status }) => pair.kind === 'armhole-cap' && status === 'unresolved');
  return seam ? `묶은 수정을 모두 적용하면 ‘${seam.pair.b[0]!.pieceName}’의 소매산이 바뀐 암홀과 맞지 않습니다. 소매 조각을 모두 지정하거나 암홀 조정량을 줄여 주세요. 묶음 전체를 적용하지 않았습니다.` : null;
}

/** Lengths of every piece named by a length change, from the first drawing to the last. */
function lengthsOf(before: PatternSession, after: PatternSession, previews: readonly SolutionPreview[]): PieceLengthComparison[] {
  const names = new Set(previews.flatMap(({ pieceLengths }) => pieceLengths.map(({ name }) => name)));
  return before.pattern.pieces.filter(({ name }) => names.has(name)).flatMap((piece) => {
    const next = after.pattern.pieces.find(({ id }) => id === piece.id);
    return next ? [{ name: piece.name, before: pieceLength(piece), after: pieceLength(next) }] : [];
  });
}

/** A later step may undo what an earlier one does, so only the whole compound is compared with the opened drawing. */
function alone(session: PatternSession): PatternSession {
  if (!rulesOf(session).countsFromOriginal) return session;
  const { baseline: _, ...rest } = session;
  return rest;
}

/** The earlier steps may have fitted a cap to a new armhole, so its last height is compared with the amount that was asked for. */
const askedCaps = (steps: readonly SingleAdjustment[]): Measured[] =>
  steps.flatMap((step) => (step.kind === 'change-sleeve-cap' ? [{ kind: 'cap-asked' as const, mm: step.mm, pieceNames: step.pieceNames }] : []));

/** Applies every step to the drawing of the step before it, or none at all. */
export function applyCompound(before: PatternSession, adjustment: Compound, change: Change): Result<Omit<Draft, 'changedEdges'>, PatternError> {
  const problem = problemOf(adjustment.steps);
  if (problem) return err({ code: 'invalid-adjustment', message: problem });
  const ordered = inOrder(adjustment.steps), steps = ordered.map(({ step }) => step), previews: Draft[] = [];
  for (const { step, place } of ordered) {
    const session = previews.length ? alone(previews.at(-1)!.after) : before, result = change(session, step, before);
    if (!result.ok) {
      const reason = refusalOf(session.pattern, step) ?? result.error.message;
      return err({ ...result.error, message: `${place}번째 수정(${NAMES[step.kind]})을 할 수 없습니다. ${reason} 묶음 전체를 적용하지 않았습니다.` });
    }
    previews.push(result.value);
  }
  const after = previews.at(-1)!.after; // there are at least two steps
  const hasCap = steps.some(isCap), hasArmhole = steps.some(isArmhole);
  const measured = [...askedCaps(steps), ...previews.flatMap((preview) => preview.measured ?? [])], isCapFitted = measured.some(({ kind }) => kind === 'sleeve-cap' || kind === 'sleeve-width');
  const mismatch = isCapFitted ? capProblem(before, after) : null;
  if (mismatch) return err({ code: 'invalid-geometry', message: mismatch });
  const width = previews.filter((preview) => preview.width), armhole = previews.find((preview) => preview.armhole);
  return ok({
    adjustment, before, after, pieceLengths: lengthsOf(before, after, previews),
    measurementsBefore: before.measurements.ok ? before.measurements.value : null,
    measurementsAfter: after.measurements.ok ? after.measurements.value : null,
    // These compare one step only. Other steps do not touch a width, but they can change the armhole, which the seams show.
    ...(width.length === 1 ? { width: width[0]!.width } : {}),
    ...(armhole === previews[0] && armhole?.armhole && !steps.slice(1).some(({ kind }) => kind.includes('shoulder') || kind === 'change-body-balance' || kind === 'change-sleeve-cap')
      ? { armhole: armhole.armhole } : {}),
    warnings: [...new Set([
      ...previews.flatMap(({ warnings }) => warnings),
      ...(hasCap && hasArmhole ? [ARMHOLE_CAP_NOTE] : []),
    ])],
    // The last steps have fitted the caps to what the other steps left.
    measured: measured.filter(({ kind }) => !isCapFitted || (kind !== 'cap-left' && kind !== 'cap-gap')),
  });
}
