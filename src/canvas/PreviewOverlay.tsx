import type { SolutionPreview } from '../shared/pattern';
import { pointsToPath } from './geometry';
import { edgeKey, selectedEdgeSet } from './selection';
import { alignedBeforeMatrix, filterHighlightedChangedEdges } from './solution-view';
import { IDENTITY_MATRIX, piecePlacementMap, placementMatrixString } from './viewport';
import styles from './PatternCanvas.module.css';

interface PreviewOverlayProps {
  readonly preview: SolutionPreview;
  readonly pieceFilter?: ReadonlySet<string>;
}

export function PreviewOverlay({ preview, pieceFilter }: PreviewOverlayProps) {
  const changedSet = selectedEdgeSet(filterHighlightedChangedEdges(preview));
  const afterPlacements = piecePlacementMap(preview.after.pattern);

  return (
    <g data-part="preview-overlay">
      {preview.before.pattern.pieces.map((piece) => {
        if (pieceFilter && !pieceFilter.has(piece.id)) return null;
        const changedEdges = piece.edges.filter((e) =>
          changedSet.has(edgeKey({ pieceId: piece.id, edgeId: e.id })),
        );
        if (changedEdges.length === 0) return null;
        const matrix = alignedBeforeMatrix(
          preview.before.pattern,
          preview.after.pattern,
          piece.id,
        );
        return (
          <g key={`before-${piece.id}`} transform={placementMatrixString(matrix)}>
            {changedEdges.map((edge) => (
              <path
                key={edge.id}
                data-part="preview-before-edge"
                data-piece-id={piece.id}
                data-edge-id={edge.id}
                d={pointsToPath(edge.points, false)}
                className={styles.previewBeforeEdge}
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </g>
        );
      })}
      {preview.after.pattern.pieces.map((piece) => {
        if (pieceFilter && !pieceFilter.has(piece.id)) return null;
        const changedEdges = piece.edges.filter((e) =>
          changedSet.has(edgeKey({ pieceId: piece.id, edgeId: e.id })),
        );
        if (changedEdges.length === 0) return null;
        const matrix = afterPlacements.get(piece.id) ?? IDENTITY_MATRIX;
        return (
          <g key={`after-${piece.id}`} transform={placementMatrixString(matrix)}>
            {changedEdges.map((edge) => (
              <path
                key={edge.id}
                data-part="preview-after-edge"
                data-piece-id={piece.id}
                data-edge-id={edge.id}
                d={pointsToPath(edge.points, false)}
                className={styles.previewAfterEdge}
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </g>
        );
      })}
    </g>
  );
}
