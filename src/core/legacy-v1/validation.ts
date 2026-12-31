import type { Measurements, Pattern, PatternError, PatternPiece, PatternSession, Point } from '../../shared/pattern';
import { err, ok, type Result } from '../../shared/result';
import { parseDxf, type Block, type DxfDocument } from '../dxf/document';
import { blockFor, contour, distance, factorFor, last, paths } from '../geometry';
import { hasSameLines } from './hem';
import { measureGarment } from '../neck';
import { isSimple } from '../outline';
import { readPattern } from './pattern';

export { isSimple } from '../outline';

export function connectedCopies(block: Block, factor: number) {
  const lines = paths(block, 8, factor), copies = paths(block, 85, factor);
  if (!lines.length || !copies.length) return true;
  const match = (a: Point[], b: Point[]) => a.length > 1 && b.length > 1 &&
    distance(a[0]!, b[0]!) <= 0.1 && distance(last(a), last(b)) <= 0.1;
  return lines.length === copies.length && lines.every(line =>
    copies.some(copy => match(line, copy) || match(line, [...copy].reverse())));
}

const describeFault = ({ name }: PatternPiece) => `‘${name}’ 조각의 외곽선과 내부선 연결을 확인해 주세요.`;

function isBroken(doc: DxfDocument, pattern: Pattern, piece: PatternPiece): boolean {
  if (!piece.role || piece.role === 'other') return false;
  const factor = factorFor(pattern.units);
  const block = blockFor(doc, pattern, piece.id);
  if (!block || !isSimple(piece.outline) || !connectedCopies(block, factor)) return true;
  if (!block.paths.some(p => p.layer === 84)) return false;
  const copy = contour(block, 84, factor);
  return !copy || !isSimple(copy) || piece.edges.some(e => !copy.some(p => distance(p, e.points[0]!) <= 0.1));
}

export const brokenPieces = (doc: DxfDocument, pattern: Pattern): string[] =>
  pattern.pieces.filter((piece) => isBroken(doc, pattern, piece)).map(({ id }) => id);

/** `known` pieces were already broken in the opened file and were not changed. */
export function outlineError(doc: DxfDocument, pattern: Pattern, known: readonly string[] = []): string | null {
  const broken = pattern.pieces.find((piece) => !known.includes(piece.id) && isBroken(doc, pattern, piece));
  return broken ? describeFault(broken) : null;
}

/** Any piece that is about to change needs a sound outline, also when its part in the garment is unknown. */
export function changedPieceError(doc: DxfDocument, pattern: Pattern, changed: readonly PatternPiece[]): string | null {
  const broken = changed.find((piece) => !isSimple(piece.outline) || isBroken(doc, pattern, piece));
  return broken ? describeFault(broken) : null;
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
  const message = outlineError(doc.value, pattern.value, session.brokenPieces);
  if (message) return err({ code: 'verification-failed', message });
  const measured = measureGarment(pattern.value, doc.value);
  // A pattern whose neck cannot be measured is compared by its lines alone.
  const isMeasured = session.measurements.ok
    ? measured.ok && agrees(measured.value, session.measurements.value) : !measured.ok;
  if (!isMeasured || !hasSameLines(session.pattern, pattern.value)) return failed;
  return ok(session.source);
}
