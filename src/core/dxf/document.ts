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
  category?: string;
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
// JS trim() would also strip a trailing 0xa0 byte from a UTF-8 name.
const trimField = (raw: string) => raw.replace(/^[ \t]+|[ \t\r\n]+$/g, '');

function displayName(raw: string) {
  if (!/[\x80-\xff]/.test(raw) || /[^\x00-\xff]/.test(raw)) return raw;
  const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
  for (const encoding of ['utf-8', 'euc-kr']) {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(bytes);
    } catch {
      // Keep the original if neither encoding is valid.
    }
  }
  return raw;
}

function* entities(lines: readonly string[]): Generator<Entity> {
  let current: Entity = { type: '', fields: [] };
  for (let i = 0; i < lines.length; i += 2) {
    const key = (i === 0 ? lines[i]!.replace(/^\xef\xbb\xbf/, '') : lines[i]!).trim();
    if (!key && lines.slice(i).every(line => !line.trim())) break;
    if (!/^\d+$/.test(key) || lines[i + 1] === undefined) throw new Error();
    const code = Number(key);
    const value = trimField(lines[i + 1]!);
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
  if (rest.length) labels.set(key!.trim().toLowerCase(), trimField(rest.join(':')));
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
        const category = labels.get('category');
        return { id, paths, size: labels.get('size') ?? '', name: displayName(labels.get('piece name') || id),
          ...(category ? { category: displayName(category) } : {}) };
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
    const single = blocks.every(b => !b.size);
    const sampleSize = labels.get('sample size') || (single ? '단일 사이즈' : '');
    return ok({ lines, sampleSize, styleName: displayName(labels.get('style name') ?? ''),
      blocks: single ? blocks.map(b => ({ ...b, size: sampleSize })) : blocks,
      units: labels.get('units')?.toUpperCase() ?? '' });
  } catch {
    return invalid;
  }
}

export const serializeDxf = (doc: DxfDocument) => doc.lines.join('');

const MAX_MANTISSA = 1e6;
const withOwnExponent = (value: number, letter: string): string => {
  const [mantissa, power = ''] = value.toExponential(9).split('e');
  return `${mantissa}${letter}${power.replace(/^([+-])(\d)$/, '$10$2')}`;
};

function replaceNumber(line: string, value: number, precision: number) {
  return line.replace(/\S+/, token => {
    if (Math.abs(Number(token) - value) < 1e-9) return token;
    const [base, exponent = ''] = token.split(/(?=[eE])/);
    const power = Number(exponent.slice(1));
    const decimals = base!.split('.')[1]?.length ?? 0;
    const n = value / 10 ** power;
    // CAD writes values near zero as 1.2E-22. Such an exponent does not fit the coordinate after a move.
    if (exponent !== '' && Math.abs(n) >= MAX_MANTISSA) return withOwnExponent(value, exponent[0]!);
    const digits = Math.max(decimals, precision, precision + power);
    const formatted = n.toFixed(Math.min(100, digits));
    const result = /^-0(?:\.0+)?$/.test(formatted) ? formatted.slice(1) : formatted;
    const sign = base!.startsWith('+') && !result.startsWith('-') ? '+' : '';
    return sign + result + exponent;
  });
}

type Move = (point: Point, path: Path, index: number) => Point;
export function movePoints(doc: DxfDocument, block: Block, move: Move,
  precision = doc.units === 'ENGLISH' || doc.units === 'INCH' ? 5 : 4): DxfDocument {
  const lines = [...doc.lines];
  const paths = block.paths.map(path => ({
    ...path,
    points: path.points.map((p, i) => {
      const next = move(p, path, i);
      lines[p.xLine] = replaceNumber(lines[p.xLine]!, next.x, precision);
      lines[p.yLine] = replaceNumber(lines[p.yLine]!, next.y, precision);
      return { ...p, x: Number(lines[p.xLine]), y: Number(lines[p.yLine]) };
    }),
  }));
  return { ...doc, lines, blocks: doc.blocks.map(b => b === block ? { ...b, paths } : b) };
}
