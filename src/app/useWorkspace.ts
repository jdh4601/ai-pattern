import { useEffect, useRef, useState } from 'react';

import type { DesktopApi, MenuCommand } from '../shared/desktop';
import type { PatternEngine } from '../shared/pattern';
import type { PatternSelection } from '../shared/ui';
import { useAttachments } from './hooks/useAttachments';
import { useConversations } from './hooks/useConversations';
import { useExport } from './hooks/useExport';
import { useFiles } from './hooks/useFiles';
import { stopRequest, useQuestions } from './hooks/useQuestions';
import { useScreen } from './hooks/useScreen';
import { useSettings } from './hooks/useSettings';

/** A modal dialog owns the screen, except that another file or the settings may replace it. */
const ALLOWED_OVER_DIALOG: ReadonlySet<MenuCommand> = new Set(['open', 'settings']);

export function useWorkspace(desktop: DesktopApi, engine: PatternEngine) {
  const screen = useScreen();
  const { state, dialog, notice, dispatch, showDialog, showNotice, latestDialog } = screen;
  const [isPanelOpen, setIsPanelOpen] = useState(true);
  const [focusRequest, setFocusRequest] = useState(0);
  const [fitRequest, setFitRequest] = useState(0);
  const files = useFiles(desktop, engine, screen, (requestId) => stopRequest(desktop, requestId));
  const questions = useQuestions(desktop, engine, screen);
  const attachments = useAttachments(desktop, screen);
  const { startExport, confirmExport } = useExport(desktop, engine, screen);
  const settings = useSettings(desktop, screen);
  const conversations = useConversations(desktop, engine, screen);
  const select = (selection: PatternSelection) => dispatch({ type: 'select', selection });
  /** A part is dragged to ask about it, so the question can be typed right away. */
  const selectOnDrawing = (selection: PatternSelection) => {
    select(selection);
    if (selection.edges.length === 0) return;
    setIsPanelOpen(true);
    setFocusRequest((count) => count + 1);
  };
  const togglePanel = () => setIsPanelOpen((isOpen) => !isOpen);

  const commands: Record<MenuCommand, () => unknown> = {
    open: files.open,
    export: startExport,
    settings: settings.openSettings,
    undo: () => dispatch({ type: 'undo' }),
    redo: () => dispatch({ type: 'redo' }),
    'new-conversation': conversations.newConversation,
    'toggle-panel': togglePanel,
    'fit-view': () => setFitRequest((count) => count + 1),
  };
  const latestCommands = useRef(commands);
  useEffect(() => { latestCommands.current = commands; });
  useEffect(() => desktop.onMenuCommand((command) => {
    if (latestDialog() && !ALLOWED_OVER_DIALOG.has(command)) return;
    void latestCommands.current[command]();
  }), [desktop, latestDialog]);

  return {
    state, dialog, notice, isPanelOpen, fitRequest, togglePanel, confirmExport,
    ...files, ...questions, ...attachments, ...settings, ...conversations,
    setDraftText: (text: string) => dispatch({ type: 'draft-text', text }),
    select, selectOnDrawing, focusRequest,
    showSolution: (index: number) => dispatch({ type: 'solution-index', index }),
    back: () => dispatch({ type: 'back' }),
    apply: () => { showNotice(null); dispatch({ type: 'apply' }); },
    closeDialog: () => showDialog(null),
    dismissNotice: () => showNotice(null),
  };
}
