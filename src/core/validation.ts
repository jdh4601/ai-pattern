import type { Measurements, Pattern, PatternError, PatternSession, Point } from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import { parseDxf, type Block, type DxfDocument } from './dxf/document';
import { blockFor, contour, cross, distance, dot, factorFor, last, norm, paths, sub } from './geometry';
import { hasSameLines } from './hem';
import { measureGarment } from './neck';
import { readPattern } from './pattern';
import { segmentIndex } from './segments';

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
  const search = segmentIndex(points);
  for (let i = 0; i < n; i++) {
    const a = points[i]!, b = points[i + 1]!;
    const u = sub(b, a), v = sub(points[(i + 2) % n]!, b);
    const scale = norm(u) * norm(v);
    if (distance(a, b) < 1e-6 || (scale > 0 && Math.abs(cross(u, v)) <= 1e-6 * scale && dot(u, v) < 0)) return false;
    if (search(a, b, 0, j => j >= i + 2 && !(i === 0 && j === n - 1) &&
      intersects(a, b, points[j]!, points[j + 1]!))) return false;
  }
  return true;
}

export function connectedCopies(block: Block, factor: number) {
  const lines = paths(block, 8, factor), copies = paths(block, 85, factor);
  if (!lines.length || !copies.length) return true;
  const match = (a: Point[], b: Point[]) => a.length > 1 && b.length > 1 &&
    distance(a[0]!, b[0]!) <= 0.1 && distance(last(a), last(b)) <= 0.1;
  return lines.length === copies.length && lines.every(line =>
    copies.some(copy => match(line, copy) || match(line, [...copy].reverse())));
}

export function outlineError(doc: DxfDocument, pattern: Pattern): string | null {
  const factor = factorFor(pattern.units);
  for (const piece of pattern.pieces) {
    if (!piece.role || piece.role === 'other') continue;
    const block = blockFor(doc, pattern, piece.id);
    const message = '‘' + piece.name + '’ 조각의 외곽선과 내부선 연결을 확인해 주세요.';
    if (!block || !isSimple(piece.outline) || !connectedCopies(block, factor)) return message;
    if (!block.paths.some(p => p.layer === 84)) continue;
    const copy = contour(block, 84, factor);
    if (!copy || !isSimple(copy) ||
      piece.edges.some(e => !copy.some(p => distance(p, e.points[0]!) <= 0.1))) return message;
  }
  return null;
}

export const near = (a: number, b: number) => Math.abs(a - b) <= 0.1 + 1e-9;

export function agrees(a: Measurements, b: Measurements) {
  return (Object.keys(a) as (keyof Measurements)[]).every(key => near(a[key], b[key]));
}

export function exportDxf(session: PatternSession): Result<string, PatternError> {
  const failed = err({ code: 'verification-failed', message: '저장할 파일의 치수나 외곽선이 일치하지 않습니다.' } as const);
  const doc = parseDxf(session.source);
  if (!doc.ok) return failed;
  const pattern = readPattern(doc.value, session.options);
  if (!pattern.ok) return err({ code: 'verification-failed', message: pattern.error.message });
  const message = outlineError(doc.value, pattern.value);
  if (message) return err({ code: 'verification-failed', message });
  const measured = measureGarment(pattern.value, doc.value);
  // A pattern whose neck cannot be measured is compared by its lines alone.
  const isMeasured = session.measurements.ok
    ? measured.ok && agrees(measured.value, session.measurements.value) : !measured.ok;
  if (!isMeasured || !hasSameLines(session.pattern, pattern.value)) return failed;
  return ok(session.source);
}
