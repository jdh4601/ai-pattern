import { formatCm } from '../shared/measure';
import type { PatternEngine, PatternSession, Point, SnapMode } from '../shared/pattern';
import type { Tool } from '../shared/ui';

export const SNAP_RADIUS_PX = 10;
export const EDGE_HIT_PX = 10;

export const SNAP_LABELS: Readonly<Record<SnapMode, string>> = {
  endpoint: '끝점',
  free: '임의점',
  intersection: '교점',
  midpoint: '중점',
};

export interface SnapResolution {
  readonly point: Point;
  readonly snapped: boolean;
}

export interface LengthMeasurement {
  readonly kind: 'length';
  readonly sheetPoints: readonly Point[];
  readonly midpoint: Point;
  readonly lengthMm: number;
}

export interface TapeMeasurement {
  readonly kind: 'tape';
  readonly start: Point;
  readonly end: Point | null;
}

export function snapModeForKey(key: string): SnapMode | null {
  switch (key) {
    case 'F1':
      return 'endpoint';
    case 'F2':
      return 'free';
    case 'F3':
      return 'intersection';
    case 'F4':
      return 'midpoint';
    default:
      return null;
  }
}

export function isMeasureTool(tool: Tool): boolean {
  return tool === 'length' || tool === 'tape';
}

export function formatMeasureCm(mm: number): string {
  return `${formatCm(mm)} cm`;
}

export function resolveSnapPoint(
  session: PatternSession,
  engine: Pick<PatternEngine, 'snap'>,
  sheetPoint: Point,
  snapMode: SnapMode,
  scale: number,
): SnapResolution {
  const radiusMm = SNAP_RADIUS_PX / Math.max(scale, 0.01);
  const snapped = engine.snap(session, sheetPoint, snapMode, radiusMm);
  return snapped ? { point: snapped, snapped: true } : { point: sheetPoint, snapped: false };
}
