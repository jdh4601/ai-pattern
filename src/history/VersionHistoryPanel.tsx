import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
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
  onToggle(): void;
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

/** Derived from the adjustment rather than storing display text or DXF measurements. */
export function adjustmentSummary(adjustment: Adjustment): string {
  const kind: string = adjustment.kind;
  const mm = 'mm' in adjustment ? adjustment.mm : 0;
  if (kind === 'raise-front-neck') return `앞목 깊이 ${signed(-mm)}`;
  if (kind === 'narrow-neck') return `목너비 ${signed(-mm)}`;
  if (adjustment.kind === 'change-length') {
    const sleeve = adjustment.pieceNames.every(name => /sleeve|소매/i.test(name));
    const body = adjustment.pieceNames.every(name => /body|front|back|panel|앞판|뒤판|옆판|몸판|(?:^|[ _-])(?:FR|BK)$/i.test(name));
    return `${sleeve ? '소매 ' : body ? '몸판 ' : ''}기장 ${signed(mm)}`;
  }
  if (kind === 'change-armhole') return `암홀 ${'basis' in adjustment && adjustment.basis === 'girth' ? '둘레' : '깊이'} ${signed(mm)}`;
  if (kind === 'change-width') {
    const part = 'part' in adjustment && adjustment.part === 'sleeve' ? '소매통' : '품';
    return `${part}${'basis' in adjustment && adjustment.basis === 'girth' ? ' 전체 둘레' : ''} ${signed(mm)}`;
  }
  return '카라 길이 맞춤';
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

export function VersionHistoryPanel({ open, hasDocument, currentId, entries, disabledReason, onToggle, onSelect }: Props) {
  const [now, setNow] = useState(Date.now);
  const previous = useRef(open);
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (previous.current !== open) toggle.current?.focus();
    previous.current = open;
    if (!open) return;
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(interval);
  }, [open]);

  if (!open) return <button ref={toggle} type="button" className={styles.reopen} aria-expanded={false} onKeyDown={stopCanvasSpace} onKeyUp={stopCanvasSpace} onClick={onToggle}>수정 이력</button>;
  const newest = [...entries].reverse();
  const titles = new Map(entries.map(({ record }) => [record.id, record.title]));
  return (
    <section className={styles.panel} aria-label="수정 이력" onKeyDown={stopCanvasSpace} onKeyUp={stopCanvasSpace}>
      <header className={styles.header}>
        <h2>수정 이력</h2>
        <button ref={toggle} type="button" className={styles.collapse} aria-label="수정 이력 접기" aria-expanded={true}
          title="수정 이력 접기" onClick={onToggle}><span aria-hidden="true">‹</span></button>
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
