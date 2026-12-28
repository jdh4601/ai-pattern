import { useId } from 'react';

import type { AttachmentInfo } from '../shared/ai';
import { Dialog } from './Dialog';
import styles from './Dialog.module.css';

interface ImagePreviewProps { attachment: AttachmentInfo; onClose(): void }

export function ImagePreview({ attachment, onClose }: ImagePreviewProps) {
  const titleId = useId();
  return (
    <Dialog labelledBy={titleId} onClose={onClose}>
      <h2 id={titleId} className={styles.title}>{attachment.name}</h2>
      <img className={styles.preview} src={attachment.thumbnail} alt={attachment.name} />
      <div className={styles.actions}>
        <button type="button" className={styles.primary} onClick={onClose}>닫기</button>
      </div>
    </Dialog>
  );
}
