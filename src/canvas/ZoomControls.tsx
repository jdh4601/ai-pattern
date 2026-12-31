import { formatZoomPercent, isAtMaxScale, isAtMinScale } from './viewport';
import styles from './PatternCanvas.module.css';

interface ZoomControlsProps {
  readonly scale: number;
  readonly onZoomOut: () => void;
  readonly onZoomIn: () => void;
  readonly onFitAll: () => void;
}

export function ZoomControls({ scale, onZoomOut, onZoomIn, onFitAll }: ZoomControlsProps) {
  return (
    <div
      className={styles.zoomBar}
      role="group"
      aria-label="화면 배율"
      onMouseDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className={styles.zoomIconButton}
        aria-label="축소"
        disabled={isAtMinScale(scale)}
        onClick={onZoomOut}
      >
        −
      </button>
      <span className={styles.zoomPercent} data-testid="zoom-percent" aria-live="polite">
        {formatZoomPercent(scale)}
      </span>
      <button
        type="button"
        className={styles.zoomIconButton}
        aria-label="확대"
        disabled={isAtMaxScale(scale)}
        onClick={onZoomIn}
      >
        +
      </button>
      <span className={styles.zoomDivider} aria-hidden="true" />
      <button type="button" className={styles.fitButton} onClick={onFitAll}>
        전체 보기
      </button>
    </div>
  );
}
