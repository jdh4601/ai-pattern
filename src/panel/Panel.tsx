import { useRef } from 'react';

import type { PanelProps } from '../shared/ui';
import { Composer } from './Composer';
import { MeasureList } from './MeasureList';
import styles from './Panel.module.css';
import { PanelHeader } from './PanelHeader';
import { ResizeHandle } from './ResizeHandle';

function Conversation(props: PanelProps) {
  const { view } = props;
  if (view.step !== 'compose') return null;
  return (
    <>
      <MeasureList title="선택한 부분" rows={view.selected} />
      <MeasureList title="함께 확인할 곳" rows={view.related} />
    </>
  );
}

export function Panel(props: PanelProps) {
  const ref = useRef<HTMLElement>(null);
  const { step } = props.view;
  const isPending = step === 'analyzing' || step === 'proposing';
  return (
    <aside ref={ref} className={styles.panel} aria-label="도우미">
      <ResizeHandle panelRef={ref} onWidthChange={props.onWidthChange} />
      <PanelHeader {...props} isPending={isPending} />
      <div className={styles.conversation}>
        <Conversation {...props} />
      </div>
      <div className={styles.inputArea}>
        <Composer {...props} isPending={isPending} isFirstQuestion={step === 'compose'} />
      </div>
    </aside>
  );
}
