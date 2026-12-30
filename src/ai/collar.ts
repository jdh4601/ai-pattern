/**
 * When a collar may be resized (docs/pattern-cad/rounds/collar-rule-maker.md).
 * A difference in the drawing is often designed, so only the user can set the target.
 */
import type { Clarification, PatternContext, SolutionAdvice, SolutionProposal, SymptomAnalysis } from '../shared/ai';
import type { Adjustment, Measurements } from '../shared/pattern';

type CollarLengths = Pick<Measurements, 'neckTotal' | 'collarLength'>;

/** The collar length as a share of the neckline, or `keep` when the user wants it unchanged or cannot tell. */
export type CollarTarget = number | 'keep';

const TOLERANCE_MM = 1.5;
/** The app's own question is repeated in front of an answer, so its numbers are not the user's words. */
const QUESTION_START = '카라 달림선이 목둘레의';

const percent = (ratio: number): string => `${Number((ratio * 100).toFixed(1))}%`;
const ratioOf = ({ neckTotal, collarLength }: CollarLengths): number => collarLength / neckTotal;
const halfway = (lengths: CollarLengths): number => (1 + ratioOf(lengths)) / 2;

export const collarQuestion = (lengths: CollarLengths): Clarification | undefined => {
  const { neckTotal, collarLength } = lengths;
  if (Math.abs(neckTotal - collarLength) <= TOLERANCE_MM) return undefined;
  const isShort = collarLength < neckTotal;
  return {
    question: [
      `${QUESTION_START} ${percent(ratioOf(lengths))}입니다(${collarLength.toFixed(1)}mm / ${neckTotal.toFixed(1)}mm).`,
      isShort ? '카라를 늘려 다는 설계일 수 있습니다.' : '일부러 둔 차이일 수 있습니다.',
      '어느 길이로 맞출까요? 원하는 비율은 입력창에 직접 써도 됩니다.',
    ].join(' '),
    options: [
      `지금 비율 유지 (${isShort ? '늘려 다는 카라입니다' : '일부러 둔 차이입니다'})`,
      '목둘레와 같게 100% (늘어나지 않는 원단입니다)',
      `가봉용으로 차이의 절반만 (${percent(halfway(lengths))})`,
      '잘 모르겠어요',
    ],
  };
};

const KEEP = /지금\s*비율\s*유지|모르겠/;
const HALF = /차이의\s*절반/;
const COLLAR_PERCENT = /(?:카라|목둘레)[^\n]*?(\d{2,3}(?:\.\d+)?)\s*%/;
const SAME_AS_NECK = /(?:카라|목둘레)[^\n]*(?:똑같이|같게|목둘레에\s*맞[춰추])/;
const UNSTRETCHABLE = /우븐[^\n]*(?:일부러[^\n]*아니|의도[^\n]*아니)/;

const targetIn = (text: string, lengths: CollarLengths): CollarTarget | undefined => {
  if (KEEP.test(text)) return 'keep';
  if (HALF.test(text)) return halfway(lengths);
  const stated = COLLAR_PERCENT.exec(text)?.[1] ?? /^\s*(\d{2,3}(?:\.\d+)?)\s*%/.exec(text)?.[1];
  if (stated) return Number(stated) / 100;
  return SAME_AS_NECK.test(text) || UNSTRETCHABLE.test(text) ? 1 : undefined;
};

/** `texts` are what the user wrote, newest first. The newest one that names a target decides. */
export const statedCollarTarget = (texts: readonly string[], lengths: CollarLengths): CollarTarget | undefined => {
  for (const text of texts) {
    const answers = text.split('\n').filter((line) => !line.startsWith(QUESTION_START)).join('\n').replace(/^→\s*/gm, '');
    const target = targetIn(answers, lengths);
    if (target !== undefined) return target;
  }
  return undefined;
};

/** The words of the user, newest first. The history is stored oldest first. */
export const userTextsOf = ({ question, history = [] }: Pick<PatternContext, 'question' | 'history'>): readonly string[] =>
  [question, ...history.map((turn) => turn.question).reverse()];

/** `asksCollarTarget` is set by the model. What is asked, and whether it still has to be, is decided here. */
export const withCollarTarget = (analysis: SymptomAnalysis, context: PatternContext): SymptomAnalysis => ({
  ...analysis,
  symptoms: analysis.symptoms.map((symptom) => {
    const { asksCollarTarget, clarification, ...rest } = symptom as typeof symptom & { asksCollarTarget?: boolean };
    const own = { ...rest, ...(clarification ? { clarification } : {}) };
    if (!asksCollarTarget || !context.measurements) return own;
    const target = statedCollarTarget(userTextsOf(context), context.measurements);
    if (target === 'keep') return { ...rest, canModify: false };
    const question = target === undefined ? collarQuestion(context.measurements) : undefined;
    return question ? { ...rest, canModify: true, clarification: question } : rest;
  }),
});

/** The reply rounds ratios, so a stated target is matched this closely. */
const SAME_RATIO = 0.002;
const NEEDS_TARGET = '카라 길이는 목표 길이를 알려 주시면 바꿀 수 있습니다.';

const collarRatiosOf = (adjustment: Adjustment): readonly number[] => {
  if (adjustment.kind === 'compound') return adjustment.steps.flatMap(collarRatiosOf);
  return adjustment.kind === 'match-collar' ? [adjustment.ratio ?? 1] : [];
};

const targetLine = (ratio: number, lengths: CollarLengths): string => {
  const { neckTotal, collarLength } = lengths;
  const isHalf = Math.abs(ratio - 1) > SAME_RATIO && Math.abs(ratio - halfway(lengths)) <= SAME_RATIO;
  return `목표는 목둘레의 ${percent(ratio)}입니다(카라 ${collarLength.toFixed(1)}mm → ${(neckTotal * ratio).toFixed(1)}mm). `
    + `재단선 기준이니 시접과 노치를 확인해 주세요.${isHalf ? ' 본재단 전에 가봉으로 확인해 주세요.' : ''}`;
};

/** A card that resizes the collar is shown only for a target the user named, with the lengths the app computes. */
export const withCollarProposals = (advice: SolutionAdvice, context: PatternContext): SolutionAdvice => {
  const { measurements } = context;
  if (!measurements) return advice;
  const target = statedCollarTarget(userTextsOf(context), measurements);
  const isNamed = (ratio: number): boolean => typeof target === 'number' && Math.abs(ratio - target) <= SAME_RATIO;
  const proposals = advice.proposals.flatMap((proposal): SolutionProposal[] => {
    const ratios = collarRatiosOf(proposal.adjustment);
    if (!ratios.every(isNamed)) return [];
    return [{ ...proposal, description: [...proposal.description, ...ratios.map((ratio) => targetLine(ratio, measurements))] }];
  });
  const dropped = proposals.length < advice.proposals.length;
  return { ...advice, proposals, summary: dropped ? `${advice.summary} ${NEEDS_TARGET}` : advice.summary };
};
