import { formatCm } from '../shared/measure';
import type { ArmholeAdjustment, ArmholeComparison, Pattern, PatternError, PatternSession } from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import { parseDxf, serializeDxf, type DxfDocument } from './dxf/document';
import { bodyArmholes, depthOf, sleeveCaps, type ArmholeShape } from './armhole-shape';
import { amountFor, applyWarp, capHeight, depthLimit, makeWarp, matchesWarp, type Warp } from './armhole-warp';
import { length } from './geometry';
import { readPattern } from './pattern';
import { measureGarment } from './neck';
import { brokenPieces, near, outlineError } from './validation';

const invalid = (message: string) => err({ code: 'invalid-geometry', message } as const);
const badSelection = err({ code: 'invalid-adjustment', message: '앞판, 뒤판, 옆판의 암홀을 확인할 수 없습니다. 조각 이름과 암홀 선 번호를 확인해 주세요.' } as const);
const cannotMove = invalid('옆선 길이를 같은 양으로 바꾸거나 다트, 노치, 식서 및 외곽선 모양을 유지할 수 없습니다. 조정량을 줄여 주세요.');

interface Changed {
  doc: DxfDocument;
  pattern: Pattern;
  warps: readonly Warp[];
}

function changedPieces(doc: DxfDocument, before: PatternSession, shapes: readonly ArmholeShape[], amount: number, broken: readonly string[], cap = false): Changed | null {
  let current = doc;
  const warps: Warp[] = [];
  for (const shape of shapes) {
    const warp = makeWarp(shape, amount, cap);
    if (!warp) return null;
    const next = applyWarp(current, before.pattern, warp);
    if (!next) return null;
    warps.push(warp);
    current = next;
  }
  const pattern = readPattern(current, before.options);
  if (!pattern.ok || outlineError(current, pattern.value, broken)) return null;
  if (!warps.every(warp => {
    const piece = pattern.value.pieces.find(p => p.id === warp.shape.piece.id);
    return piece && matchesWarp(warp, piece);
  })) return null;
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
    p.sideSeams.every(s => near(s.after - s.before, -depthChange)))) return null;
  const seamChanges = pieces.flatMap(p => p.sideSeams.map(s => s.after - s.before));
  if (!near(Math.max(...seamChanges), Math.min(...seamChanges))) return null;
  const girth = { before: pieces.reduce((s, p) => s + p.curve.before, 0), after: pieces.reduce((s, p) => s + p.curve.after, 0) };
  const first = changed.warps.find(w => !w.shape.panel)!.shape;
  const focus = { pieceId: first.piece.id, vertexIndices: first.curve.map(p => first.piece.outline.indexOf(p)) };
  return { depthChange, pieces, girth, sleeveCap: null, focus, edges: changed.warps.flatMap(warp =>
    warp.shape.edges.map(e => ({ pieceId: warp.shape.piece.id, edgeId: e.id }))) };
}

function fitSleeves(body: Changed, before: PatternSession, a: ArmholeAdjustment, delta: number, broken: readonly string[]) {
  const shapes = sleeveCaps(before.pattern, body.doc, a);
  if (!shapes || shapes.some(s => body.warps.some(w => w.shape.piece.id === s.piece.id))) return null;
  if (Math.abs(delta) < 0.001) return null;
  const limit = Math.min(...shapes.map(capHeight)) * (delta < 0 ? 0.85 : 2);
  const amount = amountFor(shapes, delta, limit, true);
  if (amount === null) return null;
  const changed = changedPieces(body.doc, before, shapes, amount, broken, true);
  if (!changed) return null;
  const sleeveCap = { before: shapes.reduce((s, p) => s + length(p.curve), 0),
    after: changed.warps.reduce((s, p) => s + length(actualCurves(changed, p).curve), 0) };
  return near(sleeveCap.after - sleeveCap.before, delta) ? { changed, sleeveCap } : null;
}

function hasPreservedMeasurements(before: PatternSession, after: PatternSession, girth: ArmholeComparison['girth']) {
  if (!before.measurements.ok) return true;
  if (!after.measurements.ok) return false;
  const { armholeTotal: old, ...measurements } = before.measurements.value;
  const { armholeTotal: next, ...changed } = after.measurements.value;
  return near(old, girth.before) && near(next, girth.after) &&
    (Object.keys(measurements) as (keyof typeof measurements)[]).every(key => near(measurements[key], changed[key]));
}

export function adjustArmhole(before: PatternSession, adjustment: ArmholeAdjustment): Result<{
  after: PatternSession; armhole: ArmholeComparison; warnings: readonly string[];
}, PatternError> {
  const { basis, mm } = adjustment;
  if (!Number.isFinite(mm) || mm === 0 || (basis !== 'depth' && basis !== 'girth')) return badSelection;
  const doc = parseDxf(before.source);
  if (!doc.ok) return doc;
  const shapes = bodyArmholes(before.pattern, doc.value, adjustment);
  if (!shapes) return badSelection;
  const limit = depthLimit(shapes, mm);
  const depth = basis === 'depth' ? mm : amountFor(shapes, mm, limit);
  if (depth === null || Math.abs(depth) > limit) return cannotMove;
  const broken = brokenPieces(doc.value, before.pattern).filter(id => !shapes.some(({ piece }) => piece.id === id));
  const body = changedPieces(doc.value, before, shapes, depth, broken);
  if (!body) return cannotMove;
  const armhole = comparisons(body, depth);
  if (!armhole) return cannotMove;
  const delta = armhole.girth.after - armhole.girth.before;
  if (Math.sign(delta) !== Math.sign(mm) || (basis === 'girth' && !near(delta, mm))) return cannotMove;
  const sleeve = fitSleeves(body, before, adjustment, delta, broken);
  const final = sleeve?.changed ?? body;
  const after = { source: serializeDxf(final.doc), options: before.options, brokenPieces: broken,
    pattern: { ...final.pattern, placements: before.pattern.placements }, measurements: measureGarment(final.pattern, final.doc) };
  if (!hasPreservedMeasurements(before, after, armhole.girth)) return cannotMove;
  const warnings = ['수정한 선의 시접과 노치 위치를 확인해 주세요.'];
  if (!sleeve) warnings.push(`수정 후 암홀 둘레는 ${formatCm(armhole.girth.after)}cm입니다. 소매산 길이와 이세 분량을 손으로 맞춰 주세요.`);
  return ok({ after, armhole: { ...armhole, sleeveCap: sleeve?.sleeveCap ?? null }, warnings });
}
