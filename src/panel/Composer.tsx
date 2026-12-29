import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';

import { AWAITING_INPUT } from '../shared/awaiting-input';
import removeIcon from '../shared/icons/remove.svg';
import sendActiveIcon from '../shared/icons/send-active.svg';
import sendInactiveIcon from '../shared/icons/send-inactive.svg';
import type { Draft, PanelProps } from '../shared/ui';
import { AttachMenu } from './AttachMenu';
import { AttachmentChips } from './AttachmentChips';
import styles from './Composer.module.css';
import { isComposing } from './isComposing';

type ComposerProps = Pick<PanelProps, 'draft' | 'focusRequest' | 'onDraftTextChange' | 'onRemoveSelection' | 'onAttach' | 'onRemoveAttachment' | 'onSend'> & {
  isPending: boolean;
  /** True before the first question of a conversation. */
  isFirstQuestion: boolean;
  /** Files are held over the panel and can be let go. */
  isDraggingFiles: boolean;
};

/** Moves the cursor to the input on request. `isAwaiting` lasts until something is typed, also when the window loses the focus. */
function useRequestedFocus(focusRequest: number, isEmpty: boolean) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [isAwaiting, setIsAwaiting] = useState(false);
  const isEmptyNow = useRef(isEmpty);
  useLayoutEffect(() => { isEmptyNow.current = isEmpty; });
  // Not a plain effect: a key pressed right after the cursor moved must already find the mark.
  useLayoutEffect(() => {
    if (focusRequest === 0) return;
    ref.current?.focus({ preventScroll: true });
    setIsAwaiting(isEmptyNow.current);
  }, [focusRequest]);
  return { ref, isAwaiting: isAwaiting && isEmpty, stopAwaiting: () => setIsAwaiting(false) };
}

function hintFor(draft: Draft, isDraggingFiles: boolean): string {
  if (isDraggingFiles) return '여기에 놓으면 첨부합니다';
  return hasContext(draft) ? '드래그한 부분이나 파일을 더 넣을 수 있습니다' : '도식화 이미지나 작업지시서를 드래그하여 넣어보세요';
}

const hasContext = (draft: Draft): boolean => draft.selectionCount > 0 || draft.attachments.length > 0;

export function Composer(props: ComposerProps) {
  const { draft, isPending, onSend } = props;
  const { ref, isAwaiting, stopAwaiting } = useRequestedFocus(props.focusRequest, draft.text === '');
  const canSend = !isPending && draft.text.trim() !== '';
  const isFilled = draft.text !== '' || hasContext(draft);

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey) return;
    if (isComposing(event)) return;
    event.preventDefault();
    if (canSend) onSend();
  }

  return (
    <div className={[styles.box, isFilled && styles.filled, props.isDraggingFiles && styles.dropping].filter(Boolean).join(' ')}>
      {draft.attachments.length > 0 && <AttachmentChips attachments={draft.attachments} onRemove={props.onRemoveAttachment} />}
      <div className={styles.line}>
        {draft.selectionCount > 0 && (
          <span className={styles.selection}>
            선택 영역
            <button type="button" className={styles.selectionRemove} aria-label="선택 영역 삭제" onClick={() => props.onRemoveSelection(0)}>
              <img src={removeIcon} alt="" />
            </button>
          </span>
        )}
        <textarea ref={ref} {...{ [AWAITING_INPUT]: isAwaiting || undefined }} className={styles.input} aria-label="질문" rows={1} value={draft.text}
          placeholder={props.isFirstQuestion ? '무엇을 수정해볼까요?' : '이어서 물어보세요'}
          onChange={(event) => { stopAwaiting(); props.onDraftTextChange(event.target.value); }}
          onCompositionStart={stopAwaiting} onKeyDown={handleKeyDown} />
      </div>
      <div className={styles.footer}>
        <div className={styles.footerStart}>
          <AttachMenu onAttach={props.onAttach} />
          <span className={styles.hint}>{hintFor(draft, props.isDraggingFiles)}</span>
        </div>
        <button type="button" className={canSend ? `${styles.send} ${styles.sendActive}` : styles.send} aria-label="보내기"
          disabled={!canSend} onClick={onSend}>
          <img src={canSend ? sendActiveIcon : sendInactiveIcon} alt="" />
        </button>
      </div>
    </div>
  );
}
