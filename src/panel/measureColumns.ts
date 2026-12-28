import { formatCm, formatNeckCollarDifference } from '../shared/measure';
import type { ArmholeComparison, EngineAdjustment, LengthComparison, Measurements, SolutionPreview, WidthComparison } from '../shared/pattern';

export interface ComparedRow { label: string; before: string; after: string }
type Row = readonly [label: string, format: (measurements: Measurements) => string];

const of = (key: keyof Measurements) => (measurements: Measurements): string => formatCm(measurements[key]);

/** A length change leaves the neck, shoulders and armholes alone, so only the changed pieces are listed. */
function lengthColumns(lengths: SolutionPreview['pieceLengths']): readonly (readonly ComparedRow[])[] {
  const rows = lengths.map(({ name, before, after }) => ({ label: `${name} 기장`, before: formatCm(before), after: formatCm(after) }));
  return splitColumns(rows);
}

function splitColumns(rows: readonly ComparedRow[]) {
  const half = Math.ceil(rows.length / 2);
  return [rows.slice(0, half), rows.slice(half)].filter(column => column.length > 0);
}

const compared = (label: string, values: LengthComparison): ComparedRow => ({
  label, before: formatCm(values.before), after: formatCm(values.after),
});

function armholeColumns(armhole: ArmholeComparison) {
  const rows = [compared('암홀 전체', armhole.girth)];
  if (armhole.sleeveCap) {
    const { sleeveCap, girth } = armhole;
    rows.push(compared('소매산 전체', sleeveCap), compared('이세 분량', {
      before: sleeveCap.before - girth.before, after: sleeveCap.after - girth.after,
    }));
  }
  for (const piece of armhole.pieces) {
    if (piece.depth) rows.push(compared(`${piece.name} 암홀 깊이`, piece.depth));
    rows.push(compared(`${piece.name} 암홀 길이`, piece.curve));
  }
  return splitColumns(rows);
}

function widthColumns(width: WidthComparison) {
  const rows = width.pieces.map(p => compared(`${p.name} ${p.part === 'sleeve' ? '소매통' : '품'} 너비`, p));
  if (width.girth) rows.unshift(compared('전체 둘레', width.girth));
  return splitColumns(rows);
}

/** Both columns of the computed measurement table; every key neck, shoulder, and armhole dimension is shown. */
export function measureColumns(preview: SolutionPreview<EngineAdjustment>): readonly (readonly ComparedRow[])[] {
  if (preview.armhole) return armholeColumns(preview.armhole);
  if (preview.width) return widthColumns(preview.width);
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
