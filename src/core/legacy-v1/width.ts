import type { PatternError, PatternPiece, PatternSession, WidthAdjustment, WidthComparison } from '../../shared/pattern';
import { err, ok, type Result } from '../../shared/result';
import { axis, isBody, isSleeve, safePiece, widthBodyShape, widthSleeveShape } from './armhole-shape';
import { applyWarp, matchesWarp } from './armhole-warp';
import { parseDxf, serializeDxf, type DxfDocument } from '../dxf/document';
import { measureGarment } from '../neck';
import { readPattern } from './pattern';
import { brokenPieces, near, outlineError } from './validation';
import { bodyWidth, seamHeight, sleeveWidth, widthAt, type WidthWarp } from './width-shape';
import { dot } from '../geometry';

const badSelection = err({ code: 'invalid-adjustment', message: '품 또는 소매통을 바꿀 조각 이름, 조정 기준과 수량을 확인해 주세요.' } as const);
const cannotMove = err({ code: 'invalid-geometry', message: '옆선과 다트, 노치, 식서 또는 유지해야 할 목·어깨선을 안전하게 바꿀 수 없습니다. 조정량을 줄여 주세요.' } as const);

type Target = { piece: PatternPiece; copies: number; part: 'body' | 'sleeve' };

const canWiden = (piece: PatternPiece, part: Target['part']): boolean =>
  (part === 'body' ? widthBodyShape(piece, true) !== null : widthSleeveShape(piece));

function targets(before: PatternSession, doc: DxfDocument, { part, pieces: selected }: WidthAdjustment): Target[] | null {
  if (!selected.length || new Set(selected.map((p) => p.pieceName)).size !== selected.length) return null;
  const result: Target[] = [];
  for (const { pieceName, copies } of selected) {
    const pieces = before.pattern.pieces.filter(p => p.name === pieceName);
    const piece = pieces[0];
    if (pieces.length !== 1 || !piece || !safePiece(doc, before.pattern, piece) || !Number.isSafeInteger(copies) || copies < 1) return null;
    const named = isSleeve(piece) ? 'sleeve' : isBody(piece) ? 'body' : null;
    if (named ? named !== part : !canWiden(piece, part)) return null;
    result.push({ piece, copies, part });
  }
  return result;
}

/** A whole circumference needs every piece of it, or the seams would no longer meet. */
function missingPiece({ pattern }: PatternSession, { basis, part }: WidthAdjustment, selected: readonly Target[]): PatternPiece | undefined {
  if (basis !== 'girth') return undefined;
  return pattern.pieces.filter(part === 'body' ? isBody : isSleeve).find(piece => !selected.some(target => target.piece.id === piece.id));
}

function makeWarps(selected: readonly Target[], mm: number, girth: boolean): WidthWarp[] | null {
  const warps: WidthWarp[] = [];
  const shapes = selected.map(t => t.part === 'body' ? widthBodyShape(t.piece, true) : null);
  const sleeveHeight = girth && selected[0]!.part === 'sleeve' ? sharedSleeveHeight(selected) : undefined;
  if (sleeveHeight === null) return null;
  const bodyHeight = girth && selected[0]!.part === 'body' ? Math.min(...shapes.map(s => s ? seamHeight(s) : 0)) * 0.1 : undefined;
  if (bodyHeight !== undefined && bodyHeight <= 0) return null;
  for (const [i, target] of selected.entries()) {
    const shape = shapes[i];
    const warp = target.part === 'sleeve' ? sleeveWidth(target.piece, mm, sleeveHeight) : shape ? bodyWidth(shape, mm, bodyHeight) : null;
    if (!warp) return null;
    warps.push(warp);
  }
  return warps;
}

/** For one sleeve circumference use the same distance from the cuff of every sewn part. */
function sharedSleeveHeight(selected: readonly Target[]): number | null {
  const heights = selected.map(({ piece }) => {
    const up = axis(piece);
    if (!up) return 0;
    const levels = piece.outline.map(p => dot(p, up));
    return Math.max(...levels) - Math.min(...levels);
  });
  const shortest = Math.min(...heights);
  return shortest > 0 ? shortest * 0.7 : null;
}

function compare(before: PatternSession, after: PatternSession, widths: WidthComparison) {
  if (before.measurements.ok) {
    if (!after.measurements.ok) return false;
    const old = before.measurements.value, next = after.measurements.value;
    if (!(Object.keys(old) as (keyof typeof old)[]).every(key => key === 'armholeTotal' || near(old[key], next[key]))) return false;
  }
  return widths.pieces.every(p => p.after > 0);
}

export function adjustWidth(before: PatternSession, adjustment: WidthAdjustment): Result<{
  after: PatternSession; width: WidthComparison; warnings: readonly string[];
}, PatternError> {
  const { mm, basis } = adjustment;
  if (!Number.isFinite(mm) || mm === 0 || (basis !== 'piece' && basis !== 'girth')) return badSelection;
  const parsed = parseDxf(before.source);
  if (!parsed.ok) return parsed;
  const selected = targets(before, parsed.value, adjustment);
  if (!selected) return badSelection;
  const missing = missingPiece(before, adjustment, selected);
  if (missing) return err({ code: 'invalid-adjustment', message: `‘${missing.name}’도 함께 바꿔야 전체 둘레를 조정할 수 있습니다. 조각마다 바꿀 양을 요청해 주세요.` });
  const count = selected.reduce((sum, target) => sum + target.copies, 0);
  if (!Number.isSafeInteger(count)) return badSelection;
  const amount = basis === 'girth' ? mm / count : mm;
  const warps = makeWarps(selected, amount, basis === 'girth');
  if (!warps) return cannotMove;
  let doc = parsed.value;
  for (const warp of warps) {
    const next = applyWarp(doc, before.pattern, warp);
    if (typeof next === 'string') return err({ code: 'invalid-geometry', message: `‘${warp.piece.name}’ 조각: ${next}` });
    doc = next;
  }
  const pattern = readPattern(doc, before.options);
  if (!pattern.ok) return pattern;
  const broken = brokenPieces(parsed.value, before.pattern).filter(id => !selected.some(({ piece }) => piece.id === id));
  if (outlineError(doc, pattern.value, broken)) return cannotMove;
  const pieces = warps.flatMap((warp, i) => {
    const next = pattern.value.pieces.find(p => p.id === warp.piece.id);
    const width = next && matchesWarp(warp, next) ? widthAt(next.outline, warp.up, warp.level) : null;
    return width !== null && near(width - warp.before, amount) ? [{ name: warp.piece.name, part: warp.part,
      copies: selected[i]!.copies, before: warp.before, after: width }] : [];
  });
  if (pieces.length !== warps.length) return cannotMove;
  const total = (key: 'before' | 'after') => pieces.reduce((sum, p) => sum + p[key] * p.copies, 0);
  const width = { pieces, girth: basis === 'girth' ? { before: total('before'), after: total('after') } : null };
  if (width.girth && !near(width.girth.after - width.girth.before, mm)) return cannotMove;
  const after = { source: serializeDxf(doc), options: before.options, brokenPieces: broken, measurements: measureGarment(pattern.value, doc),
    pattern: { ...pattern.value, placements: before.pattern.placements } };
  if (!compare(before, after, width)) return cannotMove;
  return ok({ after, width, warnings: ['수정한 선의 시접과 노치 위치를 확인해 주세요.', '품 또는 소매통이 바뀌었으므로 암홀과 소매산, 맞물리는 조각의 봉제선을 확인해 주세요.'] });
}
