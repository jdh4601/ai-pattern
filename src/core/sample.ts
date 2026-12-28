import type { Result } from '../shared/result';
import type { PatternError } from '../shared/pattern';

export function unwrap<T>(result: Result<T, PatternError>): T {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

export type Pair = readonly [number, number];
const xy = ([x, y]: Pair, i = 0) => [10 + i, x.toFixed(4), 20 + i, y.toFixed(4)];
export const line = (layer: number, a: Pair, b: Pair) =>
  [0, 'LINE', 8, layer, ...xy(a), ...xy(b, 1)];
export const point = (layer: number, p: Pair) => [0, 'POINT', 8, layer, ...xy(p)];
export const poly = (layer: number, points: readonly Pair[], closed = true) => [
  0, 'POLYLINE', 8, layer, 70, Number(closed),
  ...points.flatMap(p => [0, 'VERTEX', 8, layer, ...xy(p)]), 0, 'SEQEND',
];

type Groups = (number | string)[];
const label = (value: string) => [0, 'TEXT', 1, value];
export function block(name: string, size: string, geometry: Groups) {
  return [0, 'BLOCK', 2, name + '_' + size, ...label('Piece Name: ' + name),
    ...label('SIZE: ' + size), ...geometry, 0, 'ENDBLK'];
}

export function dxf(blocks: Groups, size = 'M', units = 'METRIC') {
  return [0, 'SECTION', 2, 'BLOCKS', ...blocks, 0, 'ENDSEC',
    0, 'SECTION', 2, 'ENTITIES', ...label('Style Name: Demo'),
    ...label('Sample Size: ' + size), ...label('Units: ' + units), 0, 'ENDSEC', 0, 'EOF',
  ].join('\r\n');
}

export function garment(fold = true, units = 'METRIC') {
  const body: Pair[] = [[0, 100], [7, 101], [14, 105], [20, 112], [52, 105],
    [51, 95], [54, 85], [60, 81], [60, 0], [0, 0]];
  const layers = [
    ...poly(1, body), ...poly(84, body),
    ...(fold ? line(6, [0, 0], [0, 100]) : []),
    ...line(7, [0, 100], [0, 60]),
    ...line(8, [0, 98], [1, 60]), ...poly(85, [[0, 98], [1, 60]], false),
    ...point(2, [7, 101]), ...point(3, [0, 100]),
    ...point(4, [0, 100]), ...point(4, [0, 97]),
  ];
  const band: Pair[] = [[0, 0], [90, 0], [90, 10], [45, 14], [0, 10]];
  return dxf([
    ...block('Pocket', 'M', poly(1, [[0, 0], [6, 0], [6, 6], [0, 6]])),
    ...block('Band CO', 'M', [...poly(1, band), ...poly(84, band)]),
    ...block('Body FR', 'M', layers), ...block('Body BK', 'M', layers),
    ...block('Body FR', 'L', layers),
  ], 'M', units);
}

/** A tailored front with a shaped edge instead of a fold and a waisted side seam, so no choice of lines can give a neck measurement. */
export function jacket() {
  const back: Pair[] = [[0, 100], [7, 101], [14, 105], [20, 112], [52, 105],
    [51, 95], [54, 85], [60, 81], [60, 0], [0, 0]];
  const front: Pair[] = [...back.slice(0, 8), [56, 40], [60, 0], [0, 0], [-9, 25], [-12, 50], [-9, 75]];
  return dxf([
    ...block('Body_Front', 'M', poly(1, front)), ...block('Body_Back', 'M', poly(1, back)),
    ...block('Collar', 'M', poly(1, [[0, 0], [90, 0], [90, 10], [45, 14], [0, 10]])),
  ]);
}
