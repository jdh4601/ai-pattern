import type { Measurements, Pattern, PatternError, PatternSession, Point } from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import { parseDxf, type Block, type DxfDocument } from './dxf/document';
import { contour, cross, distance, dot, last, paths, sub } from './geometry';
import { measureGarment } from './neck';
import { factorFor, readPattern } from './pattern';

function intersects(a: Point, b: Point, c: Point, d: Point) {
  const side = (p: Point, q: Point, r: Point) => Math.sign(cross(sub(q, p), sub(r, p)));
  const overlaps = (a: number, b: number, c: number, d: number) =>
    Math.max(a, b) >= Math.min(c, d) && Math.max(c, d) >= Math.min(a, b);
  return overlaps(a.x, b.x, c.x, d.x) && overlaps(a.y, b.y, c.y, d.y) &&
    side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0;
}

export function isSimple(points: readonly Point[]): boolean {
  const n = points.length - 1;
  if (n < 3 || distance(points[0]!, last(points)) > 1e-6) return false;
  for (let i = 0; i < n; i++) {
    const a = points[i]!, b = points[i + 1]!;
    const u = sub(b, a), v = sub(points[(i + 2) % n]!, b);
    if (distance(a, b) < 1e-6 || (Math.abs(cross(u, v)) < 1e-9 && dot(u, v) < 0)) return false;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (intersects(a, b, points[j]!, points[j + 1]!)) return false;
    }
  }
  return true;
}

function connectedCopies(block: Block, factor: number) {
  const lines = paths(block, 8, factor), copies = paths(block, 85, factor);
  if (!lines.length || !copies.length) return true;
  const match = (a: Point[], b: Point[]) => a.length > 1 && b.length > 1 &&
    distance(a[0]!, b[0]!) <= 0.1 && distance(last(a), last(b)) <= 0.1;
  return lines.length === copies.length && lines.every(line =>
    copies.some(copy => match(line, copy) || match(line, [...copy].reverse())));
}

export function validOutlines(doc: DxfDocument, pattern: Pattern) {
  const factor = factorFor(pattern.units);
  return pattern.pieces.every(piece => {
    if (!piece.role || piece.role === 'other') return true;
    if (!isSimple(piece.outline)) return false;
    const block = doc.blocks.find(b => b.id === piece.id && b.size === pattern.size);
    if (!block || !connectedCopies(block, factor)) return false;
    if (!block.paths.some(p => p.layer === 84)) return true;
    const copy = contour(block, 84, factor);
    return copy && isSimple(copy) &&
      piece.edges.every(e => copy.some(p => distance(p, e.points[0]!) <= 0.1));
  });
}

export const near = (a: number, b: number) => Math.abs(a - b) <= 0.1 + 1e-9;

function agrees(a: Measurements, b: Measurements) {
  return (Object.keys(a) as (keyof Measurements)[]).every(key => near(a[key], b[key]));
}

export function exportDxf(session: PatternSession): Result<string, PatternError> {
  if (!session.measurements.ok) return session.measurements;
  const failed = err({ code: 'verification-failed', message: '저장할 파일의 치수나 외곽선이 일치하지 않습니다.' } as const);
  const doc = parseDxf(session.source);
  if (!doc.ok) return failed;
  const pattern = readPattern(doc.value, session.options);
  if (!pattern.ok || !validOutlines(doc.value, pattern.value)) return failed;
  const measured = measureGarment(pattern.value);
  if (!measured.ok || !agrees(measured.value, session.measurements.value)) return failed;
  return ok(session.source);
}
