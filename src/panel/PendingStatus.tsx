import styles from './Status.module.css';

const MESSAGES = { analyzing: '생각하는 중', proposing: '해결안을 만드는 중' } as const;

interface PendingStatusProps { step: keyof typeof MESSAGES; isWriting: boolean; onCancel(): void }

export function PendingStatus({ step, isWriting, onCancel }: PendingStatusProps) {
  return (
    <div className={isWriting ? `${styles.pending} ${styles.writing}` : styles.pending}>
      <span className={styles.spinner} aria-hidden="true" />
      <p role="status">{isWriting && step === 'analyzing' ? '답변을 쓰는 중' : MESSAGES[step]}</p>
      <button type="button" className={styles.button} onClick={onCancel}>취소</button>
    </div>
  );
}
