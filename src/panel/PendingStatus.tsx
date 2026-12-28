import styles from './Status.module.css';

const MESSAGES = { analyzing: '증상을 확인하고 있어요', proposing: '해결안을 만들고 있어요' } as const;

interface PendingStatusProps { step: keyof typeof MESSAGES; onCancel(): void }

export function PendingStatus({ step, onCancel }: PendingStatusProps) {
  return (
    <div className={styles.pending}>
      <span className={styles.spinner} aria-hidden="true" />
      <p role="status">{MESSAGES[step]}</p>
      <button type="button" className={styles.button} onClick={onCancel}>취소</button>
    </div>
  );
}
