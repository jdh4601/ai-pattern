import type { Measurements, Pattern, PatternError, PatternPiece, PatternSession, Point, SeamPair, SingleAdjustment } from '../../shared/pattern';
import { err, ok, type Result } from '../../shared/result';
import { axis, isSleeve } from '../armhole-shape';
import { applyWarp, area, matchesWarp, projectedShift, reachAfterSteps, type OutlineWarp } from '../armhole-warp';
import { parseDxf, serializeDxf, type DxfDocument } from '../dxf/document';
import { add, blockFor, distance, dot, last, length, scale, sub, unit } from '../geometry';
import { CUT_LINE_NOTE, type Measured } from '../measured-notes';
import { measureGarment } from '../neck';
import { readPattern } from '../pattern';
import { checkSeams, provenSeams, SEAM } from '../seams/check';
import { readSeams, type SeamShape } from '../seams/shape';
import { followed } from '../seams/walk';
import { brokenPieces, changedPieceError, isSimple, outlineError } from '../validation';
import { moveCapNotches } from './cap';
import { NOWHERE, smooth } from './field';

export type SleeveCapAdjustment = Extract<SingleAdjustment, { kind: 'change-sleeve-cap' }>;

/** Limits set by the pattern maker in rounds/fit-rules-maker.md (F5). */
const MAX_MM = 10, FIRST_MM = 5, MAX_HEIGHT_SHARE = 0.1, MAX_EDGE_WIDTH = 10, MAX_WIDTH_SHARE = 0.05;
/** The lower half of the cap shifts rigidly sideways to preserve underarm tangents and notch curves. */
const SPREAD_FROM = 0.5;
const CAP_GAP_LIMIT = 0.5;

const refuse = (message: string) => err({ code: 'invalid-geometry', message } as const);
const badRequest = (message: string) => err({ code: 'invalid-adjustment', message } as const);

export interface CapFrame {
  up: Point;
  base: Point;
  perp: Point;
  heights: readonly number[];
  height: number;
  top: Point;
  span: number;
}

/** Measures cap height perpendicular to the line joining the two underarms (UF and UB). */
export function capFrameOf(piece: PatternPiece, cap: readonly Point[]): CapFrame | null {
  const up = axis(piece);
  if (!up || cap.length < 3) return null;
  const start = cap[0]!, end = last(cap), span = distance(start, end);
  if (span < 1) return null;
  const base = unit(sub(end, start));
  const perp = dot({ x: -base.y, y: base.x }, up) >= 0 ? { x: -base.y, y: base.x } : { x: base.y, y: -base.x };
  const heights = cap.map((p) => dot(sub(p, start), perp));
  const height = Math.max(...heights);
  if (!(height > 0) || Math.min(...heights) < -0.01 * height) return null;
  return { up, base, perp, heights, height, top: cap[heights.indexOf(height)]!, span };
}

function arcFractions(points: readonly Point[]): number[] {
  const dists = [0];
  for (let i = 1; i < points.length; i += 1) dists.push(last(dists) + distance(points[i]!, points[i - 1]!));
  const total = last(dists);
  return total > 0 ? dists.map((d) => d / total) : points.map(() => 0);
}

/** `mm` raises the top, and `dw` moves each underarm outwards while the cuff stays. */
export function capShiftsFor(shape: SeamShape, frame: CapFrame, mm: number, dw: number): Map<Point, Point> {
  const cap = shape.cap!.points;
  const outwards = (p: Point) => scale(frame.base, Math.sign(dot(sub(p, frame.top), frame.base)));
  const shifts = new Map<Point, Point>();
  cap.forEach((p, i) => {
    const ratio = frame.heights[i]! / frame.height;
    const vertical = scale(frame.perp, mm * smooth(ratio));
    const horizontal = scale(outwards(p), dw * (1 - smooth((ratio - SPREAD_FROM) / (1 - SPREAD_FROM))));
    shifts.set(p, add(vertical, horizontal));
  });
  // Sides in readSeams run from cuff (t=0) up to underarm (t=1); keeping t=0 fixed keeps cuff width and centre fixed.
  for (const side of shape.sides) {
    const dir = outwards(last(side.points));
    arcFractions(side.points).forEach((t, i) => shifts.set(side.points[i]!, scale(dir, dw * t)));
  }
  return shifts;
}

/** Solves the shift of each underarm that gives the cap this length at its new height. */
function solveCapWarp({ shape, frame, target }: SleeveTarget, mm: number): OutlineWarp | string {
  const cap = shape.cap!.points;
  const widthLimit = Math.min(MAX_EDGE_WIDTH, MAX_WIDTH_SHARE * frame.span);
  const lengthAt = (dw: number) => {
    const shifts = capShiftsFor(shape, frame, mm, dw);
    return length(cap.map((p) => add(p, shifts.get(p) ?? NOWHERE)));
  };
  if (lengthAt(-widthLimit) > target || lengthAt(widthLimit) < target) {
    const aim = Math.abs(target - length(cap)) < CAP_GAP_LIMIT ? '소매산 길이를 유지하려면' : '소매산을 바뀐 암홀 길이에 맞추려면';
    return `‘${shape.piece.name}’의 ${aim} 소매통을 한도(±${(2 * widthLimit).toFixed(1)}mm) 이상 바꿔야 해서 수정하지 않았습니다. 조정량을 줄여 주세요.`;
  }
  let low = -widthLimit, high = widthLimit;
  for (let i = 0; i < 50; i += 1) {
    const mid = (low + high) / 2;
    if (lengthAt(mid) < target) low = mid; else high = mid;
  }
  const shifts = capShiftsFor(shape, frame, mm, (low + high) / 2);
  const original = shape.piece.outline;
  const outline = original.map((p) => add(p, shifts.get(p) ?? NOWHERE));
  if (!isSimple(outline) || area(original) * area(outline) <= 0) {
    return `‘${shape.piece.name}’의 수정한 외곽선이 겹치거나 뒤집혀 수정할 수 없습니다.`;
  }
  return { piece: shape.piece, outline, move: projectedShift(original, outline) };
}

interface SleeveTarget {
  shape: SeamShape;
  frame: CapFrame;
  /** The seam in the first drawing. */
  pair: SeamPair;
  /** Length for the cap: the armhole as it is now, with the ease of the first drawing. */
  target: number;
}

const total = (parts: SeamPair['a']) => parts.reduce((sum, { points }) => sum + length(points), 0);

function capTarget(first: PatternSession, before: PatternSession, pair: SeamPair): number | null {
  const now = followed(first.pattern, before.pattern, pair);
  return now && total(now.a) + total(pair.b) - total(pair.a);
}

function resolveTargets(before: PatternSession, first: PatternSession, doc: DxfDocument, names: readonly string[], mm: number): Result<readonly SleeveTarget[], PatternError> {
  if (!names.length || new Set(names).size !== names.length) return badRequest('수정할 소매 조각을 확인해 주세요.');
  const armCaps = provenSeams(first).filter(({ kind }) => kind === 'armhole-cap');
  const targets: SleeveTarget[] = [];
  for (const name of names) {
    const found = before.pattern.pieces.filter((piece) => piece.name === name), piece = found[0];
    if (!piece || found.length > 1) return badRequest(`‘${name}’ 조각을 찾을 수 없습니다.`);
    if (piece.kind === 'lower' || piece.kind === 'skirt') return refuse('하의에는 소매산이 없습니다.');
    if (blockFor(doc, before.pattern, piece.id)?.paths.some(({ layer }) => layer === 14)) {
      return refuse(`‘${name}’에 완성선이 따로 있어 수정할 수 없습니다. 시접을 다시 그려야 합니다.`);
    }
    if (!isSimple(piece.outline)) return refuse(`‘${name}’의 외곽선이 스스로 겹쳐 수정할 수 없습니다. 원본 CAD에서 확인해 주세요.`);
    const shape = readSeams(piece);
    if (isSleeve(piece) && shape?.part === 'sleeve' && !shape.cap && shape.armholes.length > 0) {
      return refuse(`‘${name}’ 조각은 래글런 소매라 독립된 소매산이 없어 소매산 높이를 바꿀 수 없습니다.`);
    }
    if (shape?.part !== 'sleeve' || !shape.cap || shape.sides.length !== 2) {
      return refuse(`‘${name}’에서 셋인 소매의 소매산과 겨드랑이점을 구분할 수 없습니다.`);
    }
    const frame = capFrameOf(piece, shape.cap.points);
    if (!frame) return refuse(`‘${name}’의 소매산 높이나 식서선을 확인할 수 없어 수정할 수 없습니다.`);
    if (Math.abs(mm) > MAX_HEIGHT_SHARE * frame.height) {
      return badRequest(`‘${name}’의 소매산 높이는 한 번에 원래 높이의 10%(${(MAX_HEIGHT_SHARE * frame.height).toFixed(1)}mm)까지만 바꿀 수 있습니다.`);
    }
    const pair = armCaps.find(({ b }) => b[0]!.pieceId === piece.id);
    if (!pair) return refuse(`‘${name}’와 맞물리는 몸판 암홀을 확인할 수 없어 소매산 이세를 검증할 수 없습니다.`);
    const target = capTarget(first, before, pair);
    if (target === null) return refuse(`‘${name}’의 소매산과 바뀐 암홀을 다시 짝지을 수 없어 수정하지 않았습니다.`);
    targets.push({ shape, frame, pair, target });
  }
  return ok(targets);
}

function keepsBodyMeasurements(before: PatternSession, after: PatternSession): boolean {
  if (!before.measurements.ok || !after.measurements.ok) return before.measurements.ok === after.measurements.ok;
  const old = before.measurements.value, next = after.measurements.value;
  return (Object.keys(old) as (keyof Measurements)[]).every((key) => Math.abs(old[key] - next[key]) <= 0.1);
}

function sleeveSeamProblem(before: PatternSession, after: PatternSession, targets: readonly SleeveTarget[]): string | null {
  const { seams } = checkSeams(before, after);
  for (const { shape, frame, pair: { b: [firstCap] }, target } of targets) {
    const id = shape.piece.id, name = shape.piece.name;
    const nextPiece = after.pattern.pieces.find((p) => p.id === id);
    const nextCap = nextPiece && readSeams(nextPiece)?.cap?.points;
    const nextSpan = nextCap ? distance(nextCap[0]!, last(nextCap)) : frame.span;
    const widthDelta = nextSpan - distance(firstCap!.points[0]!, last(firstCap!.points));
    const aim = Math.abs(target - length(firstCap!.points)) < CAP_GAP_LIMIT ? '소매산 길이를 유지하려고' : '소매산을 바뀐 암홀 길이에 맞추려고';
    const badJoint = seams.filter(({ pair }) => pair.kind === 'underarm' && pair.a[0]!.pieceId === id)
      .flatMap(({ joints }) => joints).find(({ status }) => status === 'unresolved');
    if (badJoint) {
      return `‘${name}’의 ${aim} 소매통을 ${Math.abs(widthDelta).toFixed(1)}mm ${widthDelta > 0 ? '넓혔더니' : '줄였더니'} ${badJoint.at}의 이음각이 ${badJoint.isFromOriginal ? '원본보다 ' : ''}${Math.abs(badJoint.change).toFixed(1)}° ${badJoint.isFromOriginal ? '달라져' : '바뀌어'} 기준(5°)을 넘습니다. 조정량을 줄이거나 소매부리를 함께 손으로 다듬어 주세요.`;
    }
    const capSeam = seams.find(({ pair }) => pair.kind === 'armhole-cap' && pair.b[0]!.pieceId === id);
    if (!capSeam || Math.abs(capSeam.newGap) > CAP_GAP_LIMIT || capSeam.sections.some(({ newGap }) => Math.abs(newGap) > SEAM[0])) {
      return `‘${name}’의 소매산 길이와 노치 구간을 기존 이세대로 유지할 수 없어 수정하지 않았습니다.`;
    }
  }
  return null;
}

const sessionOf = (before: PatternSession, doc: DxfDocument, pattern: Pattern, broken: readonly string[]): PatternSession => ({
  source: serializeDxf(doc), options: before.options, brokenPieces: broken,
  pattern: { ...pattern, placements: before.pattern.placements }, measurements: measureGarment(pattern, doc),
});

/** `first` is the drawing before every other change of the same solution. Its ease is the one to keep. */
export function adjustSleeveCap(before: PatternSession, adjustment: SleeveCapAdjustment, first = before): Result<{
  after: PatternSession; warnings: readonly string[]; measured: readonly Measured[];
}, PatternError> {
  const { mm, pieceNames } = adjustment;
  if (!Number.isFinite(mm) || mm === 0) return badRequest('조정량을 확인해 주세요.');
  if (Math.abs(mm) > MAX_MM) return badRequest(`소매산 높이는 한 번에 ${MAX_MM}mm까지만 바꿀 수 있습니다. 가봉한 뒤 다시 조정해 주세요.`);
  const doc = parseDxf(before.source);
  if (!doc.ok) return doc;
  const targets = resolveTargets(before, first, doc.value, pieceNames, mm);
  if (!targets.ok) return targets;
  const pieces = targets.value.map(({ shape }) => shape.piece);
  const preError = changedPieceError(doc.value, before.pattern, pieces);
  if (preError) return refuse(preError);
  const broken = brokenPieces(doc.value, before.pattern).filter((id) => !pieces.some((p) => p.id === id));
  const firstDoc = first === before ? doc : parseDxf(first.source);
  if (!firstDoc.ok) return firstDoc;
  let current = doc.value;
  const warps: OutlineWarp[] = [];
  for (const target of targets.value) {
    const { shape } = target, warp = solveCapWarp(target, mm);
    if (typeof warp === 'string') return refuse(warp);
    const next = applyWarp(current, before.pattern, warp, first === before ? undefined : reachAfterSteps(firstDoc.value, first.pattern, shape.piece.id));
    if (typeof next === 'string') return refuse(`‘${shape.piece.name}’ 조각: ${next}`);
    warps.push(warp);
    current = next;
  }
  const warped = readPattern(current, before.options);
  if (!warped.ok) return warped;
  const warpedError = outlineError(current, warped.value, broken);
  if (warpedError) return refuse(warpedError);
  if (!warps.every((warp) => {
    const piece = warped.value.pieces.find(({ id }) => id === warp.piece.id);
    return piece && matchesWarp(warp, piece);
  })) return refuse('수정한 소매 외곽선을 검증하지 못해 수정하지 않았습니다.');
  const markedDoc = moveCapNotches(current, first, warped.value, targets.value.map(({ pair }) => pair));
  const finalPattern = readPattern(markedDoc, before.options);
  if (!finalPattern.ok) return finalPattern;
  const finalError = outlineError(markedDoc, finalPattern.value, broken);
  if (finalError) return refuse(finalError);
  const after = sessionOf(before, markedDoc, finalPattern.value, broken);
  if (!keepsBodyMeasurements(before, after)) return refuse('몸판 치수가 함께 바뀌어 수정하지 않았습니다.');
  const problem = sleeveSeamProblem(first, after, targets.value);
  if (problem) return refuse(problem);
  const large = Math.abs(mm) > FIRST_MM ? [`한 번에 ${FIRST_MM}mm를 넘는 수정입니다. 본재단 전에 가봉으로 확인해 주세요.`] : [];
  return ok({ after, warnings: [CUT_LINE_NOTE, ...large], measured: [{ kind: 'sleeve-cap', pieceNames }] });
}
