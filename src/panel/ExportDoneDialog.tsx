import { useId } from 'react';

import type { ExportDoneDialogProps } from '../shared/ui';
import { Dialog } from './Dialog';
import styles from './Dialog.module.css';

export function ExportDoneDialog({ fileName, originalFileName, onClose }: ExportDoneDialogProps) {
  const titleId = useId();
  return (
    <Dialog labelledBy={titleId} onClose={onClose}>
      <h2 id={titleId} className={styles.title}>DXF로 내보냈습니다</h2>
      <dl className={styles.list}>
        <div className={styles.row}><dt>새 파일</dt><dd>{fileName}</dd></div>
        <div className={styles.row}><dt>원본</dt><dd>{originalFileName} 그대로 보관</dd></div>
      </dl>
      <h3 className={styles.subtitle}>쓰던 CAD에서 확인할 점</h3>
      <p className={styles.text}>새 파일을 열어 단위, 곡선, 노치가 그대로인지 확인해 주세요.</p>
      <div className={styles.actions}>
        <button type="button" className={styles.primary} data-autofocus onClick={onClose}>완료</button>
      </div>
    </Dialog>
  );
}
