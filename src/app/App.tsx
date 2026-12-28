import { useState } from 'react';

import { PatternCanvas, SolutionDrawing, StatusBar, Toolbar } from '../canvas';
import { patternEngine } from '../core';
import { Panel } from '../panel';
import type { DesktopApi } from '../shared/desktop';
import type { PatternSession, SnapMode } from '../shared/pattern';
import { err } from '../shared/result';
import type { Tool } from '../shared/ui';
import { Dialogs } from './Dialogs';
import type { Step } from './state';
import { useWorkspace } from './useWorkspace';
import { toPanelView } from './view';

import styles from './App.module.css';

const DEFAULT_PANEL_WIDTH = 440;
const STATUS_MESSAGES: Readonly<Partial<Record<Step['name'], string>>> = {
  symptoms: '오른쪽에서 가장 가까운 증상을 고르세요',
  solutions: '주황색 선이 바뀐 모양입니다',
  applied: '변경한 패턴이 적용되었습니다',
};
const EMPTY_SESSION: PatternSession = {
  source: '',
  options: {},
  pattern: { styleName: '새 도면', units: 'mm', sizes: [], size: '', pieces: [], placements: [] },
  measurements: err({ code: 'pieces-unidentified', message: '먼저 DXF 패턴을 열어 주세요.' }),
};

export function App({ desktop }: { desktop: DesktopApi }) {
  const workspace = useWorkspace(desktop, patternEngine);
  const [tool, setTool] = useState<Tool>('ask');
  const [snapMode, setSnapMode] = useState<SnapMode>('endpoint');
  const [panelWidth, setPanelWidth] = useState(DEFAULT_PANEL_WIDTH);
  const { state, notice, isPanelOpen } = workspace;
  const { document, step, draft, selection } = state;
  const shownCard = step.name === 'solutions' ? step.cards[step.index] : undefined;
  const session = document?.session ?? EMPTY_SESSION;
  const statusMessage = document
    ? (STATUS_MESSAGES[step.name] ?? null)
    : '파일 > 열기(⌘O)로 DXF 패턴을 열 수 있습니다';

  return (
    <>
      <div className={styles.window}>
        <section className={styles.work}>
          <Toolbar
            styleName={session.pattern.styleName || '새 도면'}
            size={session.pattern.size}
            tool={tool}
            onToolChange={setTool}
          />
          <div className={styles.canvas}>
            <PatternCanvas
              key={document?.id ?? 'empty'}
              session={session}
              engine={patternEngine}
              tool={tool}
              snapMode={snapMode}
              selection={selection}
              preview={shownCard?.preview ?? null}
              fitRequest={workspace.fitRequest}
              onSelect={workspace.select}
              onSnapModeChange={setSnapMode}
            />
            {!document && (
              <button type="button" className={styles.openDxf} onClick={() => void workspace.open()}>
                DXF 열기
              </button>
            )}
          </div>
          <StatusBar tool={tool} message={statusMessage} snapMode={snapMode} onSnapModeChange={setSnapMode} />
        </section>
        {isPanelOpen ? (
          <div className={styles.panel} style={{ width: panelWidth }}>
            <Panel
              title={state.title}
              view={toPanelView(state)}
              draft={{ ...draft, hasSelection: selection.edges.length > 0 }}
              error={state.error}
              history={workspace.history}
              renderDrawing={(preview) => <SolutionDrawing preview={preview} />}
              onDraftTextChange={workspace.setDraftText}
              onRemoveSelection={() => workspace.select({ area: null, edges: [] })}
              onAttach={(source) => void workspace.attach(source)}
              onRemoveAttachment={(id) => void workspace.removeAttachment(id)}
              onSend={() => void workspace.send()}
              onCancel={() => void workspace.cancel()}
              onOpenSettings={() => void workspace.openSettings()}
              onChooseSymptom={(id) => void workspace.chooseSymptom(id)}
              onSolutionIndexChange={workspace.showSolution}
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
      {notice && (
        <div className={styles.notice} role="status">
          <span>{notice}</span>
          <button type="button" onClick={workspace.dismissNotice}>닫기</button>
        </div>
      )}
      <Dialogs workspace={workspace} />
    </>
  );
}
