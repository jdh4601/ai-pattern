import type { AiError, AttachmentEvidence, AttachmentInfo, ContextUsage, ConversationTurn, SymptomAnalysis, SymptomId } from '../shared/ai';
import type { EdgeRef, PatternSession } from '../shared/pattern';
import { NO_SELECTION, selectedEdges } from '../shared/selection';
import type { PatternSelection, ReadCard, SentQuestion, SkippedSolution, SolutionCard } from '../shared/ui';
import { CALCULATION_VERSION, ORIGINAL_VERSION, type VersionRecord } from '../shared/version-history';
import { emptyHistory, entryOf, mergeRecords, redoAfterVisit, sessionOf, turnsAt, withReplay, type ConversationCheckpoint, type ReplayResult, type TrackedTurn, type VersionHistory } from './versions';

/** The lines are kept with the question, because the selection on the canvas can change afterwards. */
export interface AskedQuestion extends SentQuestion {
  edges: readonly EdgeRef[];
  /** Names of files of a saved question. They are still listed, but the AI can no longer read them. */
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
  skipped?: readonly SkippedSolution[];
}
export type SettledStep =
  | { name: 'compose' }
  | { name: 'symptoms'; question: AskedQuestion; analysis: SymptomAnalysis }
  | SolutionsStep
  | { name: 'applied'; from: SolutionsStep };
/** An answer read from a saved conversation. It has no drawings, so it can be read but not chosen from. */
export interface SavedStep {
  name: 'saved';
  question: SentQuestion;
  analysis: SymptomAnalysis;
  solutions: { summary: string; cards: readonly ReadCard[] } | null;
  applied: ReadCard | null;
}
export type LoggedStep = SettledStep | SavedStep;
/** `previous` is restored when the request fails or is cancelled. */
export type PendingStep = {
  name: 'analyzing' | 'proposing';
  requestId: string;
  question: AskedQuestion;
  previous: SettledStep;
  /** The diagnosis that solutions are being made for. */
  symptomId?: SymptomId;
  sentSelection?: PatternSelection;
  /** The answer so far, while it is being written. */
  draft?: string;
  /** What is being looked at, before the answer begins. */
  thought?: string;
};
export type Step = SettledStep | PendingStep;

export interface AppState {
  document: { id: string; fileName: string; session: PatternSession } | null;
  title: string;
  /** null until the first question is sent. */
  conversationId: string | null;
  turns: readonly TrackedTurn[];
  /** The answered steps before the current one, oldest first, so that they can still be read. */
  log: readonly LoggedStep[];
  step: Step;
  selection: PatternSelection;
  draft: { text: string; attachments: readonly AttachmentInfo[] };
  error: AiError | null;
  /** Token usage reported for the last completed reply in this conversation. */
  contextUsage: ContextUsage | null;
  /** The diagnosis whose solutions could not be made. */
  failedSymptomId: SymptomId | null;
  versionHistory: VersionHistory | null;
}

export type AppAction =
  | { type: 'opened'; documentId: string; fileName: string; session: PatternSession }
  | { type: 'reidentified'; session: PatternSession }
  | { type: 'select'; selection: PatternSelection }
  | { type: 'selection-removed'; index: number }
  | { type: 'draft-text'; text: string }
  | { type: 'attached'; attachments: readonly AttachmentInfo[] }
  | { type: 'attachment-removed'; id: string }
  | { type: 'send'; requestId: string; conversationId: string; selectionLabels: readonly string[] }
  | { type: 'answer'; requestId: string; text: string }
  | { type: 'analyzed'; requestId: string; analysis: SymptomAnalysis }
  | { type: 'propose'; requestId: string; symptomId: SymptomId }
  | { type: 'proposed'; requestId: string; summary: string; cards: readonly SolutionCard[]; evidence: readonly AttachmentEvidence[]; skipped?: readonly SkippedSolution[]; usage?: ContextUsage }
  | { type: 'drafted'; requestId: string; text: string; isThought?: boolean }
  | { type: 'ai-failed'; requestId: string; error: AiError }
  | { type: 'solution-index'; index: number }
  | { type: 'restored'; conversationId: string | null; title: string; step: SettledStep; turns: readonly ConversationTurn[]; log: readonly LoggedStep[] }
  | { type: 'apply'; versionId: string; createdAt: string }
  | { type: 'versions-loaded'; root: PatternSession; records: readonly VersionRecord[] }
  | { type: 'version-replayed'; root: PatternSession; result: ReplayResult }
  | { type: 'go-version'; id: string }
  | { type: 'back' | 'undo' | 'redo' | 'new-conversation' };

const NEW_CONVERSATION = {
  title: '새 대화',
  conversationId: null,
  turns: [],
  log: [],
  step: { name: 'compose' },
  selection: NO_SELECTION,
  draft: { text: '', attachments: [] },
  error: null,
  contextUsage: null,
  failedSymptomId: null,
} as const satisfies Partial<AppState>;

export const initialState: AppState = { ...NEW_CONVERSATION, document: null, versionHistory: null };

export const isPending = (step: Step): step is PendingStep => step.name === 'analyzing' || step.name === 'proposing';

function send(state: AppState, action: Extract<AppAction, { type: 'send' }>): AppState {
  const { step, draft } = state;
  if (!state.document || !draft.text.trim() || isPending(step)) return state;
  const question = {
    text: draft.text.trim(), attachments: draft.attachments, selectionLabels: action.selectionLabels,
    selectionCount: state.selection.areas.length,
    edges: selectedEdges(state.selection), lostAttachments: [],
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
    step: { name: 'analyzing', requestId, question: { ...step.question, text }, previous: step, sentSelection: edges.length > 0 ? { areas: [{ area: null, edges }] } : NO_SELECTION },
  };
}

const checkpoint = ({ title, conversationId, turns, log }: AppState, step: SettledStep): ConversationCheckpoint =>
  ({ step, title, conversationId, turns, log });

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
      selection: restore && state.selection.areas.length === 0 && step.sentSelection ? step.sentSelection : state.selection,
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
      contextUsage: action.analysis.usage ?? null,
      turns: [...state.turns, turn].slice(-6),
      log: step.previous.name === 'compose' ? state.log : [...state.log, step.previous],
      step: { name: 'symptoms', question: step.question, analysis: action.analysis },
    };
  }
  if (step.previous.name !== 'symptoms') return state;
  return {
    ...state,
    contextUsage: action.usage ?? null,
    step: {
      ...step.previous,
      name: 'solutions',
      summary: action.summary,
      cards: action.cards,
      index: 0,
      evidence: action.evidence,
      ...(action.skipped && action.skipped.length > 0 ? { skipped: action.skipped } : {}),
    },
  };
}

function apply(state: AppState, action: Extract<AppAction, { type: 'apply' }>): AppState {
  const { document, step, versionHistory: history } = state;
  const card = step.name === 'solutions' ? step.cards[step.index] : undefined;
  if (!document || !history || step.name !== 'solutions' || !card || card.preview.before !== document.session) return state;
  const versionId = action.versionId;
  if (versionId === ORIGINAL_VERSION || entryOf(history, versionId)) return state;
  const record: VersionRecord = { id: versionId, parentId: history.currentId, createdAt: action.createdAt,
    title: card.title, adjustment: card.preview.adjustment, calculationVersion: CALCULATION_VERSION };
  const lastTurn = state.turns.at(-1);
  const turns = lastTurn ? [...state.turns.slice(0, -1), { ...lastTurn, appliedTitle: card.title, appliedAdjustment: card.preview.adjustment,
    application: { versionId, title: card.title, adjustment: card.preview.adjustment } }] : state.turns;
  return {
    ...state, document: { ...document, session: card.preview.after }, selection: NO_SELECTION,
    turns, step: { name: 'applied', from: step },
    versionHistory: { ...history, currentId: versionId, redoChild: { ...history.redoChild, [history.currentId]: versionId },
      entries: [...history.entries, { record, session: card.preview.after, warnings: card.preview.warnings, before: checkpoint(state, step) }] },
  };
}

/** A click keeps the current conversation readable, but discards actionable solutions for the old drawing. */
function goVersion(state: AppState, id: string): AppState {
  const { document, step, versionHistory: history } = state;
  if (!document || !history || isPending(step) || history.currentId === id || entryOf(history, id)?.unavailable) return state;
  const session = sessionOf(history, id);
  if (!session) return state;
  const versionHistory = { ...history, currentId: id, redoChild: redoAfterVisit(history, id) };
  return {
    ...state, document: { ...document, session }, versionHistory, selection: NO_SELECTION, error: null, failedSymptomId: null,
    turns: turnsAt(state.turns, versionHistory), log: step.name === 'compose' ? state.log : [...state.log, step], step: { name: 'compose' },
  };
}

function travel(state: AppState, direction: 'undo' | 'redo'): AppState {
  const { document, step, versionHistory: history } = state;
  if (!document || !history || isPending(step)) return state;
  const undo = direction === 'undo';
  const child = entryOf(history, undo ? history.currentId : history.redoChild[history.currentId] ?? '');
  if (!child || child.unavailable) return state;
  const targetId = undo ? child.record.parentId : child.record.id;
  const session = sessionOf(history, targetId);
  if (!session) return state;
  const target = undo ? child.before : child.after;
  if (!target) return goVersion(state, targetId);
  const current = checkpoint(state, step);
  const entries = history.entries.map(e => e === child ? { ...e, [undo ? 'after' : 'before']: current } : e);
  const versionHistory = { ...history, entries, currentId: targetId,
    redoChild: undo ? { ...history.redoChild, [targetId]: child.record.id } : history.redoChild };
  return { ...state, ...target, document: { ...document, session }, versionHistory,
    selection: NO_SELECTION, error: null, failedSymptomId: null, turns: turnsAt(target.turns, versionHistory) };
}

function reidentified(state: AppState, session: PatternSession): AppState {
  if (!state.document || isPending(state.step)) return state;
  const previous = state.versionHistory;
  const sameScope = previous && previous.root.pattern?.size === session.pattern?.size && previous.root.pattern?.units === session.pattern?.units;
  const versionHistory = { ...emptyHistory(session), entries: sameScope ? previous.entries.map(({ record }) => ({ record })) : [] };
  return { ...state, document: { ...state.document, session }, versionHistory, selection: NO_SELECTION,
    step: { name: 'compose' }, log: state.step.name === 'compose' ? state.log : [...state.log, state.step], turns: turnsAt(state.turns, versionHistory) };
}

export function reduce(state: AppState, action: AppAction): AppState {
  const { step, draft } = state;
  switch (action.type) {
    case 'opened':
      return {
        ...initialState,
        draft: state.document === null ? state.draft : initialState.draft,
        document: { id: action.documentId, fileName: action.fileName, session: action.session },
        versionHistory: emptyHistory(action.session),
      };
    case 'reidentified': return reidentified(state, action.session);
    case 'versions-loaded': return state.versionHistory?.root === action.root
      ? { ...state, versionHistory: mergeRecords(state.versionHistory, action.records) } : state;
    case 'version-replayed': return state.versionHistory?.root === action.root
      ? { ...state, versionHistory: withReplay(state.versionHistory, action.result) } : state;
    case 'go-version': return goVersion(state, action.id);
    case 'select': return { ...state, selection: action.selection };
    case 'selection-removed': return { ...state, selection: { areas: state.selection.areas.filter((_, index) => index !== action.index) } };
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
    case 'drafted':
      return isPending(step) && step.requestId === action.requestId
        ? { ...state, step: { ...step, [action.isThought ? 'thought' : 'draft']: action.text } } : state;
    case 'analyzed':
    case 'proposed':
    case 'ai-failed': return settle(state, action);
    case 'solution-index':
      if (step.name !== 'solutions') return state;
      return { ...state, step: { ...step, index: Math.min(Math.max(action.index, 0), Math.max(0, step.cards.length - 1)) } };
    case 'back':
      if (step.name !== 'solutions') return state;
      return { ...state, step: { name: 'symptoms', question: step.question, analysis: step.analysis } };
    case 'apply': return apply(state, action);
    case 'undo':
    case 'redo': return travel(state, action.type);
    case 'restored': {
      const { conversationId, title, turns, log } = action;
      return isPending(step) ? state : { ...state, ...NEW_CONVERSATION, conversationId, title, turns, log, step: action.step };
    }
    case 'new-conversation': return isPending(step) ? state : { ...state, ...NEW_CONVERSATION };
  }
}
