/**
 * When a collar may be resized (docs/pattern-cad/rounds/collar-rule-maker.md).
 * A difference in the drawing is often designed, so only the user can set the target.
 */
import type { Clarification, PatternContext, SymptomAnalysis } from '../shared/ai';
import type { Measurements } from '../shared/pattern';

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
