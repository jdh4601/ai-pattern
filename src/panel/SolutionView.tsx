import { useId, type ReactNode } from 'react';

import type { SolutionPreview } from '../shared/pattern';
import type { SolutionCard } from '../shared/ui';
import { MeasureTable } from './MeasureTable';
import styles from './Solution.module.css';
import { describeSolution } from './solutionCopy';

interface SolutionViewProps {
  cards: readonly SolutionCard[];
  index: number;
  renderDrawing(preview: SolutionPreview): ReactNode;
  onIndexChange(index: number): void;
}

function Pager({ index, count, onIndexChange }: { index: number; count: number; onIndexChange(index: number): void }) {
  return (
    <div className={styles.pager}>
      <button type="button" aria-label="이전 해결안" disabled={index === 0} onClick={() => onIndexChange(index - 1)}>‹</button>
      <span aria-live="polite">{index + 1} / {count}</span>
      <button type="button" aria-label="다음 해결안" disabled={index >= count - 1} onClick={() => onIndexChange(index + 1)}>›</button>
    </div>
  );
}

function Warnings({ warnings }: { warnings: readonly string[] }) {
  const titleId = useId();
  if (warnings.length === 0) return null;
  return (
    <section className={styles.warnings} aria-labelledby={titleId}>
      <h4 id={titleId} className={styles.sectionTitle}>확인할 항목</h4>
      <ul>{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
    </section>
  );
}

export function SolutionView({ cards, index, renderDrawing, onIndexChange }: SolutionViewProps) {
  const card = cards[index];
  if (!card) return <p className={styles.description}>이 패턴에 적용할 수 있는 해결안이 없습니다.</p>;
  const copy = describeSolution(card.preview);
  return (
    <div>
      <div className={styles.head}>
        <div className={styles.label}>
          <strong>해결안</strong>
          <span>{copy.guide}</span>
        </div>
        <Pager index={index} count={cards.length} onIndexChange={onIndexChange} />
      </div>
      <div className={styles.drawing}>{renderDrawing(card.preview)}</div>
      <h3 className={styles.title}>{copy.title}</h3>
      <div className={styles.description}>
        {copy.description.map((line) => <p key={line}>{line}</p>)}
        {card.reason && <p className={styles.reason}>{card.reason}</p>}
      </div>
      <h4 className={`${styles.sectionTitle} ${styles.values}`}>계산한 값 (cm)</h4>
      <MeasureTable preview={card.preview} showsBefore />
      <Warnings warnings={card.preview.warnings} />
    </div>
  );
}

interface SolutionActionsProps { canApply: boolean; onBack(): void; onApply(): void }

export function SolutionActions({ canApply, onBack, onApply }: SolutionActionsProps) {
  return (
    <div className={styles.footer}>
      <button type="button" className={styles.back} onClick={onBack}>돌아가기</button>
      {canApply && <button type="button" className={styles.apply} onClick={onApply}>적용하기</button>}
    </div>
  );
}
