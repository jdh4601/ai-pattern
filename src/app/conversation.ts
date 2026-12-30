import type { AttachmentInfo, ConversationTurn, DiagnosedSymptom, SymptomAnalysis } from '../shared/ai';
import type { Adjustment, PatternEngine } from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import type { SentQuestion } from '../shared/ui';
import { readSnapshot, toSavedCard, type Snapshot } from './snapshot';
import { toSolutionCards } from './solutions';
import type { AppState, LoggedStep, SavedStep, SettledStep } from './state';

export interface RestoredConversation {
  step: SettledStep;
  turns: readonly ConversationTurn[];
  log: readonly LoggedStep[];
  /** Set when another pattern, or none, is open: everything can be read, but nothing can be chosen. */
  readOnlyFileName: string | null;
}

/** A larger thumbnail would fill the record of a long conversation. */
const MAX_THUMBNAIL_LENGTH = 40_000;

const amountOf = (adjustment: object): unknown => ('mm' in adjustment ? adjustment.mm : undefined);
/** The same amount means something else for the depth and for the whole girth. */
const basisOf = (adjustment: object): unknown => ('basis' in adjustment ? adjustment.basis : undefined);
/** Two solutions may change different pieces by the same amount. */
const targetOf = (adjustment: object): string =>
  JSON.stringify(['pieceNames' in adjustment ? adjustment.pieceNames : null, 'part' in adjustment ? adjustment.part : null,
    'pieces' in adjustment ? (adjustment.pieces as readonly { pieceName: string }[]).map(({ pieceName }) => pieceName) : null]);
/** Without an amount, the kind alone decides. */
const isChosen = (adjustment: Adjustment, chosen: Snapshot['chosen']): boolean =>
  chosen !== null && adjustment.kind === chosen.kind
  && (amountOf(chosen) === undefined || (amountOf(chosen) === amountOf(adjustment) && basisOf(chosen) === basisOf(adjustment)
    && targetOf(chosen) === targetOf(adjustment)));

/** The saved form has its own, mutable lists. */
const toSaved = (adjustment: Adjustment) => {
  switch (adjustment.kind) {
    case 'change-length': return { ...adjustment, pieceNames: [...adjustment.pieceNames] };
    case 'change-armhole': return { kind: adjustment.kind, basis: adjustment.basis, mm: adjustment.mm };
    case 'change-width': return { ...adjustment, pieces: [...adjustment.pieces] };
    default: return adjustment;
  }
};

const toSavedSymptom = ({ clarification, ...symptom }: DiagnosedSymptom) =>
  ({ ...symptom, ...(clarification ? { clarification: { ...clarification, options: [...clarification.options] } } : {}) });

const toSavedAnalysis = ({ usage: _usage, ...analysis }: SymptomAnalysis): Snapshot['analysis'] =>
  ({ ...analysis, symptoms: analysis.symptoms.map(toSavedSymptom), evidence: [...analysis.evidence] });

const toSavedAttachment = ({ thumbnail, ...info }: AttachmentInfo) =>
  ({ ...info, ...(thumbnail && thumbnail.length <= MAX_THUMBNAIL_LENGTH ? { thumbnail } : {}) });

const toSavedQuestion = ({ text, selectionLabels, selectionCount, attachments }: SentQuestion): Snapshot['question'] => ({
  text,
  selectionLabels: [...selectionLabels],
  ...(selectionCount !== undefined ? { selectionCount } : {}),
  attachments: attachments.map(toSavedAttachment),
});

function toSavedLog(step: LoggedStep): Snapshot['log'] {
  if (step.name === 'compose') return [];
  const { question, analysis } = step.name === 'applied' ? step.from : step;
  const asked = { question: toSavedQuestion(question), analysis: toSavedAnalysis(analysis) };
  const solutionsOf = ({ summary, cards }: NonNullable<SavedStep['solutions']>) =>
    ({ summary, cards: cards.map(toSavedCard) });
  switch (step.name) {
    case 'symptoms': return [{ ...asked, solutions: null, applied: null }];
    case 'solutions': return [{ ...asked, solutions: solutionsOf(step), applied: null }];
    case 'applied': {
      const card = step.from.cards[step.from.index];
      return [{ ...asked, solutions: solutionsOf(step.from), applied: card ? toSavedCard(card) : null }];
    }
    case 'saved': return [{
      ...asked, solutions: step.solutions && solutionsOf(step.solutions), applied: step.applied && toSavedCard(step.applied),
    }];
  }
}

export function toSnapshot(state: AppState): Snapshot | null {
  const step = state.step.name === 'applied' ? state.step.from : state.step;
  if (!state.document || (step.name !== 'symptoms' && step.name !== 'solutions')) return null;
  const { question, analysis } = step;
  const solutions = step.name === 'solutions' ? step : null;
  const chosen = solutions?.cards[solutions.index]?.preview.adjustment;
  return {
    version: 3,
    fileName: state.document.fileName,
    edges: [...question.edges],
    question: toSavedQuestion(question),
    analysis: toSavedAnalysis(analysis),
    log: state.log.flatMap(toSavedLog),
    cards: (solutions?.cards ?? []).map(toSavedCard),
    applied: toSavedLog(state.step.name === 'applied' ? state.step : step)[0]?.applied ?? null,
    // The AI is not told what was applied, because the pattern that is open later may not include it.
    turns: state.turns.map((turn) => ({ question: turn.question, heading: turn.heading, intro: turn.intro })),
    summary: solutions?.summary ?? '',
    proposals: (solutions?.cards ?? []).map(({ preview, reason, description, title, guide, appliedSummary }) => ({
      adjustment: toSaved(preview.adjustment), title, guide, description: [...description], appliedSummary, reason: reason ?? '',
    })),
    solutionEvidence: [...solutions?.evidence ?? []],
    chosen: chosen ? toSaved(chosen) : null,
  };
}

const toSavedStep = ({ question, analysis, summary, cards, applied }: Snapshot): SavedStep => ({
  name: 'saved', question, analysis, applied,
  solutions: cards.length > 0 || summary !== '' ? { summary, cards } : null,
});

export function restoreConversation(
  engine: Pick<PatternEngine, 'preview'>, document: AppState['document'], saved: unknown,
): Result<RestoredConversation, string> {
  const snapshot = readSnapshot(saved);
  if (!snapshot) return err('저장된 대화를 읽지 못했습니다.');
  const { fileName, edges, analysis, summary, proposals, chosen, applied, solutionEvidence: evidence } = snapshot;
  const { text, attachments } = snapshot.question;
  // The last turn is always the question on screen.
  const turns = snapshot.turns.length > 0 ? snapshot.turns : [{ question: text, heading: analysis.heading, intro: analysis.intro }];
  const log = snapshot.log.map((step): SavedStep => ({ name: 'saved', ...step }));
  const isSameFile = document?.fileName === fileName;
  if (!document || !isSameFile || applied) {
    // The AI must not mix what it said about another pattern into its answers on this one.
    return ok({ step: { name: 'compose' }, turns: isSameFile ? turns : [], log: [...log, toSavedStep(snapshot)], readOnlyFileName: isSameFile ? null : fileName });
  }
  const question = { ...snapshot.question, edges, lostAttachments: attachments.map(({ name }) => name) };
  const restored = { turns, log, readOnlyFileName: null };
  const { cards } = toSolutionCards(engine, document.session, { summary, proposals, evidence });
  const wasRefusal = proposals.length === 0 && summary !== '';
  if (cards.length === 0 && !wasRefusal) return ok({ ...restored, step: { name: 'symptoms', question, analysis } });
  const index = Math.max(0, cards.findIndex(({ preview }) => isChosen(preview.adjustment, chosen)));
  return ok({ ...restored, step: { name: 'solutions', question, analysis, summary, cards, index, evidence } });
}
