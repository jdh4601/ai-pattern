import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Pattern } from '../shared/pattern';
import type { SolutionReview } from '../shared/ui';
import { useDecisionEnterApply } from './review-focus';
import {
  buildPlacementObstacles,
  pickAnchorPieceBounds,
  placeDecisionBox,
  rectToScreen,
  type BoxSize,
  type DecisionPlacement,
  type PieceDiffBounds,
} from './review-layout';
import { computePatternBounds, type Viewport } from './viewport';
import styles from './PatternCanvas.module.css';

const DEFAULT_BOX_SIZE: BoxSize = { width: 320, height: 42 };
const stopCanvasEvent = (e: { stopPropagation(): void }) => {
  e.stopPropagation();
};

function formatCutWarningSummary(warnings: readonly string[]): { readonly first: string; readonly extraCount: number; readonly full: string } | null {
  if (warnings.length === 0) return null;
  const firstRaw = warnings[0]!.trim();
  const sentenceMatch = firstRaw.match(/^.+?[.!?](?=\s|$)/);
  const first = sentenceMatch ? sentenceMatch[0] : firstRaw;
  return { first, extraCount: warnings.length - 1, full: warnings.join('\n') };
}

interface ReviewDecisionBoxProps {
  readonly review: SolutionReview;
  readonly basePattern: Pattern;
  readonly afterPattern: Pattern;
  readonly pieces: readonly PieceDiffBounds[];
  readonly focusPieceIds: readonly string[];
  readonly viewport: Viewport;
  readonly canvasSize: BoxSize;
  readonly localFocusTick?: number;
}

export function ReviewDecisionBox({
  review,
  basePattern,
  afterPattern,
  pieces,
  focusPieceIds,
  viewport,
  canvasSize,
  localFocusTick = 0,
}: ReviewDecisionBoxProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const applyButtonRef = useRef<HTMLButtonElement | null>(null);
  const [boxSize, setBoxSize] = useState<BoxSize>(DEFAULT_BOX_SIZE);
  const lastPlacementRef = useRef<{ key: string; placement: DecisionPlacement } | null>(null);
  const warningSummary = formatCutWarningSummary(review.cutWarnings);
  const { applyOnce, handleApplyKeyDown } = useDecisionEnterApply(
    applyButtonRef,
    review.onApply,
    review.focusApplyRequest,
    localFocusTick,
  );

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
  }, [review.title, warningSummary?.full]);

  const anchor = pickAnchorPieceBounds(pieces, viewport, canvasSize, focusPieceIds);
  const obstacles = useMemo(
    () => buildPlacementObstacles(basePattern, afterPattern, viewport),
    [basePattern, afterPattern, viewport],
  );
  const safeBottomInset = canvasSize.width <= 380 ? 148 : canvasSize.width <= 600 ? 112 : 68;
  const target = anchor
    ? rectToScreen(anchor.sheetBounds, viewport)
    : { left: canvasSize.width / 2, top: canvasSize.height / 2, right: canvasSize.width / 2, bottom: canvasSize.height / 2 };

  const anchorPieceRect = useMemo(() => {
    if (!anchor) return null;
    const piece = basePattern.pieces.find((p) => p.id === anchor.pieceId);
    if (!piece) return null;
    const b = computePatternBounds({ ...basePattern, pieces: [piece] });
    return b ? rectToScreen(b, viewport) : null;
  }, [anchor, basePattern, viewport]);
  const stickKey = `${review.index}:${anchor?.pieceId ?? ''}`;
  const preferred = lastPlacementRef.current?.key === stickKey ? lastPlacementRef.current.placement : null;
  const pos = placeDecisionBox(target, boxSize, canvasSize, safeBottomInset, obstacles, preferred, anchorPieceRect);
  lastPlacementRef.current = { key: stickKey, placement: pos.placement };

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
      <div className={styles.decisionTopRow}>
        {warningSummary && <span className={styles.cutWarningBadge}>확인 필요</span>}
        <span className={styles.decisionTitle} title={review.title}>{review.title}</span>
        <div className={styles.decisionActions}>
          <button type="button" className={styles.decisionCancel} onClick={review.onCancel}>취소</button>
          <button
            ref={applyButtonRef}
            type="button"
            className={styles.decisionApply}
            aria-label="적용"
            aria-keyshortcuts="Enter"
            onClick={applyOnce}
            onKeyDown={handleApplyKeyDown}
          >
            <span>적용</span>
            <span className={styles.enterHint} aria-hidden="true">↵</span>
          </button>
        </div>
      </div>
      {warningSummary && (
        <div className={styles.cutWarningRow} data-part="cut-warning-summary" title={warningSummary.full}>
          <span className={styles.cutWarningText}>{warningSummary.first}</span>
          {warningSummary.extraCount > 0 && (
            <span className={styles.cutWarningExtra}>외 {warningSummary.extraCount}개</span>
          )}
        </div>
      )}
    </div>
  );
}

interface ReviewBottomBarProps {
  readonly review: SolutionReview;
  readonly changedPieceCount: number;
  readonly showOriginal: boolean;
  readonly onToggleOriginal: () => void;
  readonly onPointerNav?: () => void;
}

export function ReviewBottomBar({
  review,
  changedPieceCount,
  showOriginal,
  onToggleOriginal,
  onPointerNav,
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
          onClick={(e) => {
            review.onIndexChange(review.index - 1);
            if (e.detail !== 0) onPointerNav?.();
          }}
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
          onClick={(e) => {
            review.onIndexChange(review.index + 1);
            if (e.detail !== 0) onPointerNav?.();
          }}
        >
          ›
        </button>
      </div>
      <span className={styles.zoomDivider} aria-hidden="true" />
      <button
        type="button"
        className={showOriginal ? `${styles.originalToggle} ${styles.originalToggleActive}` : styles.originalToggle}
        aria-pressed={showOriginal}
        onClick={(e) => {
          onToggleOriginal();
          if (e.detail !== 0) onPointerNav?.();
        }}
      >
        원래 모양 보기
      </button>
    </div>
  );
}
