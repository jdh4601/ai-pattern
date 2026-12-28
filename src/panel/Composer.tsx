import type { KeyboardEvent } from 'react';

import removeIcon from '../shared/icons/remove.svg';
import sendActiveIcon from '../shared/icons/send-active.svg';
import sendInactiveIcon from '../shared/icons/send-inactive.svg';
import type { Draft, PanelProps } from '../shared/ui';
import { AttachMenu } from './AttachMenu';
import { AttachmentChips } from './AttachmentChips';
import styles from './Composer.module.css';

type ComposerProps = Pick<PanelProps, 'draft' | 'onDraftTextChange' | 'onRemoveSelection' | 'onAttach' | 'onRemoveAttachment' | 'onSend'> & {
  isPending: boolean;
  /** True before the first question of a conversation. */
  isFirstQuestion: boolean;
};

const hasContext = (draft: Draft): boolean => draft.hasSelection || draft.attachments.length > 0;

export function Composer(props: ComposerProps) {
  const { draft, isPending, onSend } = props;
  const canSend = !isPending && draft.text.trim() !== '';
  const isFilled = draft.text !== '' || hasContext(draft);

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey) return;
    // 229: the key press only finishes a Hangul syllable in the input method.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (canSend) onSend();
  }

  return (
    <div className={isFilled ? `${styles.box} ${styles.filled}` : styles.box}>
      {draft.attachments.length > 0 && <AttachmentChips attachments={draft.attachments} onRemove={props.onRemoveAttachment} />}
      <div className={styles.line}>
        {draft.hasSelection && (
          <span className={styles.selection}>
            선택 영역
            <button type="button" className={styles.selectionRemove} aria-label="선택 영역 삭제" onClick={props.onRemoveSelection}>
              <img src={removeIcon} alt="" />
            </button>
          </span>
        )}
        <textarea className={styles.input} aria-label="질문" rows={1} value={draft.text}
          placeholder={props.isFirstQuestion ? '문제를 적어 주세요' : '이어서 물어보세요'}
          onChange={(event) => props.onDraftTextChange(event.target.value)} onKeyDown={handleKeyDown} />
      </div>
      <div className={styles.footer}>
        <div className={styles.footerStart}>
          <AttachMenu onAttach={props.onAttach} />
          <span className={styles.hint}>
            {hasContext(draft) ? '드래그한 부분이나 파일을 더 넣을 수 있습니다' : '도면을 드래그하거나 파일을 넣어 보세요'}
          </span>
        </div>
        <button type="button" className={canSend ? `${styles.send} ${styles.sendActive}` : styles.send} aria-label="보내기"
          disabled={!canSend} onClick={onSend}>
          <img src={canSend ? sendActiveIcon : sendInactiveIcon} alt="" />
        </button>
      </div>
    </div>
  );
}
