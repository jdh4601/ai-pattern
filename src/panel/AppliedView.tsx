import type { SolutionCard } from '../shared/ui';
import { InlineMarkdown } from './Markdown';
import { MeasureTable } from './MeasureTable';
import styles from './Solution.module.css';
import { WarningList } from './SolutionView';

/** Undo and export live in the macOS menu. */
export function AppliedView({ card }: { card: SolutionCard }) {
  const lines = card.appliedSummary ? [card.appliedSummary] : card.description;
  return (
    <div className={styles.applied}>
      <span className={styles.badge} role="status">패턴 적용 완료</span>
      <h3 className={styles.title}><InlineMarkdown text={card.title} /></h3>
      <div className={styles.description}>
        {lines.map((line, i) => <p key={`${i}-${line}`}><InlineMarkdown text={line} /></p>)}
      </div>
      <h4 className={styles.sectionTitle}>적용된 치수 (cm)</h4>
      <MeasureTable preview={card.preview} showsBefore={false} />
      <WarningList warnings={card.preview.warnings} />
    </div>
  );
}
