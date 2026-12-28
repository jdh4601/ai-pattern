import { useCallback, useEffect, useRef, useState } from 'react';

import type { AiError, SymptomId } from '../shared/ai';
import type { ConversationSummary, DesktopApi, FileError, MenuCommand, OpenedDxf } from '../shared/desktop';
import type { OpenOptions, PatternEngine, PatternSession } from '../shared/pattern';
import { err, type Result } from '../shared/result';
import type { PatternSelection, PieceDialogProps } from '../shared/ui';
import { restoreStep, toSnapshot } from './conversation';
import type { Dialog } from './dialog';
import { describeSelection, toPatternContext } from './selection';
import { toSolutionCards } from './solutions';
import { initialState, reduce, type AppAction } from './state';

const CONNECTION_FAILED: AiError = { code: 'connection-failed', message: '연결 실패. 잠시 후 다시 보내 주세요.' };
const NO_SOLUTION: AiError = { code: 'invalid-response', message: '이 패턴에 적용할 수 있는 해결안을 만들지 못했습니다. 질문을 바꿔 다시 보내 주세요.' };

/** A rejected bridge call must never leave the screen waiting. */
async function callAi<T>(call: () => Promise<Result<T, AiError>>): Promise<Result<T, AiError>> {
  try {
    return await call();
  } catch (error) {
    console.error('AI request failed before reaching the main process', error);
    return err(CONNECTION_FAILED);
  }
}

export function useWorkspace(desktop: DesktopApi, engine: PatternEngine) {
  const [state, setState] = useState(initialState);
  /** Up to date as soon as an action is dispatched, so that async code never compares with an old render. */
  const latest = useRef(state);
  const dispatch = useCallback((action: AppAction) => {
    latest.current = reduce(latest.current, action);
    setState(latest.current);
  }, []);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isPanelOpen, setIsPanelOpen] = useState(true);
  const [fitRequest, setFitRequest] = useState(0);
  const [history, setHistory] = useState<readonly ConversationSummary[]>([]);
  /** Changes when the screen moves to another file or conversation, so that late answers can be dropped. */
  const visit = useRef(0);
  const { document, step, draft } = state;

  const report = useCallback((error: FileError) => { if (error.code !== 'cancelled') setNotice(error.message); }, []);

  /** Asks for roles when they can help, and otherwise says why the pattern cannot be measured. */
  const checkMeasurements = useCallback(({ measurements }: PatternSession) => {
    const error = measurements.ok ? null : measurements.error;
    const canAssign = error !== null && error.code !== 'unsupported-pattern';
    setDialog(canAssign ? { name: 'pieces', message: error.message } : null);
    if (error && !canAssign) setNotice(error.message);
  }, []);

  const openFile = useCallback((file: OpenedDxf, options?: OpenOptions) => {
    const opened = engine.open(file.text, options);
    if (!opened.ok) {
      const { code, message, sizes = [] } = opened.error;
      const canChoose = code === 'size-required' || code === 'size-not-found' || code === 'unknown-units';
      if (canChoose) setDialog({ name: 'open-options', file, options: options ?? {}, message, sizes, needsUnits: code === 'unknown-units' });
      else setNotice(message);
      return;
    }
    const session: PatternSession = opened.value;
    visit.current += 1;
    dispatch({ type: 'opened', documentId: file.documentId, fileName: file.fileName, session });
    setNotice(null);
    checkMeasurements(session);
  }, [checkMeasurements, dispatch, engine]);

  const open = useCallback(async () => {
    const file = await desktop.openDxf();
    if (file.ok) openFile(file.value);
    else report(file.error);
  }, [desktop, openFile, report]);

  const chooseOpenOptions = (chosen: OpenOptions) => {
    if (dialog?.name === 'open-options') openFile(dialog.file, { ...dialog.options, ...chosen });
  };

  const assignRoles: PieceDialogProps['onConfirm'] = (roles) => {
    if (!document) return;
    const { source, options, pattern } = document.session;
    // Line roles chosen for a piece's old role would block reading its lines again.
    const keptPieces = new Set(pattern.pieces.filter(({ id, role }) => (roles.pieceRoles[id] ?? role) === role).map(({ id }) => id));
    const keptEdges = Object.entries(options.edgeRoles ?? {}).filter(([key]) => keptPieces.has(key.slice(0, key.lastIndexOf('/'))));
    const opened = engine.open(source, {
      ...options,
      pieceRoles: { ...options.pieceRoles, ...roles.pieceRoles },
      edgeRoles: { ...Object.fromEntries(keptEdges), ...roles.edgeRoles },
    });
    if (!opened.ok) { setNotice(opened.error.message); return; }
    dispatch({ type: 'reidentified', session: opened.value });
    checkMeasurements(opened.value);
  };

  const send = async () => {
    if (!draft.text.trim()) return;
    if (!document) { setNotice('먼저 DXF 패턴을 열어 주세요.'); return; }
    const { session } = document;
    if (!session.measurements.ok) { checkMeasurements(session); return; }
    const requestId = crypto.randomUUID();
    const edges = state.selection.edges;
    const { labels } = describeSelection(session, edges);
    const previousTurns = state.turns;
    setNotice(null);
    dispatch({ type: 'send', requestId, conversationId: crypto.randomUUID(), selectionLabels: labels });
    const question = { text: draft.text.trim(), attachments: draft.attachments, selectionLabels: labels };
    const context = toPatternContext(session, session.measurements.value, question, edges, previousTurns);
    const result = await callAi(() => desktop.analyze(requestId, context));
    dispatch(result.ok ? { type: 'analyzed', requestId, analysis: result.value } : { type: 'ai-failed', requestId, error: result.error });
  };

  const chooseSymptom = async (symptomId: SymptomId) => {
    if (!document?.session.measurements.ok || step.name !== 'symptoms') return;
    const chosen = step.analysis.symptoms.find(({ id }) => id === symptomId);
    if (!chosen?.canModify) return;
    const { lostAttachments } = step.question;
    if (lostAttachments.length > 0) {
      setNotice(`이 대화에 첨부했던 파일(${lostAttachments.join(', ')})을 다시 넣고 질문을 다시 보내 주세요.`);
      return;
    }
    const { session } = document;
    const requestId = crypto.randomUUID();
    const context = toPatternContext(
      session, document.session.measurements.value, step.question, step.question.edges, state.turns.slice(0, -1),
    );
    setNotice(null);
    dispatch({ type: 'propose', requestId, symptomId });
    const result = await callAi(() => desktop.propose(requestId, { ...context, symptomId, analysis: step.analysis }));
    if (!result.ok) { dispatch({ type: 'ai-failed', requestId, error: result.error }); return; }
    const now = latest.current.step;
    if (now.name !== 'proposing' || now.requestId !== requestId) return;
    const { cards, rejected } = toSolutionCards(engine, session, result.value);
    if (result.value.proposals.length > 0 && cards.length === 0) {
      dispatch({ type: 'ai-failed', requestId, error: NO_SOLUTION });
      return;
    }
    dispatch({ type: 'proposed', requestId, summary: result.value.summary, cards, evidence: result.value.evidence });
    if (rejected > 0) setNotice(`도형이 성립하지 않는 해결안 ${rejected}개를 제외했습니다.`);
  };

  const cancel = async () => {
    if (step.name !== 'analyzing' && step.name !== 'proposing') return;
    const { requestId } = step;
    dispatch({ type: 'ai-failed', requestId, error: { code: 'cancelled', message: '' } });
    await desktop.cancelAi(requestId);
  };

  const attach = async (source: 'files' | 'folder') => {
    const startedAt = visit.current;
    const picked = await desktop.pickAttachments(source);
    if (startedAt !== visit.current) {
      if (picked.ok) await Promise.all(picked.value.map(({ id }) => desktop.removeAttachment(id)));
      return;
    }
    if (picked.ok) dispatch({ type: 'attached', attachments: picked.value });
    else report(picked.error);
  };

  const startExport = useCallback(async () => {
    if (!document) { setNotice('열린 패턴이 없어 내보낼 내용이 없습니다.'); return; }
    if (state.past.length === 0) { setNotice('적용한 수정이 없어 내보낼 내용이 없습니다.'); return; }
    if (step.name === 'solutions') { setNotice('보고 있는 해결안은 아직 적용되지 않았습니다. 적용하거나 이전 단계로 돌아간 뒤 내보내 주세요.'); return; }
    const { id: documentId, session } = document;
    const fileName = await desktop.suggestExportName(documentId);
    if (latest.current.document?.session !== session) return;
    setDialog({ name: 'export', documentId, session, fileName, isSaving: false, error: null });
  }, [desktop, document, state.past.length, step.name]);

  const confirmExport = async () => {
    if (dialog?.name !== 'export' || dialog.isSaving) return;
    const fail = (error: string | null) => setDialog({ ...dialog, isSaving: false, error });
    const checked = engine.exportDxf(dialog.session);
    if (!checked.ok) { fail(checked.error.message); return; }
    setDialog({ ...dialog, isSaving: true, error: null });
    const saved = await desktop.saveDxf(dialog.documentId, dialog.fileName, checked.value);
    if (saved.ok) setDialog({ name: 'exported', ...saved.value });
    else fail(saved.error.code === 'cancelled' ? null : saved.error.message);
  };

  const openSettings = useCallback(async () => {
    setDialog({ name: 'settings', hasKey: await desktop.hasApiKey(), isSaving: false, error: null });
  }, [desktop]);

  const saveApiKey = async (key: string) => {
    if (dialog?.name !== 'settings') return;
    setDialog({ ...dialog, isSaving: true, error: null });
    const saved = await desktop.setApiKey(key);
    setDialog(saved.ok ? null : { ...dialog, isSaving: false, error: saved.error.message });
  };

  const clearApiKey = async () => {
    if (dialog?.name !== 'settings') return;
    const cleared = await desktop.clearApiKey();
    if (cleared.ok) await openSettings();
    else setDialog({ ...dialog, error: cleared.error.message });
  };

  const isWaiting = step.name === 'analyzing' || step.name === 'proposing';
  const newConversation = useCallback(() => {
    if (isWaiting) return;
    visit.current += 1;
    setNotice(null);
    dispatch({ type: 'new-conversation' });
  }, [dispatch, isWaiting]);
  const togglePanel = useCallback(() => setIsPanelOpen((isOpen) => !isOpen), []);

  const openConversation = async (id: string) => {
    if (isWaiting) return;
    if (!document) { setNotice('대화 기록을 열려면 먼저 DXF 패턴을 가져와 주세요.'); return; }
    visit.current += 1;
    const startedAt = visit.current;
    const record = await desktop.loadConversation(id);
    if (startedAt !== visit.current || latest.current.document?.session !== document.session || latest.current.step !== step) return;
    const restored = restoreStep(engine, document, record?.state);
    if (!record || !restored.ok) { setNotice(restored.ok ? null : restored.error); return; }
    setNotice(null);
    dispatch({ type: 'restored', conversationId: id, title: record.title, step: restored.value });
  };

  useEffect(() => {
    const save = async () => {
      const snapshot = toSnapshot(state);
      const id = state.conversationId;
      try {
        if (snapshot && id) await desktop.saveConversation({ id, title: state.title, updatedAt: new Date().toISOString(), state: snapshot });
        setHistory(await desktop.listConversations());
      } catch (error) {
        console.error('Conversation history is unavailable', error);
        setNotice('대화 기록을 저장하지 못했습니다.');
      }
    };
    void save();
    // Only an answered step is worth saving; typing and selecting are not.
  }, [desktop, state.step]);

  useEffect(() => {
    const commands: Record<MenuCommand, () => unknown> = {
      open, export: startExport, settings: openSettings,
      undo: () => dispatch({ type: 'undo' }),
      redo: () => dispatch({ type: 'redo' }),
      'new-conversation': newConversation,
      'toggle-panel': togglePanel,
      'fit-view': () => setFitRequest((count) => count + 1),
    };
    return desktop.onMenuCommand((command) => {
      // A modal dialog owns the screen, except that another file or settings may replace it.
      if (dialog && command !== 'open' && command !== 'settings') return;
      void commands[command]();
    });
  }, [desktop, dialog, dispatch, newConversation, open, openSettings, startExport, togglePanel]);

  return {
    state, dialog, notice, isPanelOpen, fitRequest, history, openConversation,
    open, chooseOpenOptions, assignRoles, send, chooseSymptom, cancel, attach,
    removeAttachment: async (id: string) => { dispatch({ type: 'attachment-removed', id }); await desktop.removeAttachment(id); },
    setDraftText: (text: string) => dispatch({ type: 'draft-text', text }),
    select: (selection: PatternSelection) => dispatch({ type: 'select', selection }),
    showSolution: (index: number) => dispatch({ type: 'solution-index', index }),
    back: () => dispatch({ type: 'back' }),
    apply: () => { setNotice(null); dispatch({ type: 'apply' }); },
    confirmExport, openSettings, saveApiKey, clearApiKey, newConversation, togglePanel,
    closeDialog: () => setDialog(null),
    dismissNotice: () => setNotice(null),
  };
}
