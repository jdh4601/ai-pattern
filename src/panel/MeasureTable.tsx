import type { MeasuredChange } from '../shared/ui';
import { measureColumns, type ComparedRow } from './measureColumns';
import styles from './Solution.module.css';

function Value({ row, showsBefore }: { row: ComparedRow; showsBefore: boolean }) {
  if (row.before === row.after) return <>{row.after}</>;
  if (showsBefore) return <>{row.before} → <span className={styles.changed}>{row.after}</span></>;
  return (
    <span className={styles.changedValue}>
      <span className={styles.changed} title={`${row.before}에서 바뀜`}>{row.after}</span>
      <span className={styles.changedMark} aria-label={`${row.before}에서 바뀜`}>변경</span>
    </span>
  );
}

/** `showsBefore` is false once the solution has been applied. */
export function MeasureTable({ preview, showsBefore }: { preview: MeasuredChange; showsBefore: boolean }) {
  const columns = measureColumns(preview);
  if (columns.length === 0) return null;
  return (
    <div className={showsBefore ? `${styles.table} ${styles.compared}` : styles.table}>
      {columns.map((rows, column) => (
        <dl key={column}>
          {rows.map((row) => (
            <div key={row.label} className={styles.row}>
              <dt>{row.label}</dt>
              <dd><Value row={row} showsBefore={showsBefore} /></dd>
            </div>
          ))}
        </dl>
      ))}
    </div>
  );
}
