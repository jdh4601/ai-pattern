import { useEffect, useRef, useState } from 'react';

import type { ConversationSummary, DesktopApi } from '../../shared/desktop';
import type { PatternEngine } from '../../shared/pattern';
import { restoreConversation, toSnapshot } from '../conversation';
import { isPending, type Step } from '../state';
import type { Screen } from './useScreen';

export function useConversations(desktop: DesktopApi, engine: PatternEngine, screen: Screen) {
  const { state, reportFailure } = screen;
  const [history, setHistory] = useState<readonly ConversationSummary[]>([]);
  const lastRefresh = useRef(0);
  /** Saving it again would move a conversation that was only read to the top of the list. */
  const restoredStep = useRef<Step | null>(null);

  const newConversation = () => {
    if (isPending(screen.latestState().step)) return;
    screen.leave();
    screen.showNotice(null);
    screen.dispatch({ type: 'new-conversation' });
  };

  const openConversation = async (id: string) => {
    const { document, step } = screen.latestState();
    if (isPending(step)) return;
    const startedAt = screen.leave();
    try {
      const record = await desktop.loadConversation(id);
      const now = screen.latestState();
      if (startedAt !== screen.visit() || now.document?.session !== document?.session || now.step !== step) return;
      if (!record) { screen.showNotice('저장된 대화를 찾지 못했습니다.'); return; }
      const restored = restoreConversation(engine, document, record.state);
      if (!restored.ok) { screen.showNotice(restored.error); return; }
      const { readOnlyFileName, ...conversation } = restored.value;
      screen.showNotice(readOnlyFileName && `${readOnlyFileName}에서 나눈 대화입니다. 수정안을 고르려면 이 파일을 연 뒤 대화를 다시 선택해 주세요.`);
      // A question about another pattern starts its own record, so that this one stays as it is.
      screen.dispatch({ type: 'restored', conversationId: readOnlyFileName ? null : id, title: record.title, ...conversation });
      restoredStep.current = screen.latestState().step;
    } catch (error) {
      if (startedAt !== screen.visit()) { console.error('A conversation that is no longer awaited failed to load', error); return; }
      reportFailure('저장된 대화를 불러오지 못했습니다.', error);
    }
  };

  useEffect(() => {
    const save = async () => {
      const id = state.conversationId;
      if (state.step === restoredStep.current) return;
      restoredStep.current = null; // Undo may return to this step after something else was saved.
      try {
        const snapshot = toSnapshot(state);
        if (!snapshot || !id) return;
        await desktop.saveConversation({ id, title: state.title, updatedAt: new Date().toISOString(), state: snapshot });
      } catch (error) {
        reportFailure('대화 기록을 저장하지 못했습니다.', error);
      }
    };
    const refresh = async () => {
      lastRefresh.current += 1;
      const refreshId = lastRefresh.current;
      await save();
      try {
        const list = await desktop.listConversations();
        if (refreshId === lastRefresh.current) setHistory(list);
      } catch (error) {
        reportFailure('대화 기록을 불러오지 못했습니다.', error);
      }
    };
    void refresh();
    // Only an answered step is worth saving; typing and selecting are not.
  }, [desktop, state.step]);

  return { history, newConversation, openConversation };
}
