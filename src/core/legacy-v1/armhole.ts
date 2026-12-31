import type { ArmholeAdjustment, ArmholeComparison, Pattern, PatternError, PatternSession } from '../../shared/pattern';
import { err, ok, type Result } from '../../shared/result';
import { parseDxf, serializeDxf, type DxfDocument } from '../dxf/document';
import { armholeProblem, bodyArmholes, depthOf, sleeveCaps, type ArmholeShape } from './armhole-shape';
import { amountFor, applyWarp, depthLimit, makeWarp, matchesWarp, MAX_CAP_SHIFT, MAX_DEPTH, MAX_GIRTH, MAX_GIRTH_SHARE, type Warp } from './armhole-warp';
import { moveCapNotches } from './fit/cap';
import { length } from '../geometry';
import { CUT_LINE_NOTE, type Measured } from './measured-notes';
import { readPattern } from './pattern';
import { measureGarment } from '../neck';
import { checkSeams, provenSeams } from './seams/check';
import { brokenPieces, near, outlineError } from './validation';

const invalid = (message: string) => err({ code: 'invalid-geometry', message } as const);
const badSelection = err({ code: 'invalid-adjustment', message: '앞판, 뒤판, 옆판의 암홀을 확인할 수 없습니다. 조각 이름과 암홀 선 번호를 확인해 주세요.' } as const);
const CROSSED = '수정한 외곽선이 겹치거나 끊어져 수정할 수 없습니다.';
const SIDES = '앞판과 뒤판의 옆선 길이나 목둘레, 어깨 길이를 유지할 수 없어 수정하지 않았습니다.';
/** New differences between the side seams in millimetres, the limit for a warning in seams/check.ts. */
const SAME_SIDES = 1;

interface Changed {
  doc: DxfDocument;
  pattern: Pattern;
  warps: readonly Warp[];
}

/** The changed pieces, or the reason in Korean. */
function changedPieces(doc: DxfDocument, before: PatternSession, shapes: readonly ArmholeShape[], amounts: readonly number[], broken: readonly string[], cap = false): Changed | string {
  let current = doc;
  const warps: Warp[] = [];
  for (const [i, shape] of shapes.entries()) {
    const warp = makeWarp(shape, amounts[i]!, cap); // one amount for every shape
    if (!warp) return CROSSED;
    const next = applyWarp(current, before.pattern, warp);
    if (typeof next === 'string') return `‘${shape.piece.name}’ 조각: ${next}`;
    warps.push(warp);
    current = next;
  }
  const pattern = readPattern(current, before.options);
  if (!pattern.ok || outlineError(current, pattern.value, broken)) return CROSSED;
  if (!warps.every(warp => {
    const piece = pattern.value.pieces.find(p => p.id === warp.shape.piece.id);
    return piece && matchesWarp(warp, piece);
  })) return CROSSED;
  return { doc: current, pattern: pattern.value, warps };
}

function actualCurves(changed: Changed, warp: Warp) {
  const next = changed.pattern.pieces.find(p => p.id === warp.shape.piece.id)!;
  const indices = new Map(warp.shape.piece.outline.map((p, i) => [p, i]));
  const points = (old: ArmholeShape['curve']) => old.map(p => next.outline[indices.get(p)!]!);
  return { curve: points(warp.shape.curve), sides: warp.shape.sides.map(points) };
}

function comparisons(changed: Changed, depthChange: number): ArmholeComparison | null {
  const pieces = changed.warps.map(warp => {
    const { shape } = warp;
    const { curve, sides } = actualCurves(changed, warp);
    const depth = depthOf(shape);
    return { name: shape.piece.name, depth: shape.panel ? null : { before: depth, after: depthOf({ ...shape, curve }) },
      curve: { before: length(shape.curve), after: length(curve) },
      sideSeams: sides.map((side, i) => ({ before: length(shape.sides[i]!), after: length(side) })) };
  });
  if (!pieces.every(p => (!p.depth || near(p.depth.after - p.depth.before, depthChange)) &&
    p.sideSeams.every(s => Math.sign(s.after - s.before) === -Math.sign(depthChange)))) return null;
  const seamChanges = pieces.flatMap(p => p.sideSeams.map(s => s.after - s.before));
  if (Math.max(...seamChanges) - Math.min(...seamChanges) > SAME_SIDES) return null;
  const girth = { before: pieces.reduce((s, p) => s + p.curve.before, 0), after: pieces.reduce((s, p) => s + p.curve.after, 0) };
  const first = changed.warps.find(w => !w.shape.panel)!.shape;
  const focus = { pieceId: first.piece.id, vertexIndices: first.curve.map(p => first.piece.outline.indexOf(p)) };
  return { depthChange, pieces, girth, sleeveCap: null, focus, edges: changed.warps.flatMap(warp =>
    warp.shape.edges.map(e => ({ pieceId: warp.shape.piece.id, edgeId: e.id }))) };
}

/** A file can hold several sleeves for one body. Then each has the length of the whole armhole. */
const WHOLE_CAP = 0.15;

function capAmounts(shapes: readonly ArmholeShape[], girth: number, delta: number): (number | null)[] {
  const isWhole = shapes.every(({ curve }) => Math.abs(length(curve) - girth) <= WHOLE_CAP * girth);
  if (isWhole) return shapes.map((shape) => amountFor([shape], delta, MAX_CAP_SHIFT, true));
  const shared = amountFor(shapes, delta, MAX_CAP_SHIFT, true);
  return shapes.map(() => shared);
}

/** The caps take up the new length by a wider or narrower sleeve, never by a higher cap. Null when they cannot. */
function fitSleeves(body: Changed, before: PatternSession, a: ArmholeAdjustment, { girth }: ArmholeComparison, broken: readonly string[]) {
  const shapes = sleeveCaps(before.pattern, body.doc, a), delta = girth.after - girth.before;
  if (!shapes || Math.abs(delta) < 0.001 || shapes.some(s => body.warps.some(w => w.shape.piece.id === s.piece.id))) return null;
  const amounts = capAmounts(shapes, girth.before, delta).flatMap(amount => amount ?? []);
  if (amounts.length !== shapes.length) return null;
  const widened = changedPieces(body.doc, before, shapes, amounts, broken, true);
  if (typeof widened === 'string') return null;
  const pairs = provenSeams(before).filter(({ kind }) => kind === 'armhole-cap');
  const doc = moveCapNotches(widened.doc, before, widened.pattern, pairs), pattern = readPattern(doc, before.options);
  if (!pattern.ok || outlineError(doc, pattern.value, broken)) return null;
  const seams = checkSeams(before, sessionOf(before, doc, pattern.value, broken)).seams;
  if (seams.some(({ pair, joints }) => pair.kind === 'underarm' && joints.some(({ status }) => status === 'unresolved'))) return null;
  const isWhole = new Set(amounts).size > 1 || shapes.length === 1 || length(shapes[0]!.curve) > (1 - WHOLE_CAP) * girth.before;
  const counted = isWhole ? shapes.slice(0, 1) : shapes;
  const sleeveCap = { before: counted.reduce((s, p) => s + length(p.curve), 0),
    after: widened.warps.slice(0, counted.length).reduce((s, p) => s + length(actualCurves(widened, p).curve), 0) };
  return near(sleeveCap.after - sleeveCap.before, delta) ? { changed: { ...widened, doc, pattern: pattern.value }, sleeveCap, names: shapes.map(({ piece }) => piece.name) } : null;
}

const sessionOf = (before: PatternSession, doc: DxfDocument, pattern: Pattern, broken: readonly string[]): PatternSession => ({
  source: serializeDxf(doc), options: before.options, brokenPieces: broken,
  pattern: { ...pattern, placements: before.pattern.placements }, measurements: measureGarment(pattern, doc),
});

function hasPreservedMeasurements(before: PatternSession, after: PatternSession, girth: ArmholeComparison['girth']) {
  if (!before.measurements.ok) return true;
  if (!after.measurements.ok) return false;
  const { armholeTotal: old, ...measurements } = before.measurements.value;
  const { armholeTotal: next, ...changed } = after.measurements.value;
  return near(old, girth.before) && near(next, girth.after) &&
    (Object.keys(measurements) as (keyof typeof measurements)[]).every(key => near(measurements[key], changed[key]));
}

function limitProblem({ basis, mm }: ArmholeAdjustment, girth: number): string | null {
  if (basis === 'depth') return Math.abs(mm) > MAX_DEPTH ? `암홀 깊이는 한 번에 ${MAX_DEPTH}mm까지만 바꿀 수 있습니다. 가봉한 뒤 다시 조정해 주세요.` : null;
  if (Math.abs(mm) > MAX_GIRTH) return `암홀 둘레는 한 번에 ${MAX_GIRTH}mm까지만 바꿀 수 있습니다. 가봉한 뒤 다시 조정해 주세요.`;
  return Math.abs(mm) > MAX_GIRTH_SHARE * girth ? `암홀 둘레는 한 번에 원래 길이의 5%(${(MAX_GIRTH_SHARE * girth).toFixed(1)}mm)까지만 바꿀 수 있습니다.` : null;
}

export function adjustArmhole(before: PatternSession, adjustment: ArmholeAdjustment): Result<{
  after: PatternSession; armhole: ArmholeComparison; warnings: readonly string[]; measured: readonly Measured[];
}, PatternError> {
  const { basis, mm } = adjustment;
  if (!Number.isFinite(mm) || mm === 0 || (basis !== 'depth' && basis !== 'girth')) return badSelection;
  const doc = parseDxf(before.source);
  if (!doc.ok) return doc;
  const shapes = bodyArmholes(before.pattern, doc.value, adjustment);
  if (!shapes) {
    const problem = armholeProblem(before.pattern, doc.value);
    return problem ? invalid(problem) : badSelection;
  }
  const tooMuch = limitProblem(adjustment, shapes.reduce((sum, { curve }) => sum + length(curve), 0));
  if (tooMuch) return err({ code: 'invalid-adjustment', message: tooMuch });
  const limit = depthLimit(shapes, mm);
  const depth = basis === 'depth' ? mm : amountFor(shapes, mm, limit);
  if (depth === null || Math.abs(depth) > limit) return invalid(`이 도면의 암홀 깊이는 한 번에 ${limit.toFixed(1)}mm까지만 바꿀 수 있습니다.`);
  const broken = brokenPieces(doc.value, before.pattern).filter(id => !shapes.some(({ piece }) => piece.id === id));
  const body = changedPieces(doc.value, before, shapes, shapes.map(() => depth), broken);
  if (typeof body === 'string') return invalid(body);
  const armhole = comparisons(body, depth);
  if (!armhole) return invalid(SIDES);
  const delta = armhole.girth.after - armhole.girth.before;
  if (Math.sign(delta) !== Math.sign(mm) || (basis === 'girth' && !near(delta, mm))) return invalid(SIDES);
  const sleeve = fitSleeves(body, before, adjustment, armhole, broken);
  const final = sleeve?.changed ?? body, after = sessionOf(before, final.doc, final.pattern, broken);
  if (!hasPreservedMeasurements(before, after, armhole.girth)) return invalid(SIDES);
  const byDepth = basis === 'girth' ? [`암홀 둘레를 맞추려고 암홀 깊이를 ${Math.abs(depth).toFixed(1)}mm ${depth > 0 ? '깊게' : '얕게'} 바꿨습니다.`] : [];
  return ok({ after, armhole: { ...armhole, sleeveCap: sleeve?.sleeveCap ?? null }, warnings: [CUT_LINE_NOTE, ...byDepth],
    measured: [sleeve ? { kind: 'cap-widened', pieceNames: sleeve.names } : { kind: 'cap-left', pieceNames: shapes.map(({ piece }) => piece.name) }] });
}
