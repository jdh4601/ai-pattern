import type { ConversationTurn, DiagnosedSymptom } from '../shared/ai';
import type { Adjustment, PatternEngine } from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import { readSnapshot, type Snapshot } from './snapshot';
import { toSolutionCards } from './solutions';
import type { AppState, SettledStep } from './state';

export interface RestoredConversation { step: SettledStep; turns: readonly ConversationTurn[] }

const amountOf = (adjustment: object): unknown => ('mm' in adjustment ? adjustment.mm : undefined);
/** The same amount means something else for the depth and for the whole girth. */
const basisOf = (adjustment: object): unknown => ('basis' in adjustment ? adjustment.basis : undefined);
/** Without an amount, the kind alone decides. */
const isChosen = (adjustment: Adjustment, chosen: Snapshot['chosen']): boolean =>
  chosen !== null && adjustment.kind === chosen.kind
  && (amountOf(chosen) === undefined || (amountOf(chosen) === amountOf(adjustment) && basisOf(chosen) === basisOf(adjustment)));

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

export function toSnapshot(state: AppState): Snapshot | null {
  const step = state.step.name === 'applied' ? state.step.from : state.step;
  if (!state.document || (step.name !== 'symptoms' && step.name !== 'solutions')) return null;
  const { question, analysis } = step;
  const solutions = step.name === 'solutions' ? step : null;
  const chosen = solutions?.cards[solutions.index]?.preview.adjustment;
  return {
    version: 2,
    fileName: state.document.fileName,
    edges: [...question.edges],
    // Attachment ids are only valid while the app that issued them is running.
    question: {
      text: question.text,
      selectionLabels: [...question.selectionLabels],
      attachmentNames: [...question.attachments.map(({ name }) => name), ...question.lostAttachments],
    },
    analysis: { ...analysis, symptoms: analysis.symptoms.map(toSavedSymptom), evidence: [...analysis.evidence] },
    // What was applied is left out, because the pattern that is open later may not include it.
    turns: state.turns.map((turn) => ({ question: turn.question, heading: turn.heading, intro: turn.intro })),
    summary: solutions?.summary ?? '',
    proposals: (solutions?.cards ?? []).map(({ preview, reason, description, title, guide, appliedSummary }) => ({
      adjustment: toSaved(preview.adjustment), title, guide, description: [...description], appliedSummary, reason: reason ?? '',
    })),
    solutionEvidence: [...solutions?.evidence ?? []],
    chosen: chosen ? toSaved(chosen) : null,
  };
}

export function restoreConversation(
  engine: Pick<PatternEngine, 'preview'>, document: NonNullable<AppState['document']>, saved: unknown,
): Result<RestoredConversation, string> {
  const snapshot = readSnapshot(saved);
  if (!snapshot) return err('저장된 대화를 읽지 못했습니다.');
  const { fileName, edges, analysis, summary, proposals, chosen, solutionEvidence: evidence } = snapshot;
  if (fileName !== document.fileName) return err(`${fileName}에서 나눈 대화입니다. 해당 파일을 먼저 열어 주세요.`);
  const { text, selectionLabels, attachmentNames } = snapshot.question;
  const question = { text, selectionLabels, edges, attachments: [], lostAttachments: attachmentNames };
  // The last turn is always the question on screen.
  const turns = snapshot.turns.length > 0 ? snapshot.turns : [{ question: text, heading: analysis.heading, intro: analysis.intro }];
  const { cards } = toSolutionCards(engine, document.session, { summary, proposals, evidence });
  const wasRefusal = proposals.length === 0 && summary !== '';
  if (cards.length === 0 && !wasRefusal) return ok({ step: { name: 'symptoms', question, analysis }, turns });
  const index = Math.max(0, cards.findIndex(({ preview }) => isChosen(preview.adjustment, chosen)));
  return ok({ step: { name: 'solutions', question, analysis, summary, cards, index, evidence }, turns });
}
