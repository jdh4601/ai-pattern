import type { Clarification, DiagnosedSymptom, SolutionAdvice, SolutionProposal, SymptomAnalysis } from '../shared/ai';
import type { Adjustment, WidthAdjustment } from '../shared/pattern';
import { hideUnsupportedNumbers, readKnownNumbers, withoutUnsupportedNumbers } from './evidence';
import type { KnownNumbers } from './evidence';
import { removeNumbersFromTitle } from './reason';

/** The whole circumference and each piece change by different amounts, and both may be explained. */
const widthAmounts = ({ basis, mm, pieces }: WidthAdjustment): string => {
  const copies = pieces.reduce((sum, piece) => sum + piece.copies, 0);
  const other = basis === 'girth' ? mm / copies : mm * copies;
  return `${Math.abs(mm)}mm ${Number(Math.abs(other).toFixed(2))}mm`;
};

/** Amounts that follow from the proposal itself. `narrow-neck` moves both sides by the same amount. */
export const amountsOf = (adjustment: Adjustment): string => {
  switch (adjustment.kind) {
    case 'raise-front-neck': return `${adjustment.mm}mm`;
    case 'narrow-neck': return `${adjustment.mm}mm ${adjustment.mm * 2}mm`;
    case 'match-collar': return `${Number(((adjustment.ratio ?? 1) * 100).toFixed(1))}%`;
    case 'change-length':
    case 'change-shoulder-slope':
    case 'shift-shoulder-seam':
    case 'change-body-balance':
    case 'change-sleeve-cap':
    case 'change-armhole': return `${Math.abs(adjustment.mm)}mm`;
    case 'change-width': return widthAmounts(adjustment);
    case 'compound': return adjustment.steps.map(amountsOf).join(' ');
  }
};

/** An answer that lost its number would mean something else, so it is dropped as a whole. */
const checkQuestion = (clarification: Clarification | undefined, known: KnownNumbers): Pick<DiagnosedSymptom, 'clarification'> => {
  if (!clarification) return {};
  const isKept = (text: string): boolean => hideUnsupportedNumbers(text, known) === text;
  const options = clarification.options.filter(isKept);
  return isKept(clarification.question) && options.length >= 2 ? { clarification: { question: clarification.question, options } } : {};
};

/** Replaces everything in the analysis that quotes a number nobody measured or wrote. */
export const checkAnalysis = (analysis: SymptomAnalysis, known: KnownNumbers): SymptomAnalysis => {
  const check = (text: string): string => withoutUnsupportedNumbers(text, known);
  return {
    ...analysis,
    conversationTitle: removeNumbersFromTitle(analysis.conversationTitle),
    heading: check(analysis.heading),
    intro: check(analysis.intro),
    symptoms: analysis.symptoms.map(({ clarification, ...symptom }) => ({
      ...symptom,
      ...checkQuestion(clarification, known),
      title: check(symptom.title),
      summary: check(symptom.summary),
      checkPoint: check(symptom.checkPoint),
    })),
  };
};

const checkDescription = (lines: readonly string[], known: KnownNumbers): readonly string[] => {
  const kept = lines.map((line) => hideUnsupportedNumbers(line, known)).filter((line) => line !== '');
  return kept.length > 0 ? kept : lines.slice(0, 1).map((line) => withoutUnsupportedNumbers(line, known));
};

const checkProposal = (proposal: SolutionProposal, common: KnownNumbers, amounts: KnownNumbers): SolutionProposal => {
  const known = [...common, ...readKnownNumbers(amountsOf(proposal.adjustment))];
  const check = (text: string): string => withoutUnsupportedNumbers(text, known);
  return {
    ...proposal,
    title: check(proposal.title),
    guide: check(proposal.guide),
    description: checkDescription(proposal.description, known),
    appliedSummary: check(proposal.appliedSummary),
    // Only the reason compares the proposal with the others.
    reason: hideUnsupportedNumbers(proposal.reason, [...common, ...amounts]),
  };
};

export const checkAdvice = (advice: SolutionAdvice, known: KnownNumbers): SolutionAdvice => {
  const amounts = readKnownNumbers(advice.proposals.map(({ adjustment }) => amountsOf(adjustment)).join('\n'));
  return {
    ...advice,
    summary: withoutUnsupportedNumbers(advice.summary, [...known, ...amounts]),
    proposals: advice.proposals.map((proposal) => checkProposal(proposal, known, amounts)),
  };
};
