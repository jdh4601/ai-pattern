import { useId, useState, type KeyboardEvent } from 'react';

import type { ContextUsage } from '../shared/ai';
import styles from './ContextGauge.module.css';

const RADIUS = 6;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const HIGH_THRESHOLD = 80;

const formatTokens = (tokens: number): string => `${tokens.toLocaleString('ko-KR')} 토큰`;

function Ring({ ratio, isHigh }: { ratio: number; isHigh: boolean }) {
  const clamped = Math.min(1, Math.max(0, ratio));
  return (
    <svg className={styles.ring} viewBox="0 0 16 16" aria-hidden="true">
      <circle className={styles.track} cx="8" cy="8" r={RADIUS} />
      <circle
        className={isHigh ? `${styles.fill} ${styles.fillHigh}` : styles.fill}
        cx="8"
        cy="8"
        r={RADIUS}
        strokeDasharray={CIRCUMFERENCE}
        strokeDashoffset={CIRCUMFERENCE * (1 - clamped)}
      />
    </svg>
  );
}

export function ContextGauge({ usage }: { usage: ContextUsage }) {
  const [isOpen, setIsOpen] = useState(false);
  const tooltipId = useId();
  const { model, usedTokens, contextWindow } = usage;
  const hasWindow = contextWindow !== null && contextWindow > 0;
  const ratio = hasWindow ? usedTokens / contextWindow : null;
  const percent = ratio !== null ? Math.round(ratio * 100) : null;
  const isHigh = percent !== null && percent >= HIGH_THRESHOLD;
  const summary = percent !== null
    ? (isHigh ? `컨텍스트 ${percent}% · 높음` : `컨텍스트 ${percent}%`)
    : formatTokens(usedTokens);
  const ariaLabel = percent !== null ? summary : `컨텍스트 ${summary}`;

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== 'Escape' || !isOpen) return;
    event.preventDefault();
    event.stopPropagation();
    setIsOpen(false);
  }

  return (
    <div
      className={styles.root}
      onMouseEnter={() => setIsOpen(true)}
      onMouseLeave={() => setIsOpen(false)}
    >
      <button
        type="button"
        className={isHigh ? `${styles.trigger} ${styles.high}` : styles.trigger}
        data-context-gauge=""
        data-high={isHigh ? 'true' : undefined}
        aria-label={ariaLabel}
        aria-describedby={isOpen ? tooltipId : undefined}
        onFocus={() => setIsOpen(true)}
        onBlur={() => setIsOpen(false)}
        onKeyDown={handleKeyDown}
      >
        {ratio !== null && <Ring ratio={ratio} isHigh={isHigh} />}
        <span className={styles.label}>{summary}</span>
      </button>
      {isOpen && (
        <div id={tooltipId} role="tooltip" className={styles.tooltip}>
          <p className={styles.heading}>마지막 답변에 사용한 양</p>
          <p className={styles.note}>질문마다 최근 대화 6개의 요약을 새로 보냅니다.</p>
          <dl className={styles.details}>
            <div className={styles.row}><dt>모델</dt><dd>{model}</dd></div>
            <div className={styles.row}><dt>사용 토큰</dt><dd>{formatTokens(usedTokens)}</dd></div>
            <div className={styles.row}>
              <dt>전체 크기</dt>
              <dd>{hasWindow ? `${formatTokens(contextWindow)} (${percent}%)` : '확인할 수 없음'}</dd>
            </div>
          </dl>
          {isHigh && (
            <p className={styles.warning}>
              컨텍스트 사용량이 80% 이상으로 높습니다. 첨부를 줄이거나 새 대화를 시작해 주세요.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
