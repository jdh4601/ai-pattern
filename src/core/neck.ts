import type {
  EdgeRole, Measurements, OpenOptions, Pattern, PatternEdge, PatternError, PatternPiece, Point,
} from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import { cross, distance, dot, last, length, norm, scale, span, sub, unit } from './geometry';

const only = <T>(items: T[]) => items.length === 1 ? items[0] : undefined;
const touches = (path: readonly Point[], p: Point) =>
  distance(path[0]!, p) < 0.001 || distance(last(path), p) < 0.001;
const from = (path: readonly Point[], p: Point) =>
  distance(path[0]!, p) < 0.001 ? path : [...path].reverse();

function bodyRoles(piece: PatternPiece, fold: Point[]) {
  const { edges, role } = piece;
  const roles = new Map<string, EdgeRole>();
  if (edges.length < 5 || (role !== 'front' && role !== 'back')) return roles;
  const index = edges.findIndex(e => touches(e.points, fold[0]!) && touches(e.points, last(fold)));
  if (index < 0) return roles;
  const at = (i: number) => edges[(index + i + edges.length) % edges.length]!;
  // At the neck end, the curve rises from the fold towards the shoulder.
  const direction = only([1, -1].filter(sign => {
    const up = scale(unit(span(fold)), sign * (distance(fold[0]!, at(0).points[0]!) < 0.001 ? 1 : -1));
    const neck = scale(span(at(sign).points), sign);
    const shoulder = scale(span(at(2 * sign).points), sign);
    return dot(neck, up) > 0 && cross(up, neck) * cross(up, shoulder) > 0;
  }));
  if (direction) {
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
  return { piece, neck, shoulder, armhole, up, width, depth };
}

export type Body = NonNullable<ReturnType<typeof body>>;
export interface Garment {
  front: Body;
  back: Body;
  collar: PatternPiece;
  attach: readonly Point[];
}

export function garmentOf(pattern: Pattern): Result<Garment, PatternError> {
  const find = (role: string) => only(pattern.pieces.filter(piece => piece.role === role));
  const fr = find('front'), bk = find('back'), collar = find('collar');
  if (!fr || !bk || !collar) {
    return err({ code: 'pieces-unidentified', message: '앞판, 뒤판, 카라를 하나씩 지정해 주세요.' });
  }
  const front = body(fr), back = body(bk);
  const attach = only(collar.edges.filter(e => e.role === 'collar-attach'))?.points;
  if (!front || !back || !attach) {
    return err({ code: 'edges-unidentified', message: '골선을 확인하고 목선, 어깨선, 암홀, 카라 달림선을 지정해 주세요.' });
  }
  return ok({ front, back, collar, attach });
}

export function measureGarment(pattern: Pattern): Result<Measurements, PatternError> {
  const garment = garmentOf(pattern);
  if (!garment.ok) return garment;
  const { front, back, attach } = garment.value;
  const frontNeckHalf = length(front.neck), backNeckHalf = length(back.neck);
  return ok({
    frontNeckHalf, backNeckHalf, neckTotal: 2 * (frontNeckHalf + backNeckHalf),
    collarLength: length(attach), frontNeckDepth: front.depth,
    frontNeckWidth: front.width, backNeckWidth: back.width,
    frontShoulder: length(front.shoulder), backShoulder: length(back.shoulder),
    armholeTotal: length(front.armhole) + length(back.armhole),
  });
}

export function upDirection(piece: PatternPiece): Point {
  const attach = piece.edges.find(e => e.role === 'collar-attach');
  if (attach && norm(span(attach.points)) > 0) {
    const axis = unit(span(attach.points));
    const normal = { x: -axis.y, y: axis.x };
    const side = piece.outline.reduce((s, p) => s + dot(sub(p, attach.points[0]!), normal), 0);
    return side > 0 ? scale(normal, -1) : normal;
  }
  return body(piece)?.up ?? { x: 0, y: 1 };
}
