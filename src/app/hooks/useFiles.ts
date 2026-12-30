import type { DesktopApi, OpenedDxf } from '../../shared/desktop';
import type { OpenOptions, PatternEngine, PatternSession } from '../../shared/pattern';
import type { PieceDialogProps } from '../../shared/ui';
import { describeAbilities } from '../abilities';
import { isPending } from '../state';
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
  return names.length > 0 ? `목과 카라는 자동으로 수정할 수 없지만, ${names.join('·')} 수정과 진단은 AI에 요청할 수 있습니다.` : NO_CHANGES;
}
const NO_CHANGES = '도면을 자동으로 수정할 수는 없지만, AI에 질문해 진단을 받을 수 있습니다.';

/** Asks for roles when they can help, and otherwise says why the drawing cannot be changed. Questions work either way. */
export function checkMeasurements(engine: PatternEngine, screen: Screen, session: PatternSession): void {
  const { measurements } = session;
  const error = measurements.ok ? null : measurements.error;
  const canAssign = error !== null && error.code !== 'unsupported-pattern';
  screen.showDialog(canAssign ? { name: 'pieces', message: error.message } : null);
  if (error && !canAssign) {
    screen.showNotice(`${error.message} ${describeRest(engine, session)}`);
  }
}

export function useFiles(desktop: DesktopApi, engine: PatternEngine, screen: Screen, stopRequest: (requestId: string) => Promise<void>) {
  const openFile = (file: OpenedDxf, options: OpenOptions = {}) => {
    const opened = engine.open(file.text, options);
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

  return { open, openFile, chooseOpenOptions, assignRoles };
}
