import { useRef, useState } from 'react';

import type { DesktopApi, OpenedDxf } from '../../shared/desktop';
import { seamEngine } from '../../core';
import type { ConfirmedSeam, OpenOptions, PatternEngine, PatternSession, PieceDirections, SeamEngine, SeamPair } from '../../shared/pattern';
import type { PieceDialogProps } from '../../shared/ui';
import { describeAbilities } from '../abilities';
import { pieceStates } from '../piece-states';
import { isPending } from '../state';
import { replayVersion } from '../versions';
import type { Screen } from './useScreen';

type ChosenRoles = Parameters<PieceDialogProps['onConfirm']>[0];

/** Line roles chosen for a piece's old role would block reading its lines again. */
function withRoles({ options, pattern }: PatternSession, roles: ChosenRoles): OpenOptions {
  const keptPieces = new Set(pattern.pieces.filter(({ id, role }) => (roles.pieceRoles[id] ?? role) === role).map(({ id }) => id));
  const keptEdges = Object.entries(options.edgeRoles ?? {}).filter(([key]) => keptPieces.has(key.slice(0, key.lastIndexOf('/'))));
  return {
    ...options,
    pieceRoles: { ...options.pieceRoles, ...roles.pieceRoles },
    edgeRoles: { ...Object.fromEntries(keptEdges), ...roles.edgeRoles },
  };
}

/** Says what the AI can still change when the neck and collar cannot be measured. */
function describeRest(engine: PatternEngine, session: PatternSession): string {
  const { armhole, bodyWidthPieces, sleeveWidthPieces } = describeAbilities(engine, session);
  const names = [
    ...(session.pattern.pieces.some(({ canChangeLength }) => canChangeLength) ? ['기장'] : []),
    ...(armhole ? ['암홀'] : []), ...(bodyWidthPieces ? ['품'] : []), ...(sleeveWidthPieces ? ['소매통'] : []),
  ];
  const reasons = new Set(session.pattern.pieces.flatMap(({ role, blocked }) => (blocked && role !== 'collar' ? [blocked.message] : [])));
  return names.length > 0 ? `목과 카라는 자동으로 수정할 수 없지만, ${names.join('·')} 수정과 진단은 AI에 요청할 수 있습니다.` : [NO_CHANGES, ...reasons].join(' ');
}
const NO_CHANGES = '도면을 자동으로 수정할 수는 없지만, AI에 질문해 진단을 받을 수 있습니다.';

/** Asks for roles when they can help, and otherwise says why the drawing cannot be changed. Questions work either way. */
export function checkMeasurements(engine: PatternEngine, screen: Screen, session: PatternSession): void {
  const { measurements } = session;
  const error = measurements.ok ? null : measurements.error;
  const canAssign = error !== null && error.code !== 'unsupported-pattern';
  screen.showDialog(canAssign ? { name: 'pieces', message: error.message } : null);
  const notices = [
    ...(error && !canAssign ? [`${error.message} ${describeRest(engine, session)}`] : []),
    ...(session.pattern.unreadable ?? []).map(({ name, message: reason }) => `‘${name}’ 조각: ${reason}`),
  ];
  if (notices.length > 0) screen.showNotice(notices.join(' '));
}

export function useFiles(
  desktop: DesktopApi,
  engine: PatternEngine,
  screen: Screen,
  stopRequest: (requestId: string) => Promise<void>,
  onOpened?: () => void,
) {
  const openFile = (file: OpenedDxf, options: OpenOptions = {}) => {
    const opened = engine.open(file.text, {
      ...options, ...(file.pieceUp ? { pieceUp: file.pieceUp } : {}), ...(file.seamPairs ? { seamPairs: file.seamPairs } : {}),
    });
    if (!opened.ok) {
      const { code, message, sizes = [] } = opened.error;
      const canChoose = code === 'size-required' || code === 'size-not-found' || code === 'unknown-units';
      if (canChoose) screen.showDialog({ name: 'open-options', file, options, message, sizes, needsUnits: code === 'unknown-units' });
      else screen.showNotice(message);
      return;
    }
    const { step } = screen.latestState();
    if (isPending(step)) void stopRequest(step.requestId);
    screen.leave();
    screen.dispatch({ type: 'opened', documentId: file.documentId, fileName: file.fileName, session: opened.value });
    onOpened?.();
    screen.showNotice(null);
    checkMeasurements(engine, screen, opened.value);
  };

  const open = async () => {
    try {
      const file = await desktop.openDxf();
      if (file.ok) openFile(file.value);
      else screen.report(file.error);
    } catch (error) {
      screen.reportFailure('파일을 열지 못했습니다. 다시 시도해 주세요.', error);
    }
  };

  const chooseOpenOptions = (chosen: OpenOptions) => {
    const dialog = screen.latestDialog();
    if (dialog?.name === 'open-options') openFile(dialog.file, { ...dialog.options, ...chosen });
  };

  const assignRoles = (roles: ChosenRoles) => {
    const { document, versionHistory } = screen.latestState();
    if (!document) return;
    const opened = engine.open(versionHistory?.root.source ?? document.session.source, withRoles(document.session, roles));
    if (!opened.ok) { screen.showNotice(opened.error.message); return; }
    screen.dispatch({ type: 'reidentified', session: opened.value });
    checkMeasurements(engine, screen, opened.value);
  };

  const showPieceStatus = () => {
    const { document } = screen.latestState();
    if (!document || screen.latestDialog()) return;
    screen.showDialog({ name: 'piece-status', pattern: document.session.pattern, states: pieceStates(engine, document.session) });
  };

  /**
   * Reads the original again and repeats the changes made so far, because they depend on which end is up.
   * The dialog stays until everything is ready, so the unchanged original is never on screen in between.
   */
  const reopen = async (added: OpenOptions, isStillWanted: () => boolean, onReady: () => void, failed: string) => {
    const { document, versionHistory: history, step } = screen.latestState();
    if (!document || !history || isPending(step)) return;
    const opened = engine.open(history.root.source, { ...document.session.options, ...added });
    if (!opened.ok) { screen.showDialog(null); screen.showNotice(opened.error.message); return; }
    const root = opened.value;
    const isCurrent = () => isStillWanted() && screen.latestState().versionHistory === history;
    const untouched = { ...history, root, entries: history.entries.map(({ record }) => ({ record })) };
    const result = await replayVersion(untouched, history.currentId, engine, isCurrent);
    if (result.cancelled || !isCurrent()) return;
    onReady();
    screen.dispatch({ type: 'reidentified', session: root });
    screen.dispatch({ type: 'version-replayed', root, result });
    if (result.failedId) screen.showNotice(failed);
    else screen.dispatch({ type: 'go-version', id: history.currentId });
  };

  const [isSaving, setIsSaving] = useState(false);
  // Two clicks can arrive before the buttons are seen as disabled.
  const saving = useRef(false);

  /**
   * Saves an answer before the screen shows it, so that closing the app right after cannot lose it.
   * A failed save is told, and the answer still counts while the file is open.
   */
  const saveThenReopen = async (added: OpenOptions, save: (documentId: string) => Promise<void>, onReady: () => void,
    replayFailed: string, saveFailed: string) => {
    const { document, versionHistory: history, step } = screen.latestState();
    if (saving.current || !document || !history || isPending(step)) return;
    const readable = engine.open(history.root.source, { ...document.session.options, ...added });
    if (!readable.ok) { screen.showDialog(null); screen.showNotice(readable.error.message); return; }
    saving.current = true;
    setIsSaving(true);
    let failure: { error: unknown } | null = null;
    try {
      await save(document.id);
    } catch (error) {
      failure = { error };
    }
    if (screen.latestState().document?.id === document.id) await reopen(added, () => true, onReady, replayFailed);
    saving.current = false;
    setIsSaving(false);
    if (failure) screen.reportFailure(saveFailed, failure.error);
  };

  const assignDirections = async (pieceUp: PieceDirections) => {
    const shown = screen.latestDialog();
    const options = screen.latestState().document?.session.options;
    if (!shown) return;
    await saveThenReopen({ pieceUp: { ...options?.pieceUp, ...pieceUp } }, (documentId) => desktop.saveDirections(documentId, pieceUp),
      () => { if (screen.latestDialog() === shown) screen.showDialog(null); },
      '바뀐 방향으로는 이전 수정을 다시 만들 수 없어 원본을 표시합니다.',
      '확인한 방향을 저장하지 못했습니다. 이 파일을 다시 열면 방향을 다시 확인해 주세요.');
  };

  const applySeams = (seamPairs: readonly ConfirmedSeam[]) => void saveThenReopen({ seamPairs },
    (documentId) => desktop.saveSeams(documentId, seamPairs), () => undefined,
    '확인한 짝으로는 이전 수정을 다시 만들 수 없어 원본을 표시합니다.',
    '확인한 봉제선을 저장하지 못했습니다. 이 파일을 다시 열면 짝을 다시 확인해 주세요.');

  /** Returns why the lines cannot be a seam. The drawing is then read again, as with the directions. */
  const confirmSeam: SeamEngine['confirmSeam'] = (session, kind, a, b) => {
    const confirmed = seamEngine.confirmSeam(session, kind, a, b);
    if (confirmed.ok) applySeams(confirmed.value);
    return confirmed;
  };

  const removeSeam = (session: PatternSession, pair: SeamPair) => applySeams(seamEngine.removeSeam(session, pair));

  return { open, openFile, chooseOpenOptions, assignRoles, showPieceStatus, assignDirections, confirmSeam, removeSeam, isSaving };
}
