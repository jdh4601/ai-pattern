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
