import { useState } from 'react';

import fileIcon from '../shared/icons/file.svg';
import type { SentQuestion } from '../shared/ui';
import { ImagePreview } from './ImagePreview';
import styles from './QuestionBubble.module.css';
import { selectionLabel } from './selectionLayout';

function selectionCountOf({ selectionCount, selectionLabels }: SentQuestion): number {
  if (selectionCount !== undefined) return Math.max(0, selectionCount);
  return selectionLabels.length > 0 ? 1 : 0;
}

export function QuestionBubble({ question }: { question: SentQuestion }) {
  const [previewId, setPreviewId] = useState<string | null>(null);
  const { text, attachments } = question;
  const count = selectionCountOf(question);
  const preview = attachments.find(({ id }) => id === previewId);
  return (
    <article className={styles.bubble} aria-label="내 질문">
      {attachments.length > 0 && (
        <ul className={styles.attachments}>
          {attachments.map(({ id, name, thumbnail }) => (
            <li key={id} className={styles.attachment}>
              {thumbnail ? (
                <button type="button" className={styles.chip} aria-label={`${name} 미리보기`} onClick={() => setPreviewId(id)}>
                  <img className={styles.thumbnail} src={thumbnail} alt="" />
                  <span className={styles.name} title={name}>{name}</span>
                </button>
              ) : (
                <span className={styles.chip}>
                  <img src={fileIcon} alt="" />
                  <span className={styles.name} title={name}>{name}</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className={styles.body}>
        {Array.from({ length: count }, (_, index) => (
          <span key={index} className={styles.selection} data-selection-chip="">
            {selectionLabel(index, count)}
          </span>
        ))}
        <span className={styles.text} data-question-text="">{text}</span>
      </p>
      {preview && <ImagePreview attachment={preview} onClose={() => setPreviewId(null)} />}
    </article>
  );
}
