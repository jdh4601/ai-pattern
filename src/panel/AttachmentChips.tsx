import { useState } from 'react';

import type { AttachmentInfo } from '../shared/ai';
import styles from './Composer.module.css';
import { ImagePreview } from './ImagePreview';

interface AttachmentChipsProps {
  attachments: readonly AttachmentInfo[];
  onRemove(id: string): void;
}

export function AttachmentChips({ attachments, onRemove }: AttachmentChipsProps) {
  const [previewId, setPreviewId] = useState<string | null>(null);
  const preview = attachments.find(({ id }) => id === previewId);
  return (
    <>
      <ul className={styles.chips} aria-label="첨부 파일">
        {attachments.map(({ id, name, thumbnail }) => (
          <li key={id} className={styles.chip}>
            {thumbnail ? (
              <button type="button" className={styles.chipBody} aria-label={`${name} 미리보기`} onClick={() => setPreviewId(id)}>
                <img className={styles.thumbnail} src={thumbnail} alt="" />
                <span className={styles.chipName}>{name}</span>
              </button>
            ) : (
              <span className={styles.chipBody}><span className={styles.chipName} title={name}>{name}</span></span>
            )}
            <button type="button" className={styles.chipRemove} aria-label={`${name} 삭제`} onClick={() => onRemove(id)}>×</button>
          </li>
        ))}
      </ul>
      {preview && <ImagePreview attachment={preview} onClose={() => setPreviewId(null)} />}
    </>
  );
}
