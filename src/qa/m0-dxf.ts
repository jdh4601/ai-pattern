import { jacket } from '../core/sample';
import { grainReversed, rotated } from '../core/testing-templates';

// Only the front is upside down. Its grain arrow still points up in file coordinates.
export function mixedJacket() {
  const source = jacket();
  const end = source.indexOf('0\r\nENDBLK');
  return grainReversed(rotated(source.slice(0, end), 2)) + source.slice(end);
}

// Inspect group pairs in the saved text, independently of the application's DXF reader.
export function splitBlock(source: string, id: string) {
  const blocks = source.split(/(?=^ *0\r?\nBLOCK\r?$)/m);
  const index = blocks.findIndex(part => part.split(/\r?\n/, 10).includes(id));
  if (index < 0) throw new Error('Missing block ' + id);
  const block = blocks[index]!;
  const end = block.indexOf('ENDBLK');
  if (end < 0) throw new Error('Missing ENDBLK');
  return {
    text: block.slice(0, end),
    rest: blocks.slice(0, index).join('') + block.slice(end) + blocks.slice(index + 1).join(''),
  };
}

export function coordinates(block: string, layer: number) {
  const points: { x: number; y: number }[] = [];
  let polyLayer = -1;
  for (const entity of block.split(/^ *0\r?\n(?=[A-Z])/m)) {
    const [type, ...fields] = entity.split(/\r?\n/);
    const values = new Map<number, number>();
    for (let i = 0; i < fields.length - 1; i += 2) values.set(Number(fields[i]), Number(fields[i + 1]));
    if (type === 'POLYLINE') polyLayer = values.get(8) ?? -1;
    if (type !== 'VERTEX' && type !== 'POINT' && type !== 'LINE') continue;
    if ((type === 'VERTEX' ? polyLayer : values.get(8)) !== layer) continue;
    points.push({ x: Number(values.get(10)) + 0, y: Number(values.get(20)) + 0 });
    if (type === 'LINE') points.push({ x: Number(values.get(11)), y: Number(values.get(21)) });
  }
  return points;
}
