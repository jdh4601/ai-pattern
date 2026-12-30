import { useEffect, useState, type KeyboardEvent } from 'react';
import { formatCollarRatio } from '../shared/collar';
import { formatCm } from '../shared/measure';
import type { Adjustment } from '../shared/pattern';
import { ORIGINAL_VERSION, type VersionRecord } from '../shared/version-history';
import styles from './VersionHistoryPanel.module.css';

interface Entry { record: VersionRecord; unavailable?: boolean; summary?: string }
interface Props {
  open: boolean;
  hasDocument: boolean;
  currentId: string;
  entries: readonly Entry[];
  disabledReason: string | null;
  onCollapse(): void;
  onSelect(id: string): void;
}

const fullDate = (iso: string) => new Date(iso).toLocaleString('ko-KR', {
  year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});

export function relativeTime(iso: string, now: number) {
  const minutes = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return '방금';
  if (minutes < 60) return `${minutes}분 전`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}시간 전`;
  return new Date(iso).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
}

function stopCanvasSpace(event: KeyboardEvent) {
  if (event.code === 'Space') event.stopPropagation();
}

function signed(mm: number) { return `${mm > 0 ? '+' : ''}${formatCm(mm)}cm`; }

const BODY_NAME = /body|front|back|panel|앞판|뒤판|옆판|몸판|(?:^|[ _-])(?:FR|BK)$/i;

function lengthPart(pieceNames: readonly string[]): string {
  if (pieceNames.every(name => /sleeve|소매/i.test(name))) return '소매 ';
  return pieceNames.every(name => BODY_NAME.test(name)) ? '몸판 ' : '';
}

/** Derived from the adjustment rather than storing display text or DXF measurements. */
export function adjustmentSummary(adjustment: Adjustment): string {
  switch (adjustment.kind) {
    case 'raise-front-neck': return `앞목 깊이 ${signed(-adjustment.mm)}`;
    case 'narrow-neck': return `목너비 ${signed(-adjustment.mm)}`;
    case 'match-collar': return `카라 길이 ${formatCollarRatio(adjustment.ratio)}`;
    case 'change-length': return `${lengthPart(adjustment.pieceNames)}기장 ${signed(adjustment.mm)}`;
    case 'change-armhole': return `암홀 ${adjustment.basis === 'girth' ? '둘레' : '깊이'} ${signed(adjustment.mm)}`;
    case 'change-width': return `${adjustment.part === 'sleeve' ? '소매통' : '품'} ${adjustment.basis === 'girth' ? '전체 둘레' : '조각마다'} ${signed(adjustment.mm)}`;
    case 'change-shoulder-slope': return `어깨 경사 ${signed(adjustment.mm)}`;
    case 'shift-shoulder-seam': return `어깨선 ${signed(adjustment.mm)}`;
    case 'change-body-balance': return `앞뒤 기장 밸런스 ${signed(adjustment.mm)}`;
    case 'change-sleeve-cap': return `소매산 높이 ${signed(adjustment.mm)}`;
    case 'compound': return adjustment.steps.map(adjustmentSummary).join(' → ');
  }
}

interface RowProps { id: string; title: string; time?: string; summary?: string; branch?: string; current: boolean;
  disabledReason: string | null; unavailable?: boolean; now: number; onSelect(id: string): void }

function VersionRow({ id, title, time, summary, branch, current, disabledReason, unavailable, now, onSelect }: RowProps) {
  const reason = unavailable ? '이 버전은 다시 만들 수 없습니다' : disabledReason;
  const tooltip = [time ? fullDate(time) : null, reason].filter(Boolean).join('\n') || title;
  return (
    <li className={styles.item}>
      <button type="button" data-version-id={id} aria-current={current ? 'true' : undefined} className={styles.row}
        disabled={!!reason} title={tooltip} onClick={() => onSelect(id)}>
        <span aria-hidden="true" className={current ? styles.currentMarker : styles.marker} />
        <span className={styles.rowContent}>
          <span className={styles.titleLine}><span className={styles.title}>{title}</span>{current && <span className={styles.current}>현재</span>}</span>
          {summary && <span className={styles.detail}>{summary}</span>}
          {branch && <span className={styles.detail}>‘{branch}’에서 이어서 수정</span>}
          {unavailable && <span className={styles.unavailable}>{reason}</span>}
          {time && <time className={styles.detail} dateTime={time}>{relativeTime(time, now)}</time>}
        </span>
      </button>
    </li>
  );
}

export function VersionHistoryPanel({ open, hasDocument, currentId, entries, disabledReason, onCollapse, onSelect }: Props) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(interval);
  }, [open]);

  if (!open) return null;
  const newest = [...entries].reverse();
  const titles = new Map(entries.map(({ record }) => [record.id, record.title]));
  return (
    <section className={styles.panel} aria-label="수정 이력" onKeyDown={stopCanvasSpace} onKeyUp={stopCanvasSpace}>
      <header className={styles.header}>
        <h2>수정 이력</h2>
        <button type="button" className={styles.collapse} aria-label="수정 이력 접기"
          title="수정 이력 접기" onClick={onCollapse}><span aria-hidden="true">‹</span></button>
      </header>
      <div className={styles.body}>
        {disabledReason && <p className={styles.message} role="status">{disabledReason}</p>}
        {hasDocument ? <>
          <ol className={styles.timeline}>
            {newest.map(({ record, unavailable, summary }, index) => {
              const nextId = newest[index + 1]?.record.id ?? ORIGINAL_VERSION;
              const branch = record.parentId === nextId ? undefined : titles.get(record.parentId) ?? '원본';
              return <VersionRow key={record.id} id={record.id} title={record.title} time={record.createdAt} summary={summary ?? adjustmentSummary(record.adjustment)}
                branch={branch} current={currentId === record.id} disabledReason={disabledReason} unavailable={unavailable} now={now} onSelect={onSelect} />;
            })}
            <VersionRow id={ORIGINAL_VERSION} title="원본" current={currentId === ORIGINAL_VERSION} disabledReason={disabledReason} now={now} onSelect={onSelect} />
          </ol>
          {entries.length === 0 && <p className={styles.message}>수정안을 적용하면 여기에 쌓입니다</p>}
        </> : <p className={styles.message}>먼저 DXF 패턴을 열어 주세요.</p>}
      </div>
    </section>
  );
}
