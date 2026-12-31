import type { PatternError, PatternPiece, PatternSession, WidthAdjustment, WidthComparison } from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import { axis, isBody, isSleeve, widthBodyShape, widthSleeveShape } from './armhole-shape';
import { applyWarp, matchesWarp, reachAfterSteps } from './armhole-warp';
import { parseDxf, serializeDxf, type DxfDocument } from './dxf/document';
import { rulesOf } from './rules';
import { unsafeReason } from './unsafe';
import { fitToBody } from './fit/body-width';
import { fitCapHeights, sewnCaps, widthProblem, withoutArmhole } from './fit/sleeve-width';
import { CUT_LINE_NOTE, type Measured } from './measured-notes';
import { measureGarment } from './neck';
import { readPattern } from './pattern';
import { brokenPieces, near, outlineError } from './validation';
import { bodyWidth, hasUnderarm, seamHeight, sleeveWidth, widthAt, type WidthWarp } from './width-shape';
import { dot } from './geometry';

const badSelection = err({ code: 'invalid-adjustment', message: '품 또는 소매통을 바꿀 조각 이름, 조정 기준과 수량을 확인해 주세요.' } as const);
const cannotMove = err({ code: 'invalid-geometry', message: '옆선과 다트, 노치, 식서 또는 유지해야 할 목·어깨선을 안전하게 바꿀 수 없습니다. 조정량을 줄여 주세요.' } as const);

type Target = { piece: PatternPiece; copies: number; part: 'body' | 'sleeve' };

const canWiden = (piece: PatternPiece, part: Target['part']): boolean =>
  (part === 'body' ? widthBodyShape(piece, true) !== null : widthSleeveShape(piece));

function targets(before: PatternSession, doc: DxfDocument, { part, pieces: selected }: WidthAdjustment): Result<Target[], PatternError> {
  if (!selected.length || new Set(selected.map((p) => p.pieceName)).size !== selected.length) return badSelection;
  const result: Target[] = [];
  for (const { pieceName, copies } of selected) {
    const pieces = before.pattern.pieces.filter(p => p.name === pieceName);
    const piece = pieces[0];
    if (pieces.length !== 1 || !piece || !Number.isSafeInteger(copies) || copies < 1) return badSelection;
    const unsafe = unsafeReason(doc, before.pattern, piece);
    if (unsafe) return err({ code: 'invalid-geometry', message: unsafe });
    const named = isSleeve(piece) ? 'sleeve' : isBody(piece) ? 'body' : null;
    if (named ? named !== part : !canWiden(piece, part)) return badSelection;
    result.push({ piece, copies, part });
  }
  return ok(result);
}

/** A whole circumference needs every piece of it, or the seams would no longer meet. */
function missingPiece({ pattern }: PatternSession, { basis, part }: WidthAdjustment, selected: readonly Target[]): PatternPiece | undefined {
  if (basis !== 'girth') return undefined;
  return pattern.pieces.filter(part === 'body' ? isBody : isSleeve).find(piece => !selected.some(target => target.piece.id === piece.id));
}

function makeWarps(selected: readonly Target[], amounts: readonly number[], girth: boolean): WidthWarp[] | null {
  const warps: WidthWarp[] = [];
  const shapes = selected.map(t => t.part === 'body' ? widthBodyShape(t.piece, true) : null);
  const sleeveHeight = girth && selected[0]!.part === 'sleeve' && !selected.every(({ piece }) => hasUnderarm(piece)) ? sharedSleeveHeight(selected) : undefined;
  if (sleeveHeight === null) return null;
  const bodyHeight = girth && selected[0]!.part === 'body' ? Math.min(...shapes.map(s => s ? seamHeight(s) : 0)) * 0.1 : undefined;
  if (bodyHeight !== undefined && bodyHeight <= 0) return null;
  for (const [i, target] of selected.entries()) {
    const shape = shapes[i], mm = amounts[i]!;
    const warp = target.part === 'sleeve' ? sleeveWidth(target.piece, mm, sleeveHeight) : shape ? bodyWidth(shape, mm, bodyHeight) : null;
    if (!warp) return null;
    warps.push(warp);
  }
  return warps;
}

/** For one sleeve circumference use the same distance from the cuff of every sewn part, when an underarm cannot be read. */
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

/**
 * The warps to apply now, with the widths of the first drawing. Another step of the same solution may have changed a sleeve
 * already, and the user asked for a width against the first drawing.
 */
function warpsSince(first: PatternSession, selected: readonly Target[], amount: number, girth: boolean) {
  const origins = selected.flatMap((target) => { const piece = first.pattern.pieces.find(({ id }) => id === target.piece.id); return piece ? [{ ...target, piece }] : []; });
  const asked = selected.map(() => amount), started = origins.length === selected.length ? makeWarps(origins, asked, girth) : null;
  const now = started && makeWarps(selected, asked, girth);
  if (!started || !now) return null;
  const amounts = selected.map(({ part }, i) => (part === 'sleeve' ? amount + started[i]!.before - now[i]!.before : amount));
  return makeWarps(selected, amounts, girth)?.map((warp, i) => ({ warp, amount: amounts[i]!, before: warp.before + amounts[i]! - amount })) ?? null;
}

type Drawn = { doc: DxfDocument; after: PatternSession };

/** `first` is the drawing before every other step of the same solution. */
export function adjustWidth(before: PatternSession, adjustment: WidthAdjustment, first = before): Result<{
  after: PatternSession; width: WidthComparison; warnings: readonly string[]; measured: readonly Measured[];
}, PatternError> {
  const { mm, basis } = adjustment;
  if (!Number.isFinite(mm) || mm === 0 || (basis !== 'piece' && basis !== 'girth')) return badSelection;
  const parsed = parseDxf(before.source), opened = parseDxf(first.source);
  if (!parsed.ok) return parsed;
  if (!opened.ok) return opened;
  const chosen = targets(before, parsed.value, adjustment);
  if (!chosen.ok) return chosen;
  const selected = chosen.value;
  const missing = missingPiece(before, adjustment, selected);
  if (missing) return err({ code: 'invalid-adjustment', message: `‘${missing.name}’도 함께 바꿔야 전체 둘레를 조정할 수 있습니다. 조각마다 바꿀 양을 요청해 주세요.` });
  const count = selected.reduce((sum, target) => sum + target.copies, 0);
  if (!Number.isSafeInteger(count)) return badSelection;
  const names = selected.map(({ piece }) => piece.name), caps = adjustment.part === 'sleeve' ? sewnCaps(first, names) : [];
  const amount = basis === 'girth' ? mm / count : mm;
  const steps = warpsSince(first, selected, amount, basis === 'girth');
  if (!steps) return cannotMove;
  let doc = parsed.value;
  for (const { warp } of steps) {
    const next = applyWarp(doc, before.pattern, warp, first === before ? undefined : reachAfterSteps(opened.value, first.pattern, warp.piece.id));
    if (typeof next === 'string') return err({ code: 'invalid-geometry', message: `‘${warp.piece.name}’ 조각: ${next}` });
    doc = next;
  }
  const broken = brokenPieces(parsed.value, before.pattern).filter(id => !selected.some(({ piece }) => piece.id === id));
  const drawn = read(before, doc, broken);
  if (!drawn.ok) return drawn;
  if (!steps.every(({ warp }) => drawn.value.after.pattern.pieces.some(piece => piece.id === warp.piece.id && matchesWarp(warp, piece)))) return cannotMove;
  const fitted = caps.length ? fitCapHeights(doc, first, drawn.value.after.pattern, caps) : ok(doc);
  if (!fitted.ok) return fitted;
  const sewn = caps.length ? read(before, fitted.value, broken) : drawn;
  if (!sewn.ok) return sewn;
  const final = adjustment.part === 'body' && rulesOf(first).fitsCapToBody ? fitToBody(sewn.value, first, (next) => read(before, next, broken)) : ok({ drawn: sewn.value, measured: [] });
  if (!final.ok) return final;
  const { after } = final.value.drawn;
  const pieces = steps.flatMap(({ warp, amount: own, before: started }, i) => {
    const next = after.pattern.pieces.find(p => p.id === warp.piece.id);
    const width = next ? widthAt(next.outline, warp.up, warp.level) : null;
    return width !== null && near(width - warp.before, own) ? [{ name: warp.piece.name, part: warp.part,
      copies: selected[i]!.copies, before: started, after: width }] : [];
  });
  if (pieces.length !== steps.length) return cannotMove;
  const total = (key: 'before' | 'after') => pieces.reduce((sum, p) => sum + p[key] * p.copies, 0);
  const width = { pieces, girth: basis === 'girth' ? { before: total('before'), after: total('after') } : null };
  if (width.girth && !near(width.girth.after - width.girth.before, mm)) return cannotMove;
  if (!compare(before, after, width)) return cannotMove;
  const problem = adjustment.part === 'sleeve' ? widthProblem(first, after, names) : null;
  if (problem) return err({ code: 'invalid-geometry', message: problem });
  if (adjustment.part === 'body') return ok({ after, width, ...bodyNotes(final.value.measured) });
  return ok({ after, width, ...sleeveNotes(caps.map(({ b }) => b[0]!.pieceName), withoutArmhole(first, names)) });
}

function read(before: PatternSession, doc: DxfDocument, broken: readonly string[]): Result<Drawn, PatternError> {
  const pattern = readPattern(doc, before.options);
  if (!pattern.ok) return pattern;
  if (outlineError(doc, pattern.value, broken)) return cannotMove;
  return ok({ doc, after: { source: serializeDxf(doc), options: before.options, brokenPieces: broken, measurements: measureGarment(pattern.value, doc),
    pattern: { ...pattern.value, placements: before.pattern.placements } } });
}

const ALLOWANCE = '수정한 선의 시접과 노치 위치를 확인해 주세요.';

interface Notes { warnings: readonly string[]; measured: readonly Measured[] }

const bodyNotes = (measured: readonly Measured[]): Notes => ({
  warnings: [...(measured.length ? [CUT_LINE_NOTE] : []), ALLOWANCE, '품 또는 소매통이 바뀌었으므로 암홀과 소매산, 맞물리는 조각의 봉제선을 확인해 주세요.'], measured,
});

function sleeveNotes(fitted: readonly string[], left: readonly string[]): Notes {
  return {
    warnings: [CUT_LINE_NOTE, ALLOWANCE],
    measured: [...(fitted.length ? [{ kind: 'sleeve-width', pieceNames: fitted } as const] : []), ...(left.length ? [{ kind: 'width-unfitted', pieceNames: left } as const] : [])],
  };
}
