import type { SolutionDrawingProps } from '../shared/ui';
import { pointsToPath } from './geometry';
import { PreviewOverlay } from './PreviewOverlay';
import {
  SOLUTION_HEIGHT,
  SOLUTION_WIDTH,
  computeSolutionView,
} from './solution-view';
import { IDENTITY_MATRIX, piecePlacementMap, placementMatrixString } from './viewport';
import styles from './SolutionDrawing.module.css';

function buildCloseUpGrid(): string {
  const step = 20;
  const cmds: string[] = [];
  for (let x = step; x < SOLUTION_WIDTH; x += step) {
    cmds.push(`M ${x} 0 V ${SOLUTION_HEIGHT}`);
  }
  for (let y = step; y < SOLUTION_HEIGHT; y += step) {
    cmds.push(`M 0 ${y} H ${SOLUTION_WIDTH}`);
  }
  return cmds.join(' ');
}

const CLOSEUP_GRID_PATH = buildCloseUpGrid();

export function SolutionDrawing({ preview }: SolutionDrawingProps) {
  const view = computeSolutionView(preview, SOLUTION_WIDTH, SOLUTION_HEIGHT);
  const placements = piecePlacementMap(preview.after.pattern);
  const pieceFilter =
    view.collarHorizontal && view.focusPieceIds.length > 0
      ? new Set(view.focusPieceIds)
      : undefined;

  const transform =
    view.rotateDeg !== 0
      ? `translate(${view.offsetX}, ${view.offsetY}) scale(${view.scale}) rotate(${view.rotateDeg})`
      : `translate(${view.offsetX}, ${view.offsetY}) scale(${view.scale})`;

  const ariaLabel = view.collarHorizontal
    ? `해결안 확대 도면: 카라 원래 길이 ${view.beforeCollarCm} cm, 새 길이 ${view.afterCollarCm} cm`
    : '해결안 확대 도면: 바뀐 선 비교';

  return (
    <div className={styles.container}>
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox={`0 0 ${SOLUTION_WIDTH} ${SOLUTION_HEIGHT}`}
        preserveAspectRatio="xMidYMid meet"
        className={styles.svg}
      >
        <path d={CLOSEUP_GRID_PATH} className={styles.gridLine} aria-hidden="true" />
        <g data-part="solution-stage" transform={transform}>
          {preview.after.pattern.pieces.map((piece) => {
            if (pieceFilter && !pieceFilter.has(piece.id)) return null;
            const matrix = placements.get(piece.id) ?? IDENTITY_MATRIX;
            return (
              <g key={piece.id} transform={placementMatrixString(matrix)}>
                <path
                  data-part="solution-outline"
                  d={pointsToPath(piece.outline, true)}
                  className={styles.outline}
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            );
          })}
          <PreviewOverlay preview={preview} pieceFilter={pieceFilter} />
        </g>
      </svg>
      {view.collarHorizontal && (
        <div className={styles.collarLegend} data-testid="collar-length-comparison">
          <span className={styles.beforeValue}>원래 {view.beforeCollarCm} cm</span>
          <span aria-hidden="true">→</span>
          <span className={styles.afterValue}>새 길이 {view.afterCollarCm} cm</span>
        </div>
      )}
    </div>
  );
}
