import type { ArmholeAdjustment, NamedPatternLines, Pattern, PatternEdge, PatternPiece, Point } from '../../shared/pattern';
import type { DxfDocument } from '../dxf/document';
import { blockFor, cross, dot, last, length, norm, scale, span, sub, unit } from '../geometry';
import { upDirection } from '../neck';
import { isUnconfirmed } from './piece-kind';
import { readSeams } from './seams/shape';
import { isSimple } from './validation';

export interface ArmholeShape {
  piece: PatternPiece;
  up: Point;
  curve: readonly Point[];
  edges: readonly PatternEdge[];
  sides: readonly (readonly Point[])[];
  /** A side panel has an underarm at both ends and no shoulder. */
  panel: boolean;
}

type Part = 'body' | 'panel' | 'sleeve';
const auxiliary = /pocket|facing|placket|collar|lining|cuff|hood|flap|주머니|안단|안감|카라|커프스/i;
const isAuxiliary = ({ name, kind }: PatternPiece) => kind === 'auxiliary' || kind === 'lower' || kind === 'skirt' || auxiliary.test(name);
export const isSleeve = (piece: PatternPiece) => (piece.kind === 'sleeve' || /sleeve|소매/i.test(piece.name)) && !isAuxiliary(piece);
const isPanel = (piece: PatternPiece) => /(?:side|panel|옆판)/i.test(piece.name) && !isSleeve(piece) && !isAuxiliary(piece);
export const isBody = (piece: PatternPiece) => !isAuxiliary(piece) && !isSleeve(piece) &&
  (piece.role === 'front' || piece.role === 'back' || /front|back|앞판|뒤판/i.test(piece.name) || isPanel(piece));

export function axis(piece: PatternPiece): Point | null {
  if (isUnconfirmed(piece) && piece.grainline) return null;
  const up = upDirection(piece);
  if (!piece.grainline) return piece.edges.some(e => e.role === 'front-armhole' || e.role === 'back-armhole') ? up : null;
  const grain = unit(span(piece.grainline));
  return norm(grain) > 0 && Math.abs(cross(grain, up)) <= 0.1 ? up : null;
}

function orderedEdges(piece: PatternPiece, numbers: readonly number[]): readonly PatternEdge[] | null {
  const n = piece.edges.length;
  if (!numbers.length || numbers.length >= n || new Set(numbers).size !== numbers.length ||
    numbers.some(i => !Number.isInteger(i) || i < 1 || i > n)) return null;
  const selected = new Set(numbers.map(i => i - 1));
  const starts = [...selected].filter(i => !selected.has((i + n - 1) % n));
  if (starts.length !== 1) return null;
  return [...selected].map((_, i) => piece.edges[(starts[0]! + i) % n]!);
}

function join(edges: readonly PatternEdge[]): Point[] {
  return edges.flatMap((edge, i) => i ? edge.points.slice(1) : edge.points);
}

function adjacent(piece: PatternPiece, edges: readonly PatternEdge[]) {
  const n = piece.edges.length;
  const before = piece.edges[(piece.edges.indexOf(edges[0]!) + n - 1) % n]!;
  const after = piece.edges[(piece.edges.indexOf(last(edges)) + 1) % n]!;
  return { before: [...before.points].reverse(), after: after.points };
}

function isSide(points: readonly Point[], up: Point, height: number) {
  // A side seam leads well below the cap/armhole; it may be waisted or curved.
  const delta = scale(span(points), -1);
  return dot(delta, up) > height * 0.25 && dot(delta, up) > Math.abs(cross(up, delta));
}

function isShoulder(points: readonly Point[], up: Point) {
  const delta = span(points);
  return Math.abs(dot(delta, up)) < Math.abs(cross(up, delta)) && norm(delta) >= 0.95 * length(points);
}

/** Shoulders fall towards the armhole. A neck has the same shape but starts at the high end. */
const startsAtLowEnd = (shoulder: readonly Point[], up: Point): boolean => dot(span(shoulder), up) > 0;

function shape(piece: PatternPiece, edges: readonly PatternEdge[], part: Part, allowStraightPanel = false): ArmholeShape | null {
  const up = axis(piece);
  if (!up || edges.some(e => e.role !== 'other' && !e.role.endsWith('-armhole'))) return null;
  const curve = join(edges);
  if (!(part === 'panel' && allowStraightPanel) && (curve.length < 3 || norm(span(curve)) >= 0.999 * length(curve))) return null;
  const levels = piece.outline.map(p => dot(p, up));
  const hem = Math.min(...levels), height = Math.max(...levels) - hem;
  const start = dot(curve[0]!, up), end = dot(last(curve), up);
  if (Math.min(start, end) < hem + 0.45 * height) return null;
  const { before, after } = adjacent(piece, edges);
  const leftSide = isSide(before, up, height), rightSide = isSide(after, up, height);
  if (part !== 'body') {
    if (!leftSide || !rightSide) return null;
    if (part === 'sleeve' && Math.max(...curve.map(p => dot(p, up))) <= Math.max(start, end) + 0.01 * height) return null;
    return { piece, up, curve, edges, sides: [before, after], panel: true };
  }
  if (leftSide === rightSide) return null;
  const oriented = leftSide ? [...curve].reverse() : curve;
  const shoulder = leftSide ? after : before;
  if (!isShoulder(shoulder, up) || !startsAtLowEnd(shoulder, up) || dot(sub(oriented[0]!, last(oriented)), up) < height * 0.01) return null;
  // The curve must start at the outer end of the shoulder, at least as far from the centre as its neck end.
  const across = cross(up, span(shoulder));
  if (across * cross(up, sub(last(oriented), last(shoulder))) > 0) return null;
  return { piece, up, curve: oriented, edges, sides: [leftSide ? before : after], panel: false };
}

export function safePiece(doc: DxfDocument, pattern: Pattern, piece: PatternPiece) {
  const block = blockFor(doc, pattern, piece.id);
  return !!block && !block.paths.some(p => p.layer === 14) && isSimple(piece.outline);
}


/** The armhole must turn back outwards by this much. A panel seam may start further in than the shoulder ends. */
const MIN_HOLLOW = 0.5;

/** Some files draw the armhole and waisted side as one tangent-continuous outline edge. */
function mergedArmhole(piece: PatternPiece, edge: PatternEdge): ArmholeShape | null {
  const up = axis(piece);
  if (!up || edge.role !== 'other' || edge.points.length < 5) return null;
  const { before, after } = adjacent(piece, [edge]);
  const levels = piece.outline.map(p => dot(p, up));
  const bottom = Math.min(...levels), height = Math.max(...levels) - bottom;
  const forward = dot(edge.points[0]!, up) > dot(last(edge.points), up);
  const points = forward ? edge.points : [...edge.points].reverse();
  const shoulder = forward ? before : after;
  if (!isShoulder(shoulder, up) || !startsAtLowEnd(shoulder, up) || dot(points[0]!, up) < bottom + 0.7 * height ||
    dot(last(points), up) > bottom + 0.2 * height) return null;
  const outward = -Math.sign(cross(up, span(shoulder)));
  const offsets = points.map(p => outward * cross(up, sub(p, points[0]!)));
  const candidates = points.slice(2, -1).flatMap((p, i) => {
    const j = i + 2, level = dot(p, up);
    if (level < bottom + 0.45 * height || dot(sub(points[0]!, p), up) < height * 0.08 ||
      offsets[j]! <= offsets[j - 1]! || offsets[j]! < offsets[j + 1]! || Math.min(...offsets.slice(0, j)) >= Math.min(0, offsets[j]!) - MIN_HOLLOW) return [];
    const curve = points.slice(0, j + 1), side = points.slice(j);
    return norm(span(curve)) < 0.999 * length(curve) && isSide(side, up, height) ? [{ curve, side }] : [];
  });
  if (candidates.length !== 1) return null;
  const { curve, side } = candidates[0]!;
  return { piece, up, curve, sides: [side], edges: [edge], panel: false };
}

function bodyCandidate(piece: PatternPiece, edges: readonly PatternEdge[]) {
  return shape(piece, edges, 'body') ?? (edges.length === 1 ? mergedArmhole(piece, edges[0]!) : null);
}

function strongerBody(candidate: ArmholeShape) {
  return candidate.piece.edges.filter(edge => !candidate.edges.includes(edge)).some(edge => {
    const other = bodyCandidate(candidate.piece, [edge]);
    return other && length(other.curve) > 1.3 * length(candidate.curve) && depthOf(other) > 1.3 * depthOf(candidate);
  });
}

function detected(piece: PatternPiece, part: Part, allowStraightPanel = false): ArmholeShape | null {
  const marked = piece.edges.filter(e => e.role === 'front-armhole' || e.role === 'back-armhole');
  const groups = part === 'sleeve' ? piece.edges.flatMap((_, start) =>
    Array.from({ length: Math.max(0, piece.edges.length - 2) }, (_, count) =>
      Array.from({ length: count + 1 }, (_, i) => piece.edges[(start + i) % piece.edges.length]!))) :
    (marked.length && part === 'body' ? marked : piece.edges).map(edge => [edge]);
  const candidates = groups.flatMap(edges => (part === 'body' ? bodyCandidate(piece, edges) : shape(piece, edges, part, allowStraightPanel)) ?? []);
  const viable = part === 'body' && !marked.length ? candidates.filter(candidate => !strongerBody(candidate)) : candidates;
  return viable.length === 1 ? viable[0]! : null;
}

function specified(pattern: Pattern, doc: DxfDocument, refs: readonly NamedPatternLines[], sleeve: boolean): ArmholeShape[] | null {
  if (!Array.isArray(refs) || !refs.length || refs.some(r => !r || typeof r.pieceName !== 'string' || !Array.isArray(r.lineNumbers)) ||
    new Set(refs.map(r => r.pieceName)).size !== refs.length) return null;
  const results: ArmholeShape[] = [];
  for (const ref of refs) {
    const matches = pattern.pieces.filter(p => p.name === ref.pieceName);
    const piece = matches[0];
    if (matches.length !== 1 || !piece || !safePiece(doc, pattern, piece) || piece.role === 'collar' || isAuxiliary(piece)) return null;
    if ((!sleeve && isSleeve(piece)) || (sleeve && isBody(piece))) return null;
    const edges = orderedEdges(piece, ref.lineNumbers);
    if (!edges) return null;
    const candidate = sleeve ? shape(piece, edges, 'sleeve') : isPanel(piece) ? shape(piece, edges, 'panel') :
      bodyCandidate(piece, edges) ?? (!isBody(piece) ? shape(piece, edges, 'panel') : null);
    if (!candidate) return null;
    if (!sleeve && !candidate.panel) {
      const marked = piece.edges.filter(e => e.role.endsWith('-armhole'));
      if (marked.length ? marked.some(e => !edges.includes(e)) : strongerBody(candidate)) return null;
    }
    results.push(candidate);
  }
  return results;
}

export function bodyArmholes(pattern: Pattern, doc: DxfDocument, a: ArmholeAdjustment): ArmholeShape[] | null {
  const required = pattern.pieces.filter(isBody);
  const shapes = a.armholes ? specified(pattern, doc, a.armholes, false) : required.flatMap(piece =>
    safePiece(doc, pattern, piece) ? detected(piece, isPanel(piece) ? 'panel' : 'body') ?? [] : []);
  if (!shapes || shapes.filter(s => !s.panel).length < 2 || required.some(p => !shapes.some(s => s.piece.id === p.id))) return null;
  return shapes;
}

/** A short sleeve has too little side seam for `detected`, but its cap can still be read from the whole outline. */
function readCap(piece: PatternPiece): ArmholeShape | null {
  const up = axis(piece), seams = readSeams(piece), cap = seams?.cap;
  if (!up || !cap || seams.sides.length !== 2) return null;
  const sides = [cap.points[0]!, last(cap.points)].map((underarm) => {
    const side = seams.sides.find(({ points }) => points[0] === underarm || last(points) === underarm);
    return side && (side.points[0] === underarm ? side.points : [...side.points].reverse());
  });
  if (!sides[0] || !sides[1]) return null;
  return { piece, up, curve: cap.points, edges: piece.edges.filter(({ id }) => cap.edgeIds.includes(id)), sides: [sides[0], sides[1]], panel: true };
}

export function sleeveCaps(pattern: Pattern, doc: DxfDocument, a: ArmholeAdjustment): ArmholeShape[] | null {
  const required = pattern.pieces.filter(isSleeve);
  const shapes = a.sleeveCaps ? specified(pattern, doc, a.sleeveCaps, true) : required.flatMap(piece =>
    safePiece(doc, pattern, piece) ? detected(piece, 'sleeve') ?? readCap(piece) ?? [] : []);
  if (!shapes?.length || required.some(p => !shapes.some(s => s.piece.id === p.id))) return null;
  return shapes;
}

/** Why no armhole can be changed, in Korean. */
export function armholeProblem(pattern: Pattern, doc: DxfDocument): string | null {
  const bodies = pattern.pieces.filter(({ kind, role }) => [kind, role].some(is => is === 'front' || is === 'back'));
  if (!bodies.length) return pattern.pieces.some(({ kind }) => kind === 'lower' || kind === 'skirt') ? '하의에는 암홀이 없습니다.'
    : '이름이나 분류로 앞판과 뒤판을 찾을 수 없습니다. 어느 조각의 어느 선이 암홀인지 알려 주세요.';
  for (const piece of bodies) {
    if (blockFor(doc, pattern, piece.id)?.paths.some(({ layer }) => layer === 14)) return `‘${piece.name}’에 완성선이 따로 있어 수정할 수 없습니다. 시접을 다시 그려야 합니다.`;
    if (!isSimple(piece.outline)) return `‘${piece.name}’의 외곽선이 스스로 겹쳐 수정할 수 없습니다. 원본 CAD에서 확인해 주세요.`;
    const seams = readSeams(piece);
    if (seams?.part === 'body' && !seams.shoulders.length) return `‘${piece.name}’는 어깨선이 없는 래글런 몸판입니다. 소매의 절개선도 함께 바꿔야 해서 아직 수정할 수 없습니다.`;
  }
  return null;
}

export const depthOf = (shape: ArmholeShape) => dot(sub(shape.curve[0]!, last(shape.curve)), shape.up);


export function widthBodyShape(piece: PatternPiece, specified = false): ArmholeShape | null {
  if (isBody(piece)) return detected(piece, isPanel(piece) ? 'panel' : 'body', true);
  if (!specified || piece.role === 'collar' || isAuxiliary(piece) || isSleeve(piece)) return null;
  // Straps and bindings are straight all round, so without a telling name a panel needs a curved armhole.
  return detected(piece, 'body') ?? detected(piece, 'panel');
}

export function widthSleeveShape(piece: PatternPiece): boolean {
  return isSleeve(piece) || (piece.role !== 'collar' && !isBody(piece) && !isAuxiliary(piece) && detected(piece, 'sleeve') !== null);
}
