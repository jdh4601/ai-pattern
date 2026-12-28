import type { Pattern } from '../shared/pattern';
import { grainlinePaths, pointsToPath } from './geometry';
import { edgeKey } from './selection';
import { IDENTITY_MATRIX, piecePlacementMap, placementMatrixString } from './viewport';
import styles from './PatternCanvas.module.css';

interface PatternLayerProps {
  readonly pattern: Pattern;
  readonly selectedKeys?: ReadonlySet<string>;
}

export function PatternLayer({ pattern, selectedKeys }: PatternLayerProps) {
  const placements = piecePlacementMap(pattern);

  return (
    <g data-part="pattern-layer">
      {pattern.pieces.map((piece) => {
        const matrix = placements.get(piece.id) ?? IDENTITY_MATRIX;
        return (
          <g
            key={piece.id}
            data-piece-id={piece.id}
            data-piece-role={piece.role ?? 'unknown'}
            transform={placementMatrixString(matrix)}
          >
            <path
              data-part="outline"
              d={pointsToPath(piece.outline, true)}
              className={styles.pieceOutline}
              vectorEffect="non-scaling-stroke"
            />
            {piece.internalLines.map((line, index) => (
              <path
                key={index}
                data-part="internal-line"
                d={pointsToPath(line, false)}
                className={styles.internalLine}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {piece.grainline && (
              <path
                data-part="grainline"
                d={grainlinePaths(piece.grainline[0], piece.grainline[1])}
                className={styles.grainline}
                vectorEffect="non-scaling-stroke"
              />
            )}
            {piece.edges.map((edge) => {
              const isSelected = selectedKeys?.has(edgeKey({ pieceId: piece.id, edgeId: edge.id })) ?? false;
              return (
                <path
                  key={edge.id}
                  data-part="edge"
                  data-piece-id={piece.id}
                  data-edge-id={edge.id}
                  data-edge-role={edge.role}
                  data-selected={isSelected ? 'true' : 'false'}
                  d={pointsToPath(edge.points, false)}
                  className={isSelected ? styles.selectedEdge : styles.edge}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
          </g>
        );
      })}
    </g>
  );
}
