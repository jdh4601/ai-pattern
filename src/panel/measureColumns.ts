import { formatCm, formatNeckCollarDifference } from '../shared/measure';
import type { Measurements, SolutionPreview } from '../shared/pattern';

export interface ComparedRow { label: string; before: string; after: string }
type Row = readonly [label: string, format: (measurements: Measurements) => string];

const of = (key: keyof Measurements) => (measurements: Measurements): string => formatCm(measurements[key]);

/** Both columns of the computed measurement table; every key neck, shoulder, and armhole dimension is shown. */
export function measureColumns(preview: SolutionPreview): readonly (readonly ComparedRow[])[] {
  const columns: readonly (readonly Row[])[] = [
    [
      ['목둘레와 카라의 차이', formatNeckCollarDifference],
      ['목둘레 전체', of('neckTotal')],
      ['카라 길이', of('collarLength')],
      ['앞목 깊이', of('frontNeckDepth')],
      ['앞목너비 (반쪽)', of('frontNeckWidth')],
    ],
    [
      ['뒤목너비 (반쪽)', of('backNeckWidth')],
      ['앞어깨선', of('frontShoulder')],
      ['뒤어깨선', of('backShoulder')],
      ['암홀 전체', of('armholeTotal')],
    ],
  ];
  return columns.map((rows) => rows.map(([label, format]) => ({
    label,
    before: format(preview.measurementsBefore),
    after: format(preview.measurementsAfter),
  })));
}
