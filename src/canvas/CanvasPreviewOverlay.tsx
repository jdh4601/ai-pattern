import type { Pattern, SolutionPreview } from '../shared/pattern';
import { grainlinePaths, pointsToPath } from './geometry';
import { alignedAfterMatrix, computePatternDiff, notchTickPath, type PieceDiff } from './preview-diff';
import { placementMatrixString, type Matrix } from './viewport';
import styles from './PatternCanvas.module.css';

interface CanvasPreviewOverlayProps {
  readonly basePattern: Pattern;
  readonly preview: SolutionPreview;
}

export function PieceDiffLayer({ diff, matrix }: { readonly diff: PieceDiff; readonly matrix: Matrix }) {
  return (
    <g data-piece-id={diff.pieceId} transform={placementMatrixString(matrix)}>
      {diff.diffFill && (
        <path
          data-part="preview-diff-fill"
          data-piece-id={diff.pieceId}
          d={`${pointsToPath(diff.diffFill.before, true)} ${pointsToPath(diff.diffFill.after, true)}`}
          fillRule="evenodd"
          className={styles.previewDiffFill}
        />
      )}
      {diff.beforeOutlinePaths.map((line, i) => (
        <g key={`before-outline-${i}`}>
          <path
            data-part="preview-before-mask"
            data-piece-id={diff.pieceId}
            d={pointsToPath(line, false)}
            className={styles.previewBeforeMask}
            vectorEffect="non-scaling-stroke"
          />
          <path
            data-part="preview-before-edge"
            data-piece-id={diff.pieceId}
            d={pointsToPath(line, false)}
            className={styles.previewBeforeEdge}
            vectorEffect="non-scaling-stroke"
          />
        </g>
      ))}
      {diff.beforeInternalPaths.map((line, i) => (
        <g key={`before-internal-${i}`}>
          <path
            data-part="preview-before-mask"
            data-piece-id={diff.pieceId}
            d={pointsToPath(line, false)}
            className={styles.previewBeforeMask}
            vectorEffect="non-scaling-stroke"
          />
          <path
            data-part="preview-before-internal"
            data-piece-id={diff.pieceId}
            d={pointsToPath(line, false)}
            className={styles.previewBeforeEdge}
            vectorEffect="non-scaling-stroke"
          />
        </g>
      ))}
      {diff.internalPaths.map((line, i) => (
        <path
          key={`internal-${i}`}
          data-part="preview-after-internal"
          data-piece-id={diff.pieceId}
          d={pointsToPath(line, false)}
          className={styles.previewAfterInternal}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {diff.seamPaths.map((line, i) => (
        <path
          key={`seam-${i}`}
          data-part="preview-after-seam"
          data-piece-id={diff.pieceId}
          d={pointsToPath(line, false)}
          className={styles.previewAfterInternal}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {diff.grainline && (
        <path
          data-part="preview-after-grainline"
          data-piece-id={diff.pieceId}
          d={grainlinePaths(diff.grainline[0], diff.grainline[1])}
          className={styles.previewAfterGrainline}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {diff.outlinePaths.map((line, i) => (
        <path
          key={`outline-${i}`}
          data-part="preview-after-edge"
          data-piece-id={diff.pieceId}
          d={pointsToPath(line, false)}
          className={styles.previewAfterEdge}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {diff.notches.map((notch, i) => (
        <path
          key={`notch-${i}`}
          data-part="preview-after-notch"
          data-piece-id={diff.pieceId}
          d={notchTickPath(notch)}
          className={styles.previewAfterNotch}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </g>
  );
}

export function CanvasPreviewOverlay({ basePattern, preview }: CanvasPreviewOverlayProps) {
  const diffs = computePatternDiff(basePattern, preview.after.pattern);
  return (
    <g data-part="preview-overlay" aria-label="수정 미리보기">
      {diffs.map((diff) => (
        <PieceDiffLayer
          key={diff.pieceId}
          diff={diff}
          matrix={alignedAfterMatrix(basePattern, preview.after.pattern, diff.pieceId)}
        />
      ))}
    </g>
  );
}
