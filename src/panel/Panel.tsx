import { useRef } from 'react';

import type { PanelProps } from '../shared/ui';
import { AppliedView } from './AppliedView';
import { Composer } from './Composer';
import { ErrorNotice } from './ErrorNotice';
import styles from './Panel.module.css';
import { PanelHeader } from './PanelHeader';
import { PastConversation } from './PastConversation';
import { PendingStatus } from './PendingStatus';
import { QuestionBubble } from './QuestionBubble';
import { ResizeHandle } from './ResizeHandle';
import { SolutionActions, SolutionView } from './SolutionView';
import { StreamingAnswer } from './StreamingAnswer';
import { SymptomList } from './SymptomList';
import { ThinkingNote } from './ThinkingNote';
import { useFileDrop } from './useFileDrop';
import { useRetry } from './useRetry';
import { useScrollToCurrent } from './useScrollToCurrent';

function Conversation(props: PanelProps) {
  const { view } = props;
  if (view.step === 'compose') return null;
  if (view.step === 'applied') return <AppliedView card={view.card} />;
  return (
    <div className={view.step === 'solutions' ? `${styles.thread} ${styles.solving}` : styles.thread}>
      {(view.step === 'analyzing' || view.step === 'symptoms') && <QuestionBubble question={view.question} />}
      {(view.step === 'analyzing' || view.step === 'proposing') && (
        <>
          {view.draft ? <StreamingAnswer text={view.draft} /> : view.thought && <ThinkingNote text={view.thought} />}
          <PendingStatus step={view.step} isWriting={Boolean(view.draft)} onCancel={props.onCancel} />
        </>
      )}
      {view.step === 'symptoms' && <SymptomList analysis={view.analysis} attachments={view.question.attachments} onChoose={props.onChooseSymptom} onAnswer={props.onAnswerSymptom} />}
      {view.step === 'solutions' && (
        <SolutionView
          summary={view.summary}
          cards={view.cards}
          index={view.index}
          evidence={view.evidence}
          skipped={view.skipped}
          attachments={view.question.attachments}
          renderDrawing={props.renderDrawing}
          onIndexChange={props.onSolutionIndexChange}
          onPointerNav={props.onSolutionPointerNav}
          isComparing={props.isComparingSolutions}
          onCompare={props.onCompareSolutions}
        />
      )}
    </div>
  );
}

export function Panel(props: PanelProps) {
  const ref = useRef<HTMLElement>(null);
  const { view } = props;
  const { step } = view;
  const retry = useRetry(props);
  const { isDraggingFiles, handlers } = useFileDrop(props.onDropFiles);
  const isPending = step === 'analyzing' || step === 'proposing';
  const { scrollerRef, currentRef } = useScrollToCurrent(`${props.title}-${step}-${props.past.length}`, {
    isPending,
    isWriting: isPending && Boolean(view.draft),
    isAnswered: step === 'symptoms' && !props.error,
    isSolutions: step === 'solutions' && !props.error,
  });
  const isFirstQuestion = step === 'compose' && props.past.length === 0;
  return (
    <aside
      ref={ref}
      className={styles.panel}
      aria-label="도우미"
      {...handlers}
    >
      <ResizeHandle panelRef={ref} onWidthChange={props.onWidthChange} />
      <PanelHeader {...props} isPending={isPending} />
      <div ref={scrollerRef} className={styles.conversation} data-testid="conversation">
        <PastConversation blocks={props.past} />
        <div ref={currentRef} data-current="">
          <Conversation {...props} />
        </div>
      </div>
      {props.view.step === 'solutions' && (
        <SolutionActions
          title={props.view.cards[props.view.index]?.title}
          canApply={props.view.cards.length > 0}
          isComparing={props.isComparingSolutions}
          onBack={props.onBack}
          onApply={props.onApply}
        />
      )}
      <div className={styles.inputArea}>
        {props.error && <ErrorNotice error={props.error} onRetry={retry} onOpenSettings={props.onOpenSettings} />}
        <Composer {...props} isPending={isPending} isFirstQuestion={isFirstQuestion} isDraggingFiles={isDraggingFiles} />
      </div>
    </aside>
  );
}
