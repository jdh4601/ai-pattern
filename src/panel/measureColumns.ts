import { formatCm, formatNeckCollarDifference } from '../shared/measure';
import type { Measurements, SolutionPreview } from '../shared/pattern';

export interface ComparedRow { label: string; before: string; after: string }
type Row = readonly [label: string, format: (measurements: Measurements) => string];

const of = (key: keyof Measurements) => (measurements: Measurements): string => formatCm(measurements[key]);

/** The two columns of the value table, compared as displayed. */
export function measureColumns(preview: SolutionPreview): readonly (readonly ComparedRow[])[] {
  const frontNeck: Row = preview.adjustment.kind === 'raise-front-neck'
    ? ['앞목 깊이', of('frontNeckDepth')]
    : ['앞목너비 (반쪽)', of('frontNeckWidth')];
  const columns: readonly (readonly Row[])[] = [
    [['목둘레와 카라의 차이', formatNeckCollarDifference], ['목둘레 전체', of('neckTotal')], ['카라 길이', of('collarLength')], frontNeck],
    [['뒤목너비 (반쪽)', of('backNeckWidth')], ['앞어깨선', of('frontShoulder')], ['뒤어깨선', of('backShoulder')], ['암홀 전체', of('armholeTotal')]],
  ];
  return columns.map((rows) => rows.map(([label, format]) => ({
    label,
    before: format(preview.measurementsBefore),
    after: format(preview.measurementsAfter),
  })));
}
