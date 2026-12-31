import { useId, type ReactNode } from 'react';

import type { AttachmentEvidence, AttachmentInfo } from '../shared/ai';
import type { SolutionPreview } from '../shared/pattern';
import type { ReadCard, SkippedSolution, SolutionCard } from '../shared/ui';
import { EvidenceDetails } from './EvidenceDetails';
import { InlineMarkdown, Markdown } from './Markdown';
import { measureColumns } from './measureColumns';
import { MeasureTable } from './MeasureTable';
import { SeamTable } from './SeamTable';
import styles from './Solution.module.css';

interface SolutionViewProps {
  summary: string;
  cards: readonly SolutionCard[];
  index: number;
  evidence: readonly AttachmentEvidence[];
  skipped?: readonly SkippedSolution[];
  attachments: readonly AttachmentInfo[];
  renderDrawing(preview: SolutionPreview): ReactNode;
  onIndexChange(index: number): void;
  onPointerNav?: () => void;
  isComparing: boolean;
  onCompare(): void;
}

function Pager({ index, count, onIndexChange, onPointerNav }: { index: number; count: number; onIndexChange(index: number): void; onPointerNav?: () => void }) {
  return (
    <div className={styles.pager}>
      <button type="button" aria-label="이전 해결안" disabled={index === 0} onClick={(e) => { onIndexChange(index - 1); if (e.detail !== 0) onPointerNav?.(); }}>‹</button>
      <span aria-live="polite">{index + 1} / {count}</span>
      <button type="button" aria-label="다음 해결안" disabled={index >= count - 1} onClick={(e) => { onIndexChange(index + 1); if (e.detail !== 0) onPointerNav?.(); }}>›</button>
    </div>
  );
}

/** Shown before and after applying so seam, notch or geometry warnings are never hidden by colour alone. */
export function WarningList({ warnings, title = '확인할 점' }: { warnings: readonly string[]; title?: string }) {
  const headingId = useId();
  if (warnings.length === 0) return null;
  return (
    <section className={styles.warnings} aria-labelledby={headingId}>
      <h4 id={headingId} className={styles.sectionTitle}>{title}</h4>
      <ul className={styles.warningList}>
        {warnings.map((warning) => <li key={warning}>{warning}</li>)}
      </ul>
    </section>
  );
}

function SolutionBody({ card, seamTable }: { card: ReadCard; seamTable?: ReactNode }) {
  const hasMeasures = measureColumns(card.preview).length > 0;
  const urgent = card.preview.cutWarnings ?? [];
  return (
    <>
      <h3 className={styles.title}><InlineMarkdown text={card.title} /></h3>
      <WarningList warnings={urgent} title="확인 필요" />
      <div className={styles.description}>
        {card.description.map((line, i) => <p key={`${i}-${line}`}><InlineMarkdown text={line} /></p>)}
        {card.reason && <p className={styles.reason}><InlineMarkdown text={card.reason} /></p>}
      </div>
      {hasMeasures && (
        <>
          <h4 className={`${styles.sectionTitle} ${styles.values}`}>계산한 값 (cm)</h4>
          <MeasureTable preview={card.preview} showsBefore />
        </>
      )}
      {seamTable}
      <WarningList warnings={card.preview.warnings.filter((text) => !urgent.includes(text))} />
    </>
  );
}

function SolutionLabel({ guide }: { guide: string }) {
  return (
    <div className={styles.label}>
      <strong>해결안</strong>
      <span><InlineMarkdown text={guide} /></span>
    </div>
  );
}

/** Solutions from earlier in the conversation. Shown in full for reading, with nothing to press. */
export function PastSolutions({ summary, cards }: { summary: string; cards: readonly ReadCard[] }) {
  return (
    <div className={styles.pastSolutions}>
      {summary.trim() !== '' && <div className={styles.summary}><Markdown text={summary} /></div>}
      {cards.length > 0 && (
        <ul className={styles.pastCards} aria-label="이전 해결안">
          {cards.map((card, i) => (
            <li key={`${i}-${card.title}`} className={styles.pastCard}>
              <div className={styles.head}>
                <SolutionLabel guide={card.guide} />
                {cards.length > 1 && <span className={styles.pastCount}>{i + 1} / {cards.length}</span>}
              </div>
              <SolutionBody card={card} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SkippedSolutions({ skipped }: { skipped?: readonly SkippedSolution[] }) {
  if (!skipped || skipped.length === 0) return null;
  return (
    <details className={styles.skipped}>
      <summary>제외한 해결안 {skipped.length}개</summary>
      <dl className={styles.skippedList}>
        {skipped.map(({ title, reason }, i) => (
          <div key={`${i}-${title}`}>
            <dt>{title}</dt>
            <dd>{reason}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export function SolutionView({ summary, cards, index, evidence, skipped, attachments, renderDrawing, onIndexChange, onPointerNav, isComparing, onCompare }: SolutionViewProps) {
  const card = cards[index];
  if (!card) {
    return (
      <div className={styles.empty}>
        <div className={styles.description}>
          <Markdown text={summary || '이 패턴에 안전하게 적용할 수 있는 해결안이 없습니다.'} />
        </div>
        <EvidenceDetails evidence={evidence} attachments={attachments} />
        <SkippedSolutions skipped={skipped} />
      </div>
    );
  }
  return (
    <div>
      {summary.trim() !== '' && <div className={styles.summary}><Markdown text={summary} /></div>}
      <div className={styles.head} data-solution-head="">
        <SolutionLabel guide={card.guide} />
        <Pager index={index} count={cards.length} onIndexChange={onIndexChange} onPointerNav={onPointerNav} />
      </div>
      {cards.length > 1 && <button type="button" className={styles.compare} aria-expanded={isComparing} onClick={event => { event.currentTarget.focus(); onCompare(); }}>모두 비교</button>}
      <div className={styles.drawing}>{renderDrawing(card.preview)}</div>
      <SolutionBody card={card} seamTable={<SeamTable seams={card.preview.seams ?? []} questions={card.preview.seamQuestions ?? []} />} />
      <div className={styles.evidenceWrap}>
        <EvidenceDetails evidence={evidence} attachments={attachments} />
        <SkippedSolutions skipped={skipped} />
      </div>
    </div>
  );
}

interface SolutionActionsProps { title?: string; canApply: boolean; isComparing: boolean; onBack(): void; onApply(): void }

export function SolutionActions({ title, canApply, isComparing, onBack, onApply }: SolutionActionsProps) {
  return (
    <div className={styles.footer} role="group" aria-label="선택한 해결안">
      {canApply && title && (
        <span className={styles.footerTitle} title={title}>{title}</span>
      )}
      <div className={styles.footerButtons}>
        <button type="button" className={styles.back} onClick={onBack}>{canApply ? '취소' : '돌아가기'}</button>
        {canApply && <button type="button" className={styles.apply} disabled={isComparing} onClick={onApply}>적용</button>}
      </div>
    </div>
  );
}
