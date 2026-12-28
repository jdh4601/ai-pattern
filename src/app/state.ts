import type { AiError, AttachmentInfo, SymptomAnalysis } from '../shared/ai';
import type { PatternSession } from '../shared/pattern';
import type { PatternSelection, SentQuestion, SolutionCard } from '../shared/ui';

interface SolutionsStep {
  name: 'solutions';
  question: SentQuestion;
  analysis: SymptomAnalysis;
  cards: readonly SolutionCard[];
  index: number;
}
export type SettledStep =
  | { name: 'compose' }
  | { name: 'symptoms'; question: SentQuestion; analysis: SymptomAnalysis }
  | SolutionsStep
  | { name: 'applied'; from: SolutionsStep };
/** `previous` is restored when the request fails or is cancelled. */
type PendingStep = { name: 'analyzing' | 'proposing'; requestId: string; question: SentQuestion; previous: SettledStep };
export type Step = SettledStep | PendingStep;

interface HistoryEntry { session: PatternSession; step: SettledStep }

export interface AppState {
  document: { id: string; fileName: string; session: PatternSession } | null;
  title: string;
  step: Step;
  selection: PatternSelection;
  draft: { text: string; attachments: readonly AttachmentInfo[] };
  error: AiError | null;
  past: readonly HistoryEntry[];
  future: readonly HistoryEntry[];
}

export type AppAction =
  | { type: 'opened'; documentId: string; fileName: string; session: PatternSession }
  | { type: 'select'; selection: PatternSelection }
  | { type: 'draft-text'; text: string }
  | { type: 'attached'; attachments: readonly AttachmentInfo[] }
  | { type: 'attachment-removed'; id: string }
  | { type: 'send'; requestId: string; selectionLabels: readonly string[] }
  | { type: 'analyzed'; requestId: string; analysis: SymptomAnalysis }
  | { type: 'propose'; requestId: string }
  | { type: 'proposed'; requestId: string; cards: readonly SolutionCard[] }
  | { type: 'ai-failed'; requestId: string; error: AiError }
  | { type: 'solution-index'; index: number }
  | { type: 'restored'; title: string; step: SettledStep }
  | { type: 'back' | 'apply' | 'undo' | 'redo' | 'new-conversation' };

const NO_SELECTION: PatternSelection = { area: null, edges: [] };
const NEW_CONVERSATION = {
  title: '새 대화',
  step: { name: 'compose' },
  selection: NO_SELECTION,
  draft: { text: '', attachments: [] },
  error: null,
} as const satisfies Partial<AppState>;

export const initialState: AppState = { ...NEW_CONVERSATION, document: null, past: [], future: [] };

const isPending = (step: Step): step is PendingStep => step.name === 'analyzing' || step.name === 'proposing';

function send(state: AppState, action: Extract<AppAction, { type: 'send' }>): AppState {
  const { step, draft } = state;
  if (!state.document || !draft.text.trim() || isPending(step)) return state;
  const question = { text: draft.text.trim(), attachments: draft.attachments, selectionLabels: action.selectionLabels };
  return { ...state, error: null, step: { name: 'analyzing', requestId: action.requestId, question, previous: step } };
}

function settle(state: AppState, action: Extract<AppAction, { type: 'analyzed' | 'proposed' | 'ai-failed' }>): AppState {
  const { step } = state;
  if (!isPending(step) || step.requestId !== action.requestId) return state;
  if (action.type === 'ai-failed') {
    return { ...state, step: step.previous, error: action.error.code === 'cancelled' ? null : action.error };
  }
  if (action.type === 'analyzed') {
    return {
      ...state,
      title: action.analysis.conversationTitle,
      draft: NEW_CONVERSATION.draft,
      step: { name: 'symptoms', question: step.question, analysis: action.analysis },
    };
  }
  if (step.previous.name !== 'symptoms') return state;
  return { ...state, step: { ...step.previous, name: 'solutions', cards: action.cards, index: 0 } };
}

function apply(state: AppState): AppState {
  const { document, step } = state;
  const card = step.name === 'solutions' ? step.cards[step.index] : undefined;
  if (!document || step.name !== 'solutions' || !card) return state;
  return {
    ...state,
    document: { ...document, session: card.preview.after },
    selection: NO_SELECTION,
    step: { name: 'applied', from: step },
    past: [...state.past, { session: document.session, step }],
    future: [],
  };
}

function travel(state: AppState, direction: 'undo' | 'redo'): AppState {
  const { document, step } = state;
  const source = direction === 'undo' ? state.past : state.future;
  const target = source.at(-1);
  if (!document || !target || isPending(step)) return state;
  const rest = source.slice(0, -1);
  const current = { session: document.session, step };
  return {
    ...state,
    document: { ...document, session: target.session },
    selection: NO_SELECTION,
    error: null,
    step: target.step,
    past: direction === 'undo' ? rest : [...state.past, current],
    future: direction === 'undo' ? [...state.future, current] : rest,
  };
}

export function reduce(state: AppState, action: AppAction): AppState {
  const { step, draft } = state;
  switch (action.type) {
    case 'opened':
      return { ...initialState, document: { id: action.documentId, fileName: action.fileName, session: action.session } };
    case 'select': return { ...state, selection: action.selection };
    case 'draft-text': return { ...state, draft: { ...draft, text: action.text } };
    case 'attached': return { ...state, draft: { ...draft, attachments: [...draft.attachments, ...action.attachments] } };
    case 'attachment-removed':
      return { ...state, draft: { ...draft, attachments: draft.attachments.filter(({ id }) => id !== action.id) } };
    case 'send': return send(state, action);
    case 'propose':
      if (step.name !== 'symptoms') return state;
      return { ...state, error: null, step: { name: 'proposing', requestId: action.requestId, question: step.question, previous: step } };
    case 'analyzed':
    case 'proposed':
    case 'ai-failed': return settle(state, action);
    case 'solution-index':
      if (step.name !== 'solutions') return state;
      return { ...state, step: { ...step, index: Math.min(Math.max(action.index, 0), step.cards.length - 1) } };
    case 'back':
      if (step.name !== 'solutions') return state;
      return { ...state, step: { name: 'symptoms', question: step.question, analysis: step.analysis } };
    case 'apply': return apply(state);
    case 'undo':
    case 'redo': return travel(state, action.type);
    case 'restored': return isPending(step) ? state : { ...state, ...NEW_CONVERSATION, title: action.title, step: action.step };
    case 'new-conversation': return isPending(step) ? state : { ...state, ...NEW_CONVERSATION };
  }
}
