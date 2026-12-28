import { useState } from 'react';

import fileIcon from '../shared/icons/file.svg';
import selectionIcon from '../shared/icons/selection.svg';
import type { SentQuestion } from '../shared/ui';
import { ImagePreview } from './ImagePreview';
import styles from './QuestionBubble.module.css';

export function QuestionBubble({ question }: { question: SentQuestion }) {
  const [previewId, setPreviewId] = useState<string | null>(null);
  const { text, attachments, selectionLabels } = question;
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
      {selectionLabels.length > 0 && (
        <span className={styles.selection}>
          <img src={selectionIcon} alt="" />
          {selectionLabels.join(', ')}
        </span>
      )}
      <p className={styles.text}>{text}</p>
      {preview && <ImagePreview attachment={preview} onClose={() => setPreviewId(null)} />}
    </article>
  );
}
