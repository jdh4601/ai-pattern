import { useCallback, useEffect, useReducer, useRef, useState } from 'react';

import type { AiError, SymptomId } from '../shared/ai';
import type { ConversationSummary, DesktopApi, FileError, MenuCommand, OpenedDxf } from '../shared/desktop';
import type { OpenOptions, PatternEngine, PatternSession } from '../shared/pattern';
import { err, type Result } from '../shared/result';
import type { PatternSelection, PieceDialogProps } from '../shared/ui';
import { restoreStep, toSnapshot } from './conversation';
import type { Dialog } from './dialog';
import { describeSelection, toPatternContext } from './selection';
import { toSolutionCards } from './solutions';
import { initialState, reduce } from './state';

const CONNECTION_FAILED: AiError = { code: 'connection-failed', message: '연결 실패. 잠시 후 다시 보내 주세요.' };
const NO_SOLUTION: AiError = { code: 'invalid-response', message: '이 패턴에 적용할 수 있는 해결안을 만들지 못했습니다. 질문을 바꿔 다시 보내 주세요.' };
const UNMEASURED = '앞판, 뒤판, 카라와 목둘레를 찾지 못해 AI에 물을 수 없습니다.';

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
  const [state, dispatch] = useReducer(reduce, initialState);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isPanelOpen, setIsPanelOpen] = useState(true);
  const refs = useRef<readonly PatternSelection['edges'][number][]>([]);
  const [history, setHistory] = useState<readonly ConversationSummary[]>([]);
  const conversationId = useRef<string | null>(null);
  const { document, step, draft } = state;

  const report = useCallback((error: FileError) => { if (error.code !== 'cancelled') setNotice(error.message); }, []);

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
    conversationId.current = null;
    dispatch({ type: 'opened', documentId: file.documentId, fileName: file.fileName, session });
    setNotice(null);
    setDialog(session.measurements.ok ? null : { name: 'pieces', message: session.measurements.error.message });
  }, [engine]);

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
    const { source, options } = document.session;
    openFile({ documentId: document.id, fileName: document.fileName, text: source }, {
      ...options,
      pieceRoles: { ...options.pieceRoles, ...roles.pieceRoles },
      edgeRoles: { ...options.edgeRoles, ...roles.edgeRoles },
    });
  };

  const send = async () => {
    if (!document || !draft.text.trim()) return;
    const { session } = document;
    if (!session.measurements.ok) { setNotice(UNMEASURED); return; }
    const requestId = crypto.randomUUID();
    const edges = state.selection.edges;
    const { labels } = describeSelection(session, edges);
    refs.current = edges;
    conversationId.current ??= crypto.randomUUID();
    setNotice(null);
    dispatch({ type: 'send', requestId, selectionLabels: labels });
    const question = { text: draft.text.trim(), attachments: draft.attachments, selectionLabels: labels };
    const context = toPatternContext(session, session.measurements.value, question, edges);
    const result = await callAi(() => desktop.analyze(requestId, context));
    dispatch(result.ok ? { type: 'analyzed', requestId, analysis: result.value } : { type: 'ai-failed', requestId, error: result.error });
  };

  const chooseSymptom = async (symptomId: SymptomId) => {
    if (!document?.session.measurements.ok || step.name !== 'symptoms' || symptomId !== 'seam-wavy') return;
    const { session } = document;
    const requestId = crypto.randomUUID();
    const context = toPatternContext(session, document.session.measurements.value, step.question, refs.current);
    setNotice(null);
    dispatch({ type: 'propose', requestId });
    const result = await callAi(() => desktop.propose(requestId, { ...context, symptomId, analysis: step.analysis }));
    if (!result.ok) { dispatch({ type: 'ai-failed', requestId, error: result.error }); return; }
    const { cards, rejected } = toSolutionCards(engine, session, result.value);
    if (cards.length === 0) { dispatch({ type: 'ai-failed', requestId, error: NO_SOLUTION }); return; }
    dispatch({ type: 'proposed', requestId, cards });
    if (rejected > 0) setNotice(`도형이 성립하지 않는 해결안 ${rejected}개를 제외했습니다.`);
  };

  const cancel = async () => {
    if (step.name === 'analyzing' || step.name === 'proposing') await desktop.cancelAi(step.requestId);
  };

  const attach = async (source: 'files' | 'folder') => {
    const picked = await desktop.pickAttachments(source);
    if (picked.ok) dispatch({ type: 'attached', attachments: picked.value });
    else report(picked.error);
  };

  const startExport = useCallback(async () => {
    if (!document) return;
    if (state.past.length === 0) { setNotice('적용한 수정이 없어 내보낼 내용이 없습니다.'); return; }
    setDialog({ name: 'export', fileName: await desktop.suggestExportName(document.id), isSaving: false, error: null });
  }, [desktop, document, state.past.length]);

  const confirmExport = async () => {
    if (!document || dialog?.name !== 'export' || dialog.isSaving) return;
    const fail = (error: string | null) => setDialog({ ...dialog, isSaving: false, error });
    const checked = engine.exportDxf(document.session);
    if (!checked.ok) { fail(checked.error.message); return; }
    setDialog({ ...dialog, isSaving: true, error: null });
    const saved = await desktop.saveDxf(document.id, dialog.fileName, checked.value);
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

  const clearApiKey = async () => { await desktop.clearApiKey(); await openSettings(); };

  const isWaiting = step.name === 'analyzing' || step.name === 'proposing';
  const newConversation = useCallback(() => {
    if (isWaiting) return;
    conversationId.current = null;
    setNotice(null);
    dispatch({ type: 'new-conversation' });
  }, [isWaiting]);
  const togglePanel = useCallback(() => setIsPanelOpen((isOpen) => !isOpen), []);

  const openConversation = async (id: string) => {
    if (!document || isWaiting) return;
    const record = await desktop.loadConversation(id);
    const restored = restoreStep(engine, document, record?.state);
    if (!record || !restored.ok) { setNotice(restored.ok ? null : restored.error); return; }
    conversationId.current = id;
    refs.current = restored.value.edges;
    setNotice(null);
    dispatch({ type: 'restored', title: record.title, step: restored.value.step });
  };

  useEffect(() => {
    const save = async () => {
      const snapshot = toSnapshot(state, refs.current);
      const id = conversationId.current;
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
    };
    return desktop.onMenuCommand((command) => {
      // A modal dialog owns the screen, except that another file or settings may replace it.
      if (dialog && command !== 'open' && command !== 'settings') return;
      void commands[command]();
    });
  }, [desktop, dialog, newConversation, open, openSettings, startExport, togglePanel]);

  return {
    state, dialog, notice, isPanelOpen, history, openConversation,
    open, chooseOpenOptions, assignRoles, send, chooseSymptom, cancel, attach,
    removeAttachment: async (id: string) => { dispatch({ type: 'attachment-removed', id }); await desktop.removeAttachment(id); },
    setDraftText: (text: string) => dispatch({ type: 'draft-text', text }),
    select: (selection: PatternSelection) => dispatch({ type: 'select', selection }),
    showSolution: (index: number) => dispatch({ type: 'solution-index', index }),
    back: () => dispatch({ type: 'back' }),
    apply: () => { setNotice(null); dispatch({ type: 'apply' }); },
    confirmExport, openSettings, saveApiKey, clearApiKey, newConversation, togglePanel,
    editPieces: () => setDialog({ name: 'pieces', message: '조각의 역할을 확인해 주세요.' }),
    closeDialog: () => setDialog(null),
    dismissNotice: () => setNotice(null),
  };
}
