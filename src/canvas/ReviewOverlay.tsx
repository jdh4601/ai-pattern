import { useLayoutEffect, useRef, useState } from 'react';
import type { SolutionReview } from '../shared/ui';
import {
  pickAnchorPieceBounds,
  placeDecisionBox,
  rectToScreen,
  type BoxSize,
  type PieceDiffBounds,
} from './review-layout';
import type { Viewport } from './viewport';
import styles from './PatternCanvas.module.css';

const DEFAULT_BOX_SIZE: BoxSize = { width: 320, height: 42 };
const stopCanvasEvent = (e: { stopPropagation(): void }) => {
  e.stopPropagation();
};

interface ReviewDecisionBoxProps {
  readonly review: SolutionReview;
  readonly pieces: readonly PieceDiffBounds[];
  readonly viewport: Viewport;
  readonly canvasSize: BoxSize;
}

export function ReviewDecisionBox({ review, pieces, viewport, canvasSize }: ReviewDecisionBoxProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [boxSize, setBoxSize] = useState<BoxSize>(DEFAULT_BOX_SIZE);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setBoxSize((prev) =>
        prev.width === rect.width && prev.height === rect.height
          ? prev
          : { width: rect.width, height: rect.height },
      );
    }
  }, [review.title, review.hasCutWarnings]);

  const anchor = pickAnchorPieceBounds(pieces, viewport, canvasSize);
  const safeBottomInset = canvasSize.width <= 600 ? 112 : 68;
  const target = anchor
    ? rectToScreen(anchor.sheetBounds, viewport)
    : { left: canvasSize.width / 2, top: canvasSize.height / 2, right: canvasSize.width / 2, bottom: canvasSize.height / 2 };
  const pos = placeDecisionBox(target, boxSize, canvasSize, safeBottomInset);

  return (
    <div
      ref={boxRef}
      role="region"
      aria-label="해결안 결정"
      className={styles.decisionBox}
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      onMouseDown={stopCanvasEvent}
      onPointerDown={stopCanvasEvent}
      onWheel={stopCanvasEvent}
    >
      {review.hasCutWarnings && <span className={styles.cutWarningBadge}>확인 필요</span>}
      <span className={styles.decisionTitle} title={review.title}>{review.title}</span>
      <div className={styles.decisionActions}>
        <button type="button" className={styles.decisionCancel} onClick={review.onCancel}>취소</button>
        <button type="button" className={styles.decisionApply} onClick={review.onApply}>적용</button>
      </div>
    </div>
  );
}

interface ReviewBottomBarProps {
  readonly review: SolutionReview;
  readonly changedPieceCount: number;
  readonly showOriginal: boolean;
  readonly onToggleOriginal: () => void;
}

export function ReviewBottomBar({
  review,
  changedPieceCount,
  showOriginal,
  onToggleOriginal,
}: ReviewBottomBarProps) {
  return (
    <div
      role="region"
      aria-label="해결안 탐색"
      className={styles.reviewBar}
      onMouseDown={stopCanvasEvent}
      onPointerDown={stopCanvasEvent}
      onWheel={stopCanvasEvent}
    >
      <span className={styles.reviewCount}>바뀌는 조각 {changedPieceCount}개</span>
      <span className={styles.zoomDivider} aria-hidden="true" />
      <div className={styles.reviewPager}>
        <button
          type="button"
          className={styles.zoomIconButton}
          aria-label="이전 안"
          disabled={review.index <= 0}
          onClick={() => review.onIndexChange(review.index - 1)}
        >
          ‹
        </button>
        <span className={styles.reviewPageText} aria-live="polite">
          {review.index + 1} / {review.count}
        </span>
        <button
          type="button"
          className={styles.zoomIconButton}
          aria-label="다음 안"
          disabled={review.index >= review.count - 1}
          onClick={() => review.onIndexChange(review.index + 1)}
        >
          ›
        </button>
      </div>
      <span className={styles.zoomDivider} aria-hidden="true" />
      <button
        type="button"
        className={showOriginal ? `${styles.originalToggle} ${styles.originalToggleActive}` : styles.originalToggle}
        aria-pressed={showOriginal}
        onClick={onToggleOriginal}
      >
        원래 모양 보기
      </button>
    </div>
  );
}
