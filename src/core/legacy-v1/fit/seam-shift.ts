import type { Pattern, PatternPiece, Point, SeamPair, SeamPart } from '../../../shared/pattern';
import type { DxfDocument } from '../../dxf/document';
import { projectedShift } from '../armhole-warp';
import { add, distance, dot, last, length, scale, sub, unit } from '../../geometry';
import { upDirection } from '../../neck';
import type { SeamShape } from '../seams/shape';
import { alongLine, ATTACHED, gapTo, movePiece, NOWHERE, pointAt } from '../../fit/field';

/** Lines this far from the shoulder are its stitching or facing. */
export const NEAR_SHOULDER = 40;
const SHARE = 0.1;
export const AT_NOTCH = 1;

/** One shoulder of one body. Every line starts at the shoulder. */
interface Corner { shape: SeamShape; shoulder: readonly Point[]; armhole: readonly Point[]; neck: readonly Point[]; along: Point; inward: Point }

function cornerOf(shapes: readonly SeamShape[], part: SeamPart): Corner | null {
  const shape = shapes.find(({ piece }) => piece.id === part.pieceId), tip = part.points[0]!;
  const index = shape?.shoulders.findIndex(({ points }) => points[0] === tip) ?? -1;
  if (!shape?.neck || index < 0) return null;
  const neckPoint = last(part.points), along = unit(sub(tip, neckPoint)), side = { x: -along.y, y: along.x };
  const neck = shape.neck.points[0] === neckPoint ? shape.neck.points : [...shape.neck.points].reverse();
  if (neck[0] !== neckPoint) return null;
  return { shape, shoulder: part.points, armhole: [...shape.armholes[index]!.points].reverse(), neck, along,
    inward: scale(side, dot(side, upDirection(shape.piece)) > 0 ? -1 : 1) };
}

type Moves = Map<Point, Point>;

/** Points of the strip slide along the line that stays, so that its shape and the number of points are kept. */
function cut(line: readonly Point[], mm: number): Moves {
  const places = line.map((_, i) => length(line.slice(0, i + 1)));
  const first = places.findIndex((at) => at > mm);
  return new Map(line.slice(0, first).map((p, i) => [p, pointAt(line, mm + (places[first]! - mm) * i / first)]));
}

/** The place of a point of the donor beside the other shoulder. Both ends keep their own origin, so the ease stays. */
function carried(from: Corner, to: Corner, old: Point, now: Point, origin: Point): Point {
  const by = sub(now, old);
  return add(origin, add(scale(to.along, dot(by, from.along)), scale(to.inward, -dot(by, from.inward))));
}

/** Adds a new end to the line. The drawing keeps its number of points, so the one that shapes the curve least is left out. */
function extend(line: readonly Point[], end: Point): Moves {
  const drawn = [end, ...line];
  const bend = drawn.slice(1, -1).map((p, i) => gapTo([drawn[i]!, drawn[i + 2]!], p));
  const spare = 1 + bend.indexOf(Math.min(...bend));
  const kept = drawn.filter((_, i) => i !== spare);
  return new Map(line.slice(0, spare).map((p, i) => [p, kept[i]!]));
}

function straighten(shoulder: readonly Point[], moves: Moves): void {
  const start = moves.get(shoulder[0]!)!, end = moves.get(last(shoulder))!, total = length(shoulder);
  shoulder.slice(1, -1).forEach((p, i) => moves.set(p, add(start, scale(sub(end, start), length(shoulder.slice(0, i + 2)) / total))));
}

function problemOf({ shape: { piece }, shoulder, armhole, neck }: Corner, mm: number): string | null {
  const name = `‘${piece.name}’ 조각`;
  if (mm > SHARE * Math.min(length(armhole), length(neck))) return `${name}: 목선이나 암홀이 짧아 이만큼 옮길 수 없습니다. 조정량을 줄여 주세요.`;
  const isInStrip = (p: Point) => [armhole, neck].some((line) => { const at = alongLine(line, p, 2); return at !== null && at < mm + 1; });
  const isOnSeam = (p: Point) => gapTo(shoulder, p) < 2;
  return piece.notches.some((p) => isOnSeam(p) || isInStrip(p)) ? `${name}: 어깨선 가까이에 노치가 있어 자동으로 옮길 수 없습니다.` : null;
}

/** Stitching beside the shoulder follows the seam. A line that starts at a notch marks a place of the body and stays. */
function movedLine({ shape: { piece }, shoulder, armhole, neck, inward }: Corner, mm: number, line: readonly Point[]): readonly Point[] | null {
  const ends = [line[0]!, last(line)];
  const isBeside = line.length > 1 && line.every((p) => { const d = dot(sub(p, shoulder[0]!), inward); return d > -1 && d <= NEAR_SHOULDER; });
  if (!isBeside || !ends.every((p) => gapTo(piece.outline, p) <= ATTACHED)) return null;
  if (ends.some((p) => piece.notches.some((notch) => distance(p, notch) <= AT_NOTCH))) return null;
  const shift = (p: Point): Point => {
    const path = [armhole, neck].map((points) => ({ points, at: alongLine(points, p, ATTACHED) })).find(({ at }) => at !== null);
    if (!path) return scale(inward, mm);
    const at = path.at! + mm; // the search above skips the lines without a place
    const start = pointAt(path.points, path.at!);
    // Beyond the old corner the new line goes on in the same direction.
    const target = at >= 0 ? pointAt(path.points, at) : add(path.points[0]!, scale(unit(sub(path.points[0]!, path.points[1]!)), -at));
    return sub(target, start);
  };
  const [a, b] = [shift(ends[0]!), shift(ends[1]!)], total = length(line);
  return line.map((p, i) => { const t = length(line.slice(0, i + 1)) / total; return add(p, add(scale(a, 1 - t), scale(b, t))); });
}

interface Change { corner: Corner; moves: Moves; /** Positive on the body that loses the strip. */ inwards: number }

function apply(doc: DxfDocument, pattern: Pattern, changes: readonly Change[]): DxfDocument {
  const piece: PatternPiece = changes[0]!.corner.shape.piece;
  const moved = piece.outline.map((p) => changes.reduce((found, { moves }) => moves.get(p) ?? found, p));
  const shift = projectedShift(piece.outline, moved);
  return movePiece(doc, pattern, piece, {
    outline: (p, radius) => sub(shift(p, radius), p), notch: () => NOWHERE,
    line: (points) => changes.reduce<readonly Point[] | null>((found, { corner, inwards }) => found ?? movedLine(corner, inwards, points), null),
  });
}

/** Moves a strip of `mm` from the front to the back, or the other way when negative. The text is the reason why not. */
export function shiftSeam(doc: DxfDocument, pattern: Pattern, shapes: readonly SeamShape[], pairs: readonly SeamPair[], mm: number): DxfDocument | string {
  const changes: Change[] = [];
  for (const { a, b } of pairs) {
    const front = cornerOf(shapes, a[0]!), back = cornerOf(shapes, b[0]!);
    if (!front || !back) return '목선, 어깨선, 암홀이 이어진 곳을 구분할 수 없습니다.';
    const [from, to] = mm > 0 ? [front, back] : [back, front], size = Math.abs(mm);
    const problem = problemOf(from, size) ?? problemOf(to, 0);
    if (problem) return problem;
    const taken: Moves = new Map([...cut(from.armhole, size), ...cut(from.neck, size)]);
    straighten(from.shoulder, taken);
    const [tip, neckPoint] = [from.shoulder[0]!, last(from.shoulder)], [toTip, toNeck] = [to.shoulder[0]!, last(to.shoulder)];
    const given: Moves = new Map([...extend(to.armhole, carried(from, to, tip, taken.get(tip)!, toTip)),
      ...extend(to.neck, carried(from, to, neckPoint, taken.get(neckPoint)!, toNeck))]);
    straighten(to.shoulder, given);
    changes.push({ corner: from, moves: taken, inwards: size }, { corner: to, moves: given, inwards: -size });
  }
  const ids = [...new Set(changes.map(({ corner }) => corner.shape.piece.id))];
  return ids.reduce((current, id) => apply(current, pattern, changes.filter(({ corner }) => corner.shape.piece.id === id)), doc);
}
