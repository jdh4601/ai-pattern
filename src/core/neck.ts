import type {
  EdgeRole, Measurements, OpenOptions, Pattern, PatternEdge, PatternError, PatternPiece, Point,
} from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import type { DxfDocument } from './dxf/document';
import {
  blockFor, cross, distance, dot, factorFor, joinTolerance, last, length, norm, paths, scale, span, sub, unit,
} from './geometry';

const only = <T>(items: T[]) => items.length === 1 ? items[0] : undefined;
const touches = (path: readonly Point[], p: Point) =>
  distance(path[0]!, p) <= joinTolerance || distance(last(path), p) <= joinTolerance;
const from = (path: readonly Point[], p: Point) =>
  distance(path[0]!, p) <= joinTolerance ? path : [...path].reverse();

// A set-in sleeve needs a shoulder running mostly across the fold and
// a curved armhole. A straight side seam is not an armhole.
function setInSleeve(up: Point, shoulder: readonly Point[], armhole: readonly Point[]) {
  const delta = span(shoulder);
  return Math.abs(dot(up, delta)) < Math.abs(cross(up, delta)) &&
    norm(delta) >= 0.99 * length(shoulder) && norm(span(armhole)) < 0.999 * length(armhole);
}

function bodyRoles(piece: PatternPiece, fold: Point[]) {
  const { edges, role } = piece;
  const roles = new Map<string, EdgeRole>();
  if (edges.length < 5 || (role !== 'front' && role !== 'back')) return roles;
  const index = edges.findIndex(e => touches(e.points, fold[0]!) && touches(e.points, last(fold)));
  if (index < 0) return roles;
  const at = (i: number) => edges[(index + i + edges.length) % edges.length]!;
  // At the neck end, the curve rises from the fold towards the shoulder.
  const direction = only([1, -1].filter(sign => {
    const up = scale(unit(span(fold)), sign * (distance(fold[0]!, at(0).points[0]!) <= joinTolerance ? 1 : -1));
    const neck = scale(span(at(sign).points), sign);
    const shoulder = scale(span(at(2 * sign).points), sign);
    return dot(neck, up) > 0 && cross(up, neck) * cross(up, shoulder) > 0;
  }));
  if (direction && setInSleeve(unit(span(fold)), at(direction * 2).points, at(direction * 3).points)) {
    roles.set(at(direction).id, `${role}-neck`);
    roles.set(at(direction * 2).id, `${role}-shoulder`);
    roles.set(at(direction * 3).id, `${role}-armhole`);
  }
  return roles;
}

export function recognize(piece: PatternPiece, folds: Point[][], options: OpenOptions): PatternPiece {
  const fold = only(folds);
  const roles = fold && fold.length >= 2 ? bodyRoles(piece, fold) : new Map<string, EdgeRole>();
  if (piece.role === 'collar') {
    const longest = Math.max(...piece.edges.map(e => length(e.points)));
    const straight = only(piece.edges.filter(({ points }) =>
      length(points) >= 0.9 * longest && length(points) <= norm(span(points)) * 1.00001));
    if (straight) roles.set(straight.id, 'collar-attach');
  }
  const override = (e: PatternEdge) => options.edgeRoles?.[piece.id + '/' + e.id];
  const assigned = new Set(piece.edges.map(override));
  const edges = piece.edges.map(edge => {
    const role = roles.get(edge.id);
    return { ...edge, role: override(edge) ?? (role && !assigned.has(role) ? role : edge.role) };
  });
  return { ...piece, edges };
}

function body(piece: PatternPiece) {
  const edge = (part: string) => only(piece.edges.filter(e => e.role === piece.role + '-' + part))?.points;
  const curve = edge('neck'), seam = edge('shoulder'), armhole = edge('armhole');
  if (!curve || !seam || !armhole) return;
  const neck = touches(seam, last(curve)) ? curve : [...curve].reverse();
  const center = neck[0]!;
  const fold = only(piece.edges.filter(e => e.points !== curve && touches(e.points, center)));
  if (!fold || !touches(seam, last(neck))) return;
  const shoulder = from(seam, last(neck));
  if (!touches(armhole, last(shoulder))) return;
  const up = unit(sub(center, last(from(fold.points, center))));
  const width = Math.abs(cross(up, span(neck)));
  const depth = dot(up, span(neck));
  return { piece, neck, shoulder, armhole, up, width, depth, fold: fold.points };
}

export type Body = NonNullable<ReturnType<typeof body>>;
export interface Garment {
  front: Body;
  back: Body;
  collar: PatternPiece;
  attach: readonly Point[];
  collarFold: Point | null;
}

function straight(line: readonly Point[]) {
  if (line.length < 2 || norm(span(line)) < 0.01) return false;
  const axis = unit(span(line));
  return line.every(p => Math.abs(cross(axis, sub(p, line[0]!))) <= 0.01);
}

function verifiedBody(b: Body) {
  const { neck, up, shoulder, armhole } = b;
  return setInSleeve(up, shoulder, armhole) && b.width > 0 && b.depth > 0 &&
    cross(up, span(neck)) * cross(up, span(shoulder)) > 0;
}

function verifiedFold(b: Body, folds: Point[][]) {
  const { neck, fold, up, shoulder, width } = b;
  if (!straight(fold)) return false;
  if (folds.length) {
    const marked = only(folds);
    return marked && straight(marked) && touches(marked, fold[0]!) && touches(marked, last(fold));
  }
  // Only a manually assigned half body can reach this branch. The centre
  // must be a long straight boundary with the whole piece on one side.
  const center = neck[0]!;
  const side = Math.sign(cross(up, span(neck)));
  const height = length(fold);
  return height > width && height > length(shoulder) &&
    b.piece.outline.every(p => side * cross(up, sub(p, center)) >= -0.01 &&
      dot(up, sub(p, center)) >= -height - 0.01);
}

/** False when no choice of neck, shoulder and armhole lines could be measured, so asking for them would be pointless. */
function canBecomeBody(piece: PatternPiece, folds: Point[][]) {
  const { edges } = piece;
  return edges.some((_, start) => [1, -1].some(sign => {
    const parts = new Map(['neck', 'shoulder', 'armhole'].map((part, i) =>
      [(start + i * sign + edges.length * 2) % edges.length, (piece.role + '-' + part) as EdgeRole]));
    const candidate = body({ ...piece, edges: edges.map((edge, i) => ({ ...edge, role: parts.get(i) ?? 'other' })) });
    return candidate !== undefined && verifiedFold(candidate, folds) === true && verifiedBody(candidate);
  }));
}

function fixedEnd(collar: PatternPiece, attach: readonly Point[], folds: Point[][]) {
  if (!folds.length) return null;
  const fold = only(folds);
  if (!fold || !straight(fold) || !norm(span(attach))) return undefined;
  const anchor = only([attach[0]!, last(attach)].filter(p => touches(fold, p)));
  if (!anchor || !collar.edges.some(e => straight(e.points) &&
    touches(e.points, fold[0]!) && touches(e.points, last(fold)))) return undefined;
  const axis = unit(span(attach));
  if (Math.abs(dot(axis, span(fold))) > 0.01) return undefined;
  return anchor;
}

export function garmentOf(pattern: Pattern, doc: DxfDocument): Result<Garment, PatternError> {
  const find = (role: string) => only(pattern.pieces.filter(piece => piece.role === role));
  const fr = find('front'), bk = find('back'), collar = find('collar');
  const hasSeam = (piece: PatternPiece) => blockFor(doc, pattern, piece.id)?.paths.some(p => p.layer === 14);
  if ([fr, bk, collar].some(piece => piece && hasSeam(piece)) || pattern.pieces.every(hasSeam)) {
    return err({ code: 'unsupported-pattern',
      message: '재봉선과 재단선이 따로 있어 시접과 노치 위치를 확인할 수 없습니다. 치수 계산과 수정을 지원하지 않습니다.' });
  }
  if (pattern.pieces.length < 3) {
    return err({ code: 'unsupported-pattern', message: '앞판, 뒤판, 카라를 지정하려면 서로 다른 조각이 세 개 이상 필요합니다.' });
  }
  if (!fr || !bk || !collar) {
    return err({ code: 'pieces-unidentified', message: '앞판, 뒤판, 카라를 하나씩 지정해 주세요.' });
  }
  const [frontBlock, backBlock, collarBlock] = [fr, bk, collar].map(piece => blockFor(doc, pattern, piece.id));
  const front = body(fr), back = body(bk);
  const attach = only(collar.edges.filter(e => e.role === 'collar-attach'))?.points;
  const factor = factorFor(pattern.units);
  const collarFold = attach && collarBlock && fixedEnd(collar, attach, paths(collarBlock, 6, factor));
  const halves = [[fr, frontBlock], [bk, backBlock]] as const;
  const shapeless = halves.find(([piece, block]) => block && !canBecomeBody(piece, paths(block, 6, factor)))?.[0];
  const unidentified = shapeless
    ? err({ code: 'unsupported-pattern',
      message: '‘' + shapeless.name + '’에서 곧은 중심선에 목선, 어깨선, 암홀이 이어진 모양을 찾을 수 없어 목둘레를 계산할 수 없습니다.' } as const)
    : err({ code: 'edges-unidentified', message: '골선을 확인하고 목선, 어깨선, 암홀, 카라 달림선을 지정해 주세요.' } as const);
  if (!front || !back || !attach || norm(span(attach)) < 0.01 || !frontBlock || !backBlock || collarFold === undefined) {
    return unidentified;
  }
  for (const [part, block] of [[front, frontBlock], [back, backBlock]] as const) {
    const folds = paths(block, 6, factor);
    if (!verifiedFold(part, folds)) {
      if (folds.length) return unidentified;
      return err({ code: 'unsupported-pattern',
        message: '‘' + part.piece.name + '’에서 골선 표시나 곧은 중심선을 확인할 수 없어 목둘레를 계산할 수 없습니다.' });
    }
    if (!verifiedBody(part)) return unidentified;
  }
  const a = length(front.shoulder), b = length(back.shoulder);
  if (Math.abs(a - b) > Math.max(a, b) * 0.1) {
    return err({ code: 'edges-unidentified', message: '앞뒤 어깨선의 길이 차이가 커서 어깨선과 암홀을 확인할 수 없습니다.' });
  }
  const ratio = length(attach) / (2 * (length(front.neck) + length(back.neck)));
  if (!collarFold && ratio >= 0.35 && ratio <= 0.65) {
    return err({ code: 'unsupported-pattern',
      message: '카라 달림선이 목둘레의 절반에 가깝지만 골선 표시가 없어 카라 전체 길이를 확인할 수 없습니다.' });
  }
  return ok({ front, back, collar, attach, collarFold });
}

export function measureGarment(pattern: Pattern, doc: DxfDocument): Result<Measurements, PatternError> {
  const garment = garmentOf(pattern, doc);
  if (!garment.ok) return garment;
  const { front, back, attach, collarFold } = garment.value;
  const frontNeckHalf = length(front.neck), backNeckHalf = length(back.neck);
  return ok({
    frontNeckHalf, backNeckHalf, neckTotal: 2 * (frontNeckHalf + backNeckHalf),
    collarLength: length(attach) * (collarFold ? 2 : 1), frontNeckDepth: front.depth,
    frontNeckWidth: front.width, backNeckWidth: back.width,
    frontShoulder: length(front.shoulder), backShoulder: length(back.shoulder),
    armholeTotal: length(front.armhole) + length(back.armhole),
  });
}

/** The direction that the collar seam, or the neck and shoulder, prove. */
export function knownUp(piece: PatternPiece): Point | null {
  const attach = piece.edges.find(e => e.role === 'collar-attach');
  if (attach && norm(span(attach.points)) > 0) {
    const axis = unit(span(attach.points));
    const normal = { x: -axis.y, y: axis.x };
    const side = piece.outline.reduce((s, p) => s + dot(sub(p, attach.points[0]!), normal), 0);
    return side > 0 ? scale(normal, -1) : normal;
  }
  return body(piece)?.up ?? null;
}

export const upDirection = (piece: PatternPiece): Point => knownUp(piece) ?? piece.up ?? { x: 0, y: 1 };
