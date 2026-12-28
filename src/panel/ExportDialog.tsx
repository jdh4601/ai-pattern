import { useId } from 'react';

import type { ExportDialogProps } from '../shared/ui';
import { Dialog } from './Dialog';
import styles from './Dialog.module.css';

export function ExportDialog(props: ExportDialogProps) {
  const titleId = useId();
  const { fileName, format, pieceCount, size, otherSizeCount, warnings, isSaving, error } = props;
  const rows = [['파일 이름', fileName], ['형식', format], ['패턴 조각', `${pieceCount}개 전체`], ['사이즈', size]] as const;
  return (
    <Dialog labelledBy={titleId} onClose={() => { if (!isSaving) props.onCancel(); }}>
      <h2 id={titleId} className={styles.title}>새 버전을 DXF로 내보내기</h2>
      <dl className={styles.list}>
        {rows.map(([label, value]) => (
          <div key={label} className={styles.row}><dt>{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>
      <h3 className={styles.subtitle}>내보내기 전에 확인할 점</h3>
      <p className={styles.text}>
        {otherSizeCount > 0
          ? `사이즈 ${size}만 바뀌었습니다. 나머지 ${otherSizeCount}개 사이즈의 그레이딩과 바뀐 선의 시접, 노치를 확인해 주세요.`
          : '바뀐 선의 시접, 노치를 확인해 주세요.'}
      </p>
      {warnings.length > 0 && (
        <ul className={styles.notes}>{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
      )}
      {error && <p className={styles.alert} role="alert">{error}</p>}
      <div className={styles.actions}>
        <button type="button" className={styles.secondary} disabled={isSaving} onClick={props.onCancel}>취소</button>
        <button type="button" className={styles.primary} data-autofocus disabled={isSaving} onClick={props.onExport}>
          {isSaving ? '내보내는 중' : '내보내기'}
        </button>
      </div>
    </Dialog>
  );
}
