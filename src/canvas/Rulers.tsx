import { computeRulerTicks, type Viewport } from './viewport';
import styles from './PatternCanvas.module.css';

interface RulerProps {
  readonly length: number;
  readonly viewport: Viewport;
}

export function buildGridPaths(width: number, height: number, viewport: Viewport) {
  const xTicks = computeRulerTicks(width, viewport.offsetX, viewport.scale);
  const yTicks = computeRulerTicks(height, viewport.offsetY, viewport.scale);
  const minor: string[] = [];
  const major: string[] = [];

  for (const tick of xTicks) {
    (tick.major ? major : minor).push(`M ${tick.positionPx} 0 V ${height}`);
  }
  for (const tick of yTicks) {
    (tick.major ? major : minor).push(`M 0 ${tick.positionPx} H ${width}`);
  }
  return { minor: minor.join(' '), major: major.join(' ') };
}

export function HorizontalRuler({ length, viewport }: RulerProps) {
  const ticks = computeRulerTicks(length, viewport.offsetX, viewport.scale);
  return (
    <div className={styles.horizontalRuler} data-testid="horizontal-ruler" aria-hidden="true">
      <svg width={length} height={18} className={styles.rulerSvg}>
        {ticks.map((tick) => (
          <g key={tick.cm}>
            <line
              x1={tick.positionPx}
              y1={tick.major ? 2 : 12}
              x2={tick.positionPx}
              y2={18}
              className={tick.major ? styles.majorTick : styles.minorTick}
            />
            {tick.label !== null && (
              <text x={tick.positionPx + 3} y={10} className={styles.rulerText}>
                {tick.label}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

/** The ruler is 18px wide, so numbers from 100 on are turned along it. */
function verticalLabelPlace(label: string, positionPx: number) {
  if (Math.abs(Number(label)) < 100) return { x: 1.5, y: positionPx + 9 };
  return { x: 9, y: positionPx + 3, textAnchor: 'end' as const, transform: `rotate(-90 9 ${positionPx + 3})` };
}

export function VerticalRuler({ length, viewport }: RulerProps) {
  const ticks = computeRulerTicks(length, viewport.offsetY, viewport.scale);
  return (
    <div className={styles.verticalRuler} data-testid="vertical-ruler" aria-hidden="true">
      <svg width={18} height={length} className={styles.rulerSvg}>
        {ticks.map((tick) => (
          <g key={tick.cm}>
            <line
              x1={tick.major ? 2 : 12}
              y1={tick.positionPx}
              x2={18}
              y2={tick.positionPx}
              className={tick.major ? styles.majorTick : styles.minorTick}
            />
            {tick.label !== null && (
              <text {...verticalLabelPlace(tick.label, tick.positionPx)} className={styles.rulerText}>
                {tick.label}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}
