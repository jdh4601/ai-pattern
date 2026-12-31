import { useEffect, useMemo, useRef, useState } from 'react';

import { CompareView } from '../canvas/CompareView';
import { PatternCanvas, SolutionDrawing, StatusBar, Toolbar } from '../canvas';
import { patternEngine, seamEngine } from '../core';
import { selectedEdges } from '../shared/selection';
import { VersionHistoryPanel } from '../history/VersionHistoryPanel';
import { ORIGINAL_VERSION } from '../shared/version-history';
import { isPending } from './state';
import { historyRows } from './versions';
import { Panel } from '../panel';
import type { DesktopApi } from '../shared/desktop';
import type { PatternSession, SnapMode } from '../shared/pattern';
import { err } from '../shared/result';
import type { SolutionCard, Tool } from '../shared/ui';
import { Dialogs } from './Dialogs';
import { originalGaps } from './original-gaps';
import { SeamPairDialog } from './SeamPairDialog';
import { StartScreen } from './StartScreen';
import { countUnknownDirections } from './piece-states';
import { useWorkspace } from './useWorkspace';
import { statusMessage, toPanelView, toPastBlocks } from './view';

import styles from './App.module.css';

const DEFAULT_PANEL_WIDTH = 440;
const EMPTY_SESSION: PatternSession = {
  source: '',
  options: {},
  pattern: { styleName: '새 도면', units: 'mm', sizes: [], size: '', pieces: [], placements: [] },
  measurements: err({ code: 'pieces-unidentified', message: '먼저 DXF 패턴을 열어 주세요.' }),
};

export function App({ desktop }: { desktop: DesktopApi }) {
  const workspace = useWorkspace(desktop, patternEngine);
  const [tool, setTool] = useState<Tool>('select');
  const [snapMode, setSnapMode] = useState<SnapMode>('endpoint');
  const [panelWidth, setPanelWidth] = useState(DEFAULT_PANEL_WIDTH);
  const historyButton = useRef<HTMLButtonElement>(null);
  const { state, notice, isPanelOpen } = workspace;
  const { document, step, draft, selection } = state;
  const [compareFor, setCompareFor] = useState<readonly SolutionCard[] | null>(null);
  const [applyFocusRequest, setApplyFocusRequest] = useState(0);
  const [isOriginalShown, setIsOriginalShown] = useState(false);
  const [suppressApplyFocus, setSuppressApplyFocus] = useState(false);
  const cards = step.name === 'solutions' ? step.cards : null;
  if (compareFor && compareFor !== cards) setCompareFor(null);
  const comparing = compareFor !== null && compareFor === cards && cards.length > 1;
  const shownCard = step.name === 'solutions' ? step.cards[step.index] : undefined;
  const prevSolutionsCardsRef = useRef<readonly SolutionCard[] | null>(null);
  useEffect(() => {
    const prev = prevSolutionsCardsRef.current;
    prevSolutionsCardsRef.current = cards;
    if (cards && cards.length > 0 && prev !== cards) {
      setSuppressApplyFocus(false);
      setApplyFocusRequest((n) => n + 1);
    }
  }, [cards]);
  const review = step.name === 'solutions' && shownCard && !comparing
    ? {
        title: shownCard.title,
        index: step.index,
        count: step.cards.length,
        cutWarnings: shownCard.preview.cutWarnings ?? [],
        focusApplyRequest: suppressApplyFocus ? 0 : applyFocusRequest,
        onIndexChange: workspace.showSolution,
        onApply: workspace.apply,
        onCancel: workspace.back,
      }
    : null;
  const session = document?.session ?? EMPTY_SESSION;
  const overview = useMemo(() => (document ? seamEngine.measureSeams(document.session) : { seams: [], questions: [] }), [document]);
  const originals = useMemo(() => {
    if (!document) return [];
    const opened = document.session.baseline?.original;
    return originalGaps((opened ? seamEngine.measureSeams(opened) : overview).seams);
  }, [document, overview]);
  const confirmedSeams = overview.seams.filter(({ pair }) => pair.isConfirmed);
  /** Optional questions only say that a seam is not checked, so they are asked last and not counted. */
  const seamQuestions = [...overview.questions].sort((a, b) => Number(a.isOptional ?? false) - Number(b.isOptional ?? false));
  const needed = seamQuestions.filter(({ isOptional }) => !isOptional).length;
  const hasAnswers = seamQuestions.length > 0 || confirmedSeams.length > 0 || originals.length > 0;
  const unchecked = overview.unchecked ?? [];
  const hasSeamBox = hasAnswers || unchecked.length > 0;
  /** The document the seam box was opened for, so it does not follow to another file. */
  const [seamsFor, setSeamsFor] = useState<string | null>(null);
  const unknown = countUnknownDirections(session);
  const statusLabel = unknown.main > 0 ? `방향 확인 ${unknown.main}개`
    : unknown.auxiliary > 0 ? `조각 상태 (부속 ${unknown.auxiliary}개 방향 미확인)` : '조각 상태';

  return (
    <>
      <div className={styles.window}>
        <section className={styles.work}>
          <Toolbar
            styleName={session.pattern.styleName || '새 도면'}
            size={session.pattern.size}
            tool={tool}
            onToolChange={setTool}
            isVersionHistoryOpen={workspace.isVersionHistoryOpen}
            versionHistoryButtonRef={historyButton}
            onToggleVersionHistory={workspace.toggleVersionHistory}
            onOpenTemplates={() => void workspace.openTemplates()}
          />
          <div className={styles.stage}>
            <VersionHistoryPanel open={workspace.isVersionHistoryOpen} hasDocument={!!document}
              currentId={state.versionHistory?.currentId ?? ORIGINAL_VERSION} entries={historyRows(state.versionHistory)}
              disabledReason={isPending(step) ? 'AI 답변을 기다리는 동안 수정 이력을 이동할 수 없습니다.' :
                workspace.loadingVersionId ? '수정 이력을 다시 만드는 중입니다.' : null}
              onCollapse={() => { workspace.toggleVersionHistory(); historyButton.current?.focus(); }} onSelect={(id) => void workspace.goVersion(id)} />
            <div className={styles.canvas}>
              <div className={styles.drawing} inert={comparing} aria-hidden={comparing || undefined}>
                <PatternCanvas
                  key={document ? `${document.id}:${workspace.openCount}` : 'empty'}
                  session={session}
                  engine={patternEngine}
                  tool={tool}
                  snapMode={snapMode}
                  selection={selection}
                  preview={shownCard?.preview ?? null}
                  review={review}
                  fitRequest={workspace.fitRequest}
                  onSelect={workspace.selectOnDrawing}
                  onSnapModeChange={setSnapMode}
                  onShowOriginalChange={setIsOriginalShown}
                />
              </div>
              {!document && (
                <StartScreen
                  isReadOnlyConversation={state.log.length > 0}
                  onOpen={() => void workspace.open()}
                  onOpenTemplates={() => void workspace.openTemplates()}
                />
              )}
              {comparing && step.name === 'solutions' && <CompareView cards={step.cards} index={step.index}
                onClose={() => {
                  setSuppressApplyFocus(true);
                  setCompareFor(null);
                }} onSelect={(index) => {
                  setSuppressApplyFocus(false);
                  setApplyFocusRequest((n) => n + 1);
                  setCompareFor(null);
                  workspace.showSolution(index);
                }} />}
              {notice && (
                <div className={styles.notice} role="status">
                  <span>{notice}</span>
                  <button type="button" onClick={workspace.dismissNotice}>닫기</button>
                </div>
              )}
            </div>
            {!comparing && document && seamsFor === document.id && (
              <SeamPairDialog key={document.id} pattern={document.session.pattern} questions={seamQuestions} confirmed={confirmedSeams} originals={originals} unchecked={unchecked}
                onRemove={(pair) => workspace.removeSeam(document.session, pair)}
                cautions={(kind, a, b) => seamEngine.cautionsFor(document.session, kind, a, b)}
                selection={selectedEdges(selection)} isBusy={isPending(step) || workspace.isSaving} onClose={() => setSeamsFor(null)}
                onConfirm={(kind, a, b) => {
                  const confirmed = workspace.confirmSeam(document.session, kind, a, b);
                  return confirmed.ok ? null : confirmed.error.message;
                }} />
            )}
          </div>
          <StatusBar tool={tool} message={comparing ? '해결안을 골라 비교 화면에서 돌아갈 수 있습니다' : statusMessage(state, isOriginalShown)} snapMode={snapMode} onSnapModeChange={setSnapMode}>
            {document && hasSeamBox && (
              <button type="button" className={styles.pieces} disabled={isPending(step) || workspace.isSaving}
                onClick={() => setSeamsFor(seamsFor === document.id ? null : document.id)}>
                {needed > 0 ? `봉제선 확인 ${needed}개` : '봉제선 확인'}
              </button>
            )}
            {document && !hasAnswers && unknown.main > 0 && (
              <button type="button" className={styles.pieces} disabled={isPending(step) || workspace.isSaving} onClick={workspace.showPieceStatus}>
                봉제선 확인은 방향 확인 뒤에
              </button>
            )}
            {document && (
              <button type="button" className={`${styles.pieces} ${unknown.main > 0 ? styles.needsAnswer : ''}`}
                disabled={isPending(step) || workspace.isSaving} onClick={workspace.showPieceStatus}>
                {statusLabel}
              </button>
            )}
          </StatusBar>
        </section>
        {isPanelOpen ? (
          <div className={styles.panel} style={{ width: panelWidth }}>
            <Panel
              title={state.title}
              view={toPanelView(state)}
              past={toPastBlocks(state)}
              draft={{ ...draft, selectionCount: selection.areas.length }}
              focusRequest={workspace.focusRequest}
              error={state.error}
              contextUsage={state.contextUsage}
              history={workspace.history}
              renderDrawing={(preview) => <SolutionDrawing preview={preview} />}
              onDraftTextChange={workspace.setDraftText}
              onRemoveSelection={workspace.removeSelection}
              onAttach={(source) => void workspace.attach(source)}
              onDropFiles={(files) => void workspace.attachDropped(files)}
              onRemoveAttachment={(id) => void workspace.removeAttachment(id)}
              onSend={() => void workspace.send()}
              onCancel={() => void workspace.cancel()}
              onOpenSettings={() => void workspace.openSettings()}
              onChooseSymptom={(id) => void workspace.chooseSymptom(id)}
              onAnswerSymptom={(id, answer) => void workspace.answerSymptom(id, answer)}
              onSolutionIndexChange={workspace.showSolution}
              onSolutionPointerNav={() => {
                setSuppressApplyFocus(false);
                setApplyFocusRequest((n) => n + 1);
              }}
              isComparingSolutions={comparing}
              onCompareSolutions={() => setCompareFor(comparing ? null : cards)}
              onApply={workspace.apply}
              onBack={workspace.back}
              onNewConversation={workspace.newConversation}
              onOpenConversation={(id) => void workspace.openConversation(id)}
              onCollapse={workspace.togglePanel}
              onWidthChange={setPanelWidth}
            />
          </div>
        ) : (
          <button type="button" className={styles.reopen} onClick={workspace.togglePanel}>대화 열기</button>
        )}
      </div>
      <Dialogs workspace={workspace} />
    </>
  );
}
