import type { SolutionCard } from '../shared/ui';
import { MeasureTable } from './MeasureTable';
import styles from './Solution.module.css';
import { describeSolution } from './solutionCopy';

/** The approved screens have no buttons here: undo and export are in the macOS menu. */
export function AppliedView({ card }: { card: SolutionCard }) {
  const copy = describeSolution(card.preview);
  return (
    <div className={styles.applied}>
      <span className={styles.badge} role="status">패턴 적용 완료</span>
      <h3 className={styles.title}>{copy.title}</h3>
      <div className={styles.description}>
        {copy.appliedDescription.map((line) => <p key={line}>{line}</p>)}
      </div>
      <h4 className={styles.sectionTitle}>적용된 치수 (cm)</h4>
      <MeasureTable preview={card.preview} showsBefore={false} />
    </div>
  );
}
