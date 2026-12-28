import type { Point, SnapMode } from '../shared/pattern';
import { distanceBetween, pointsToPath } from './geometry';
import {
  formatMeasureCm,
  SNAP_LABELS,
  type LengthMeasurement,
  type TapeMeasurement,
} from './measure-tools';
import { sheetToScreen, type Viewport } from './viewport';
import styles from './PatternCanvas.module.css';

interface SnapMarkerProps {
  readonly point: Point;
  readonly mode: SnapMode;
  readonly viewport: Viewport;
}

export function SnapMarker({ point, mode, viewport }: SnapMarkerProps) {
  const screen = sheetToScreen(point, viewport);
  const r = 4.5;
  return (
    <g
      data-part="snap-marker"
      data-snap-mode={mode}
      aria-label={`맞춤: ${SNAP_LABELS[mode]}`}
      className={styles.snapMarker}
    >
      {mode === 'endpoint' && (
        <rect x={screen.x - r} y={screen.y - r} width={r * 2} height={r * 2} />
      )}
      {mode === 'free' && <circle cx={screen.x} cy={screen.y} r={r} />}
      {mode === 'intersection' && (
        <path
          d={`M ${screen.x - r} ${screen.y - r} L ${screen.x + r} ${screen.y + r} M ${screen.x + r} ${screen.y - r} L ${screen.x - r} ${screen.y + r}`}
        />
      )}
      {mode === 'midpoint' && (
        <polygon
          points={`${screen.x},${screen.y - r - 1} ${screen.x + r + 1},${screen.y} ${screen.x},${screen.y + r + 1} ${screen.x - r - 1},${screen.y}`}
        />
      )}
    </g>
  );
}

interface MeasureSvgLayerProps {
  readonly lengthMeasure: LengthMeasurement | null;
  readonly tapeMeasure: TapeMeasurement | null;
  readonly hoverPoint: Point | null;
}

export function MeasureSvgLayer({
  lengthMeasure,
  tapeMeasure,
  hoverPoint,
}: MeasureSvgLayerProps) {
  const tapeEnd = tapeMeasure ? (tapeMeasure.end ?? hoverPoint) : null;
  return (
    <g data-part="measure-layer">
      {lengthMeasure && (
        <path
          data-part="measured-edge"
          d={pointsToPath(lengthMeasure.sheetPoints, false)}
          className={styles.measuredEdge}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {tapeMeasure && tapeEnd && (
        <g data-part="tape-line">
          <line
            x1={tapeMeasure.start.x}
            y1={tapeMeasure.start.y}
            x2={tapeEnd.x}
            y2={tapeEnd.y}
            className={styles.tapeLine}
            vectorEffect="non-scaling-stroke"
          />
        </g>
      )}
    </g>
  );
}

interface MeasureReadoutBadgeProps {
  readonly lengthMeasure: LengthMeasurement | null;
  readonly tapeMeasure: TapeMeasurement | null;
  readonly hoverPoint: Point | null;
  readonly viewport: Viewport;
}

export function MeasureReadoutBadge({
  lengthMeasure,
  tapeMeasure,
  hoverPoint,
  viewport,
}: MeasureReadoutBadgeProps) {
  let label: string | null = null;
  let anchor: Point | null = null;

  if (lengthMeasure) {
    label = formatMeasureCm(lengthMeasure.lengthMm);
    anchor = sheetToScreen(lengthMeasure.midpoint, viewport);
  } else if (tapeMeasure) {
    const end = tapeMeasure.end ?? hoverPoint;
    if (end) {
      label = formatMeasureCm(distanceBetween(tapeMeasure.start, end));
      anchor = sheetToScreen(
        { x: (tapeMeasure.start.x + end.x) / 2, y: (tapeMeasure.start.y + end.y) / 2 },
        viewport,
      );
    }
  }

  if (!label || !anchor) return null;

  return (
    <div
      role="status"
      data-testid="measure-readout"
      className={styles.measureBadge}
      style={{ left: `${anchor.x}px`, top: `${anchor.y}px` }}
    >
      {label}
    </div>
  );
}
