import type { PatternError, Point } from '../../shared/pattern';
import { err, ok, type Result } from '../../shared/result';

interface Vertex extends Point { xLine: number; yLine: number }
export interface Path {
  layer: number;
  closed: boolean;
  points: readonly Vertex[];
}
export interface Block {
  id: string;
  name: string;
  size: string;
  paths: readonly Path[];
}
export interface DxfDocument {
  lines: readonly string[];
  blocks: readonly Block[];
  styleName: string;
  sampleSize: string;
  units: string;
}

type Field = { code: number; value: string; line: number };
type Entity = { type: string; fields: Field[] };
const get = (entity: Entity, code: number) => entity.fields.find(f => f.code === code)?.value ?? '';

function* entities(lines: readonly string[]): Generator<Entity> {
  let current: Entity = { type: '', fields: [] };
  for (let i = 0; i < lines.length; i += 2) {
    const key = lines[i]!.trim();
    if (!key && lines.slice(i).every(line => !line.trim())) break;
    if (!/^\d+$/.test(key) || lines[i + 1] === undefined) throw new Error();
    const code = Number(key);
    const value = lines[i + 1]!.trim();
    if (code === 0) {
      if (current.type) yield current;
      current = { type: value.toUpperCase(), fields: [] };
    } else current.fields.push({ code, value, line: i + 1 });
  }
  yield current;
}

function vertex(entity: Entity, offset = 0): Vertex {
  const x = entity.fields.find(f => f.code === 10 + offset);
  const y = entity.fields.find(f => f.code === 20 + offset);
  if (!x?.value || !y?.value || !Number.isFinite(+x.value) || !Number.isFinite(+y.value)) {
    throw new Error();
  }
  return { x: +x.value, y: +y.value, xLine: x.line, yLine: y.line };
}

function label(labels: Map<string, string>, entity: Entity) {
  const [key, ...rest] = get(entity, 1).split(':');
  if (rest.length) labels.set(key!.trim().toLowerCase(), rest.join(':').trim());
}

function readBlock(header: Entity, stream: Generator<Entity>): Block {
  const paths: Path[] = [];
  const labels = new Map<string, string>();
  let poly: Vertex[] | undefined;
  for (let next = stream.next(); !next.done; next = stream.next()) {
    const entity = next.value;
    const layer = Number(get(entity, 8));
    switch (entity.type) {
      case 'TEXT': label(labels, entity); break;
      case 'POLYLINE':
        if (poly) throw new Error();
        poly = [];
        paths.push({ layer, closed: !!(Number(get(entity, 70)) & 1), points: poly });
        break;
      case 'VERTEX':
        if (!poly) throw new Error();
        poly.push(vertex(entity));
        break;
      case 'SEQEND': poly = undefined; break;
      case 'POINT': paths.push({ layer, closed: false, points: [vertex(entity)] }); break;
      case 'LINE':
        paths.push({ layer, closed: false, points: [vertex(entity), vertex(entity, 1)] });
        break;
      case 'BLOCK': throw new Error();
      case 'ENDBLK': {
        const id = get(header, 2);
        if (poly || !id) throw new Error();
        return { id, paths, size: labels.get('size') ?? '', name: labels.get('piece name') || id };
      }
    }
  }
  throw new Error();
}

export function parseDxf(text: string): Result<DxfDocument, PatternError> {
  const invalid = err({ code: 'invalid-dxf', message: 'DXF 파일의 형식이나 좌표를 확인해 주세요.' } as const);
  try {
    // Keep terminators on each line so mixed line endings survive edits.
    const lines = text.match(/[^\r\n]*(?:\r\n?|\n)|[^\r\n]+$/g) ?? [];
    const stream = entities(lines);
    const labels = new Map<string, string>();
    const blocks: Block[] = [];
    let last = '';
    for (const entity of stream) {
      last = entity.type;
      if (last === 'BLOCK') blocks.push(readBlock(entity, stream));
      if (last === 'TEXT') label(labels, entity);
    }
    if (last !== 'EOF' || !blocks.length) return invalid;
    return ok({ lines, blocks, styleName: labels.get('style name') ?? '',
      sampleSize: labels.get('sample size') ?? '', units: labels.get('units')?.toUpperCase() ?? '' });
  } catch {
    return invalid;
  }
}

export const serializeDxf = (doc: DxfDocument) => doc.lines.join('');

function replaceNumber(line: string, value: number) {
  return line.replace(/\S+/, token => {
    if (Math.abs(Number(token) - value) < 1e-9) return token;
    const [base, exponent = ''] = token.split(/(?=[eE])/);
    const scale = exponent ? 10 ** Number(exponent.slice(1)) : 1;
    const decimals = base!.split('.')[1]?.length;
    const n = value / scale;
    const digits = decimals ?? (Number.isInteger(n) ? 0 : 6);
    const result = n.toFixed(Math.min(100, digits));
    const sign = base!.startsWith('+') && n >= 0 ? '+' : '';
    return sign + result + (decimals === 0 ? '.' : '') + exponent;
  });
}

type Move = (point: Point, path: Path, index: number) => Point;
export function movePoints(doc: DxfDocument, block: Block, move: Move): DxfDocument {
  const lines = [...doc.lines];
  const paths = block.paths.map(path => ({
    ...path,
    points: path.points.map((p, i) => {
      const next = move(p, path, i);
      lines[p.xLine] = replaceNumber(lines[p.xLine]!, next.x);
      lines[p.yLine] = replaceNumber(lines[p.yLine]!, next.y);
      return { ...p, x: Number(lines[p.xLine]), y: Number(lines[p.yLine]) };
    }),
  }));
  return { ...doc, lines, blocks: doc.blocks.map(b => b === block ? { ...b, paths } : b) };
}
