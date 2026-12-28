import { formatCm, formatNeckCollarDifference } from '../shared/measure';
import type { Measurements, SolutionPreview } from '../shared/pattern';

export interface ComparedRow { label: string; before: string; after: string }
type Row = readonly [label: string, format: (measurements: Measurements) => string];

const of = (key: keyof Measurements) => (measurements: Measurements): string => formatCm(measurements[key]);

/** A length change leaves the neck, shoulders and armholes alone, so only the changed pieces are listed. */
function lengthColumns(lengths: SolutionPreview['pieceLengths']): readonly (readonly ComparedRow[])[] {
  const rows = lengths.map(({ name, before, after }) => ({ label: `${name} 기장`, before: formatCm(before), after: formatCm(after) }));
  const half = Math.ceil(rows.length / 2);
  return [rows.slice(0, half), rows.slice(half)].filter((column) => column.length > 0);
}

/** Both columns of the computed measurement table; every key neck, shoulder, and armhole dimension is shown. */
export function measureColumns(preview: SolutionPreview): readonly (readonly ComparedRow[])[] {
  const { measurementsBefore, measurementsAfter, pieceLengths } = preview;
  if (pieceLengths.length > 0 || !measurementsBefore || !measurementsAfter) return lengthColumns(pieceLengths);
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
    before: format(measurementsBefore),
    after: format(measurementsAfter),
  })));
}
