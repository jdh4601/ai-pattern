import type { ConversationSummary } from '../shared/desktop';
import styles from './Panel.module.css';

interface HistoryListProps {
  history: readonly ConversationSummary[];
  onOpen(id: string): void;
}

const formatDate = (iso: string): string => new Date(iso).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });

export function HistoryList({ history, onOpen }: HistoryListProps) {
  return (
    <div className={styles.history} role="group" aria-label="대화 기록">
      {history.length === 0 && <p className={styles.historyEmpty}>저장된 대화가 없습니다</p>}
      {history.map(({ id, title, updatedAt }) => (
        <button key={id} type="button" className={styles.historyItem} onClick={() => onOpen(id)}>
          <span className={styles.historyTitle}>{title}</span>
          <span className={styles.historyDate}>{formatDate(updatedAt)}</span>
        </button>
      ))}
    </div>
  );
}
