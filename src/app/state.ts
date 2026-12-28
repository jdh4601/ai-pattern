import type { AiError, AttachmentEvidence, AttachmentInfo, ConversationTurn, SymptomAnalysis, SymptomId } from '../shared/ai';
import type { EdgeRef, PatternSession } from '../shared/pattern';
import type { PatternSelection, SentQuestion, SolutionCard } from '../shared/ui';

/** The lines are kept with the question, because the selection on the canvas can change afterwards. */
export interface AskedQuestion extends SentQuestion {
  edges: readonly EdgeRef[];
  /** Names of files that went with a saved question and can no longer be read. */
  lostAttachments: readonly string[];
}

interface SolutionsStep {
  name: 'solutions';
  question: AskedQuestion;
  analysis: SymptomAnalysis;
  summary: string;
  cards: readonly SolutionCard[];
  index: number;
  evidence: readonly AttachmentEvidence[];
}
export type SettledStep =
  | { name: 'compose' }
  | { name: 'symptoms'; question: AskedQuestion; analysis: SymptomAnalysis }
  | SolutionsStep
  | { name: 'applied'; from: SolutionsStep };
/** `previous` is restored when the request fails or is cancelled. */
export type PendingStep = {
  name: 'analyzing' | 'proposing';
  requestId: string;
  question: AskedQuestion;
  previous: SettledStep;
  /** The diagnosis that solutions are being made for. */
  symptomId?: SymptomId;
  sentSelection?: PatternSelection;
};
export type Step = SettledStep | PendingStep;

interface HistoryEntry {
  session: PatternSession;
  step: SettledStep;
  title: string;
  conversationId: string | null;
  turns: readonly ConversationTurn[];
  log: readonly SettledStep[];
}

export interface AppState {
  document: { id: string; fileName: string; session: PatternSession } | null;
  title: string;
  /** null until the first question is sent. */
  conversationId: string | null;
  turns: readonly ConversationTurn[];
  /** The answered steps before the current one, oldest first, so that they can still be read. */
  log: readonly SettledStep[];
  step: Step;
  selection: PatternSelection;
  draft: { text: string; attachments: readonly AttachmentInfo[] };
  error: AiError | null;
  /** The diagnosis whose solutions could not be made. */
  failedSymptomId: SymptomId | null;
  past: readonly HistoryEntry[];
  future: readonly HistoryEntry[];
}

export type AppAction =
  | { type: 'opened'; documentId: string; fileName: string; session: PatternSession }
  | { type: 'reidentified'; session: PatternSession }
  | { type: 'select'; selection: PatternSelection }
  | { type: 'draft-text'; text: string }
  | { type: 'attached'; attachments: readonly AttachmentInfo[] }
  | { type: 'attachment-removed'; id: string }
  | { type: 'send'; requestId: string; conversationId: string; selectionLabels: readonly string[] }
  | { type: 'answer'; requestId: string; text: string }
  | { type: 'analyzed'; requestId: string; analysis: SymptomAnalysis }
  | { type: 'propose'; requestId: string; symptomId: SymptomId }
  | { type: 'proposed'; requestId: string; summary: string; cards: readonly SolutionCard[]; evidence: readonly AttachmentEvidence[] }
  | { type: 'ai-failed'; requestId: string; error: AiError }
  | { type: 'solution-index'; index: number }
  | { type: 'restored'; conversationId: string; title: string; step: SettledStep; turns: readonly ConversationTurn[] }
  | { type: 'back' | 'apply' | 'undo' | 'redo' | 'new-conversation' };

const NO_SELECTION: PatternSelection = { area: null, edges: [] };
const NEW_CONVERSATION = {
  title: '새 대화',
  conversationId: null,
  turns: [],
  log: [],
  step: { name: 'compose' },
  selection: NO_SELECTION,
  draft: { text: '', attachments: [] },
  error: null,
  failedSymptomId: null,
} as const satisfies Partial<AppState>;

export const initialState: AppState = { ...NEW_CONVERSATION, document: null, past: [], future: [] };

export const isPending = (step: Step): step is PendingStep => step.name === 'analyzing' || step.name === 'proposing';

function send(state: AppState, action: Extract<AppAction, { type: 'send' }>): AppState {
  const { step, draft } = state;
  if (!state.document || !draft.text.trim() || isPending(step)) return state;
  const question = {
    text: draft.text.trim(), attachments: draft.attachments, selectionLabels: action.selectionLabels,
    edges: state.selection.edges, lostAttachments: [],
  };
  return {
    ...state,
    error: null,
    failedSymptomId: null,
    draft: { text: '', attachments: [] },
    selection: NO_SELECTION,
    conversationId: state.conversationId ?? action.conversationId,
    step: { name: 'analyzing', requestId: action.requestId, question, previous: step, sentSelection: state.selection },
  };
}

/** Asks again with the lines and files of the first question. The input may already hold something else. */
function answer(state: AppState, { requestId, text }: Extract<AppAction, { type: 'answer' }>): AppState {
  const { step } = state;
  if (step.name !== 'symptoms') return state;
  const { edges } = step.question;
  return {
    ...state,
    error: null,
    failedSymptomId: null,
    step: { name: 'analyzing', requestId, question: { ...step.question, text }, previous: step, sentSelection: { area: null, edges } },
  };
}

/** Only the question and the summary of an earlier turn are saved. */
const toLoggedStep = ({ question, heading, intro }: ConversationTurn): SettledStep => ({
  name: 'symptoms',
  question: { text: question, attachments: [], selectionLabels: [], edges: [], lostAttachments: [] },
  analysis: { conversationTitle: heading, heading, intro, symptoms: [], evidence: [] },
});

const toHistoryEntry = ({ title, conversationId, turns, log }: AppState, session: PatternSession, settled: SettledStep): HistoryEntry =>
  ({ session, step: settled, title, conversationId, turns, log });

function restoreDraft(draft: AppState['draft'], question: AskedQuestion): AppState['draft'] {
  if (draft.text !== '' || draft.attachments.length > 0) return draft;
  return { text: question.text, attachments: question.attachments };
}

function settle(state: AppState, action: Extract<AppAction, { type: 'analyzed' | 'proposed' | 'ai-failed' }>): AppState {
  const { step } = state;
  if (!isPending(step) || step.requestId !== action.requestId) return state;
  if (action.type === 'ai-failed') {
    const restore = step.name === 'analyzing';
    const isCancelled = action.error.code === 'cancelled';
    return {
      ...state,
      step: step.previous,
      draft: restore ? restoreDraft(state.draft, step.question) : state.draft,
      selection: restore && state.selection.edges.length === 0 && step.sentSelection ? step.sentSelection : state.selection,
      error: isCancelled ? null : action.error,
      failedSymptomId: isCancelled ? null : step.symptomId ?? null,
    };
  }
  if (action.type === 'analyzed') {
    const turn: ConversationTurn = {
      question: step.question.text,
      heading: action.analysis.heading,
      intro: action.analysis.intro,
    };
    return {
      ...state,
      title: action.analysis.conversationTitle,
      turns: [...state.turns, turn].slice(-6),
      log: step.previous.name === 'compose' ? state.log : [...state.log, step.previous],
      step: { name: 'symptoms', question: step.question, analysis: action.analysis },
    };
  }
  if (step.previous.name !== 'symptoms') return state;
  return {
    ...state,
    step: { ...step.previous, name: 'solutions', summary: action.summary, cards: action.cards, index: 0, evidence: action.evidence },
  };
}

function apply(state: AppState): AppState {
  const { document, step } = state;
  const card = step.name === 'solutions' ? step.cards[step.index] : undefined;
  if (!document || step.name !== 'solutions' || !card || card.preview.before !== document.session) return state;
  const lastTurn = state.turns.at(-1);
  const turns = lastTurn
    ? [...state.turns.slice(0, -1), { ...lastTurn, appliedTitle: card.title, appliedAdjustment: card.preview.adjustment }]
    : state.turns;
  return {
    ...state,
    document: { ...document, session: card.preview.after },
    selection: NO_SELECTION,
    turns,
    step: { name: 'applied', from: step },
    past: [...state.past, toHistoryEntry(state, document.session, step)],
    future: [],
  };
}

function travel(state: AppState, direction: 'undo' | 'redo'): AppState {
  const { document, step } = state;
  const source = direction === 'undo' ? state.past : state.future;
  const target = source.at(-1);
  if (!document || !target || isPending(step)) return state;
  const rest = source.slice(0, -1);
  const current = toHistoryEntry(state, document.session, step);
  return {
    ...state,
    document: { ...document, session: target.session },
    selection: NO_SELECTION,
    error: null,
    failedSymptomId: null,
    step: target.step,
    title: target.title,
    conversationId: target.conversationId,
    turns: target.turns,
    log: target.log,
    past: direction === 'undo' ? rest : [...state.past, current],
    future: direction === 'undo' ? [...state.future, current] : rest,
  };
}

export function reduce(state: AppState, action: AppAction): AppState {
  const { step, draft } = state;
  switch (action.type) {
    case 'opened':
      return {
        ...initialState,
        draft: state.document === null ? state.draft : initialState.draft,
        document: { id: action.documentId, fileName: action.fileName, session: action.session },
      };
    case 'reidentified':
      if (!state.document) return state;
      return { ...state, document: { ...state.document, session: action.session } };
    case 'select': return { ...state, selection: action.selection };
    case 'draft-text': return { ...state, draft: { ...draft, text: action.text } };
    case 'attached': return { ...state, draft: { ...draft, attachments: [...draft.attachments, ...action.attachments] } };
    case 'attachment-removed':
      return { ...state, draft: { ...draft, attachments: draft.attachments.filter(({ id }) => id !== action.id) } };
    case 'send': return send(state, action);
    case 'answer': return answer(state, action);
    case 'propose':
      if (step.name !== 'symptoms') return state;
      return {
        ...state,
        error: null,
        failedSymptomId: null,
        step: { name: 'proposing', requestId: action.requestId, question: step.question, previous: step, symptomId: action.symptomId },
      };
    case 'analyzed':
    case 'proposed':
    case 'ai-failed': return settle(state, action);
    case 'solution-index':
      if (step.name !== 'solutions') return state;
      return { ...state, step: { ...step, index: Math.min(Math.max(action.index, 0), Math.max(0, step.cards.length - 1)) } };
    case 'back':
      if (step.name !== 'solutions') return state;
      return { ...state, step: { name: 'symptoms', question: step.question, analysis: step.analysis } };
    case 'apply': return apply(state);
    case 'undo':
    case 'redo': return travel(state, action.type);
    case 'restored': {
      const { conversationId, title, turns } = action;
      return isPending(step) ? state : { ...state, ...NEW_CONVERSATION, conversationId, title, turns, step: action.step, log: turns.slice(0, -1).map(toLoggedStep) };
    }
    case 'new-conversation': return isPending(step) ? state : { ...state, ...NEW_CONVERSATION };
  }
}
