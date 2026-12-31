import type { Adjustment, PatternError, PatternSession, PieceLengthComparison, SingleAdjustment, SolutionPreview } from '../../shared/pattern';
import { err, ok, type Result } from '../../shared/result';
import { pieceLength } from './hem';
import { refusalOf } from './refusals';
import type { Draft } from './solutions';

type Compound = Extract<Adjustment, { kind: 'compound' }>;
type Change = (session: PatternSession, step: SingleAdjustment) => Result<Draft, PatternError>;

const NAMES: Readonly<Record<SingleAdjustment['kind'], string>> = {
  'raise-front-neck': '앞목 올리기', 'narrow-neck': '목너비 줄이기', 'match-collar': '카라 길이', 'change-length': '기장',
  'change-armhole': '암홀', 'change-width': '품·소매통', 'change-shoulder-slope': '어깨 경사', 'shift-shoulder-seam': '어깨선 위치',
  'change-body-balance': '앞뒤 기장 밸런스', 'change-sleeve-cap': '소매산 높이',
};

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
  const armhole = steps.find((step) => step.kind === 'change-armhole');
  const cap = steps.find((step) => step.kind === 'change-sleeve-cap');
  if (armhole && cap) {
    if (armhole.mm > 0 && cap.mm > 0) return '암홀을 키우면서 소매산을 함께 높이면 팔을 들기 더 어려워져 묶을 수 없습니다.';
    if (armhole.mm * cap.mm < 0) return '암홀 수정에서 소매산을 이미 함께 맞추므로, 같은 목적으로 소매산 높이를 중복해 묶을 수 없습니다. 하나를 먼저 가봉한 뒤 따로 조정해 주세요.';
  }
  return null;
}

const ARMHOLE_CAP_NOTE = '암홀 수정과 소매산 높이 수정을 함께 묶었습니다. 암홀 수정에서 소매산이 이미 조정되었는지와 최종 소매통·이세를 가봉에서 함께 확인해 주세요.';

/** Lengths of every piece named by a length change, from the first drawing to the last. */
function lengthsOf(before: PatternSession, after: PatternSession, previews: readonly SolutionPreview[]): PieceLengthComparison[] {
  const names = new Set(previews.flatMap(({ pieceLengths }) => pieceLengths.map(({ name }) => name)));
  return before.pattern.pieces.filter(({ name }) => names.has(name)).flatMap((piece) => {
    const next = after.pattern.pieces.find(({ id }) => id === piece.id);
    return next ? [{ name: piece.name, before: pieceLength(piece), after: pieceLength(next) }] : [];
  });
}

/** Applies every step to the drawing of the step before it, or none at all. */
export function applyCompound(before: PatternSession, adjustment: Compound, change: Change): Result<Omit<Draft, 'changedEdges'>, PatternError> {
  const { steps } = adjustment, problem = problemOf(steps);
  if (problem) return err({ code: 'invalid-adjustment', message: problem });
  const previews: Draft[] = [];
  for (const [i, step] of steps.entries()) {
    const session = previews.at(-1)?.after ?? before, result = change(session, step);
    if (!result.ok) {
      const reason = refusalOf(session.pattern, step) ?? result.error.message;
      return err({ ...result.error, message: `${i + 1}번째 수정(${NAMES[step.kind]})을 할 수 없습니다. ${reason} 묶음 전체를 적용하지 않았습니다.` });
    }
    previews.push(result.value);
  }
  const after = previews.at(-1)!.after; // there are at least two steps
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
      ...(steps.some(({ kind }) => kind === 'change-armhole') && steps.some(({ kind }) => kind === 'change-sleeve-cap') ? [ARMHOLE_CAP_NOTE] : []),
    ])],
    measured: previews.flatMap(({ measured = [] }) => measured),
  });
}
