import { useId } from 'react';

import { formatCm } from '../shared/measure';
import type { MeasureRow } from '../shared/ui';
import styles from './Panel.module.css';

interface MeasureListProps { title: string; rows: readonly MeasureRow[] }

export function MeasureList({ title, rows }: MeasureListProps) {
  const titleId = useId();
  if (rows.length === 0) return null;
  return (
    <section className={styles.measures} aria-labelledby={titleId}>
      <h3 id={titleId} className={styles.sectionTitle}>{title}</h3>
      <dl>
        {rows.map(({ label, mm }, index) => (
          // Unnamed lines share one label, and the rows are never reordered in place.
          <div key={`${label}-${index}`} className={styles.measureRow}>
            <dt>{label}</dt>
            <dd>{formatCm(mm)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
