import type { ContextUsage } from '../shared/ai';
import styles from './ContextGauge.module.css';

const HIGH_PERCENT = 80;
/** A thinner slice would look like an empty pie. */
const SMALLEST_SLICE = 3;

/** How full the context was with the last reply, as a pie. Nothing is shown when its size is not known. */
export function ContextGauge({ usage: { usedTokens, contextWindow } }: { usage: ContextUsage }) {
  if (contextWindow === null || contextWindow <= 0) return null;
  const percent = Math.min(100, Math.round((usedTokens / contextWindow) * 100));
  const isHigh = percent >= HIGH_PERCENT;
  const share = `대화 용량 ${percent === 0 ? '1% 미만' : `${percent}%`} 사용`;
  const label = isHigh ? `${share}. 거의 찼으니 새 대화를 시작해 주세요.` : share;
  return (
    <span className={isHigh ? `${styles.gauge} ${styles.high}` : styles.gauge} role="img" aria-label={label} title={label}
      data-context-gauge="" data-high={isHigh || undefined}>
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <circle className={styles.rim} cx="10" cy="10" r="9" />
        {/* A stroke as wide as the radius fills the pie. */}
        <circle className={styles.used} data-part="used" cx="10" cy="10" r="3.5" pathLength="100"
          strokeDasharray={`${Math.max(SMALLEST_SLICE, percent)} 100`} />
      </svg>
    </span>
  );
}
