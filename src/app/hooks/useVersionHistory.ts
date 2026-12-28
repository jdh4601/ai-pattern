import { useEffect, useRef, useState } from 'react';
import type { DesktopApi } from '../../shared/desktop';
import type { PatternEngine, PatternSession } from '../../shared/pattern';
import { ORIGINAL_VERSION, type VersionScope } from '../../shared/version-history';
import { isPending } from '../state';
import { entryOf, replayVersion, sessionOf } from '../versions';
import type { Screen } from './useScreen';

const scopeOf = ({ pattern }: PatternSession): VersionScope => ({ size: pattern.size, units: pattern.units });

export function useVersionHistory(desktop: DesktopApi, engine: PatternEngine, screen: Screen) {
  const { state, dispatch, latestState } = screen;
  const [loading, setLoading] = useState<{ root: PatternSession; id: string } | null>(null);
  const activeReplay = useRef<typeof loading>(null);
  const root = state.versionHistory?.root;
  const documentId = state.document?.id;

  useEffect(() => {
    if (!root || !documentId) return;
    let active = true;
    const load = async () => {
      try {
        const records = await desktop.loadVersionHistory(documentId, scopeOf(root));
        if (active) dispatch({ type: 'versions-loaded', root, records });
      } catch (error) {
        if (active && latestState().versionHistory?.root === root) screen.reportFailure('수정 이력을 불러오지 못했습니다.', error);
      }
    };
    void load();
    return () => { active = false; };
  }, [desktop, root, documentId, dispatch, latestState]);

  const apply = () => {
    const before = latestState();
    if (!before.versionHistory || !before.document || activeReplay.current?.root === before.versionHistory.root) return;
    const versionId = crypto.randomUUID();
    screen.showNotice(null);
    dispatch({ type: 'apply', versionId, createdAt: new Date().toISOString() });
    const history = latestState().versionHistory;
    const entry = history && entryOf(history, versionId);
    if (!entry) return;
    const { id } = before.document;
    const scope = scopeOf(before.versionHistory.root);
    void desktop.appendVersion(id, scope, entry.record).catch(error => {
      if (latestState().document?.id === id) screen.reportFailure('수정 이력을 저장하지 못했습니다.', error);
      else console.error('수정 이력을 저장하지 못했습니다.', error);
    });
  };

  const goVersion = async (clicked: string) => {
    const { versionHistory: history, step } = latestState();
    if (!history || isPending(step) || activeReplay.current?.root === history.root || screen.latestDialog()) return;
    const id = clicked === history.currentId ? history.entries.at(-1)?.record.id ?? ORIGINAL_VERSION : clicked;
    if (id === history.currentId || (id !== ORIGINAL_VERSION && (!entryOf(history, id) || entryOf(history, id)?.unavailable))) return;
    const visit = screen.leave();
    screen.showNotice(null);
    if (sessionOf(history, id)) { dispatch({ type: 'go-version', id }); return; }
    const request = { root: history.root, id };
    activeReplay.current = request;
    setLoading(request);
    try {
      const result = await replayVersion(history, id, engine, () => screen.visit() === visit && latestState().versionHistory?.root === history.root && latestState().step === step);
      const now = latestState();
      if (now.versionHistory?.root !== history.root) return;
      dispatch({ type: 'version-replayed', root: history.root, result });
      if (screen.visit() !== visit || now.versionHistory.currentId !== history.currentId || now.step !== step || isPending(now.step) || screen.latestDialog()) return;
      if (result.cancelled) return;
      if (result.failedId) screen.showNotice('이 버전은 다시 만들 수 없습니다.');
      else dispatch({ type: 'go-version', id });
    } finally {
      if (activeReplay.current === request) { activeReplay.current = null; setLoading(null); }
    }
  };

  const travel = (type: 'undo' | 'redo') => {
    const { versionHistory, step } = latestState();
    if (!versionHistory || isPending(step) || activeReplay.current?.root === versionHistory.root) return;
    dispatch({ type });
  };

  return { apply, goVersion, travel, loadingVersionId: loading?.root === root ? loading?.id ?? null : null };
}
