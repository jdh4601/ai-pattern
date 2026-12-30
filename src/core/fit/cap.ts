import type { Pattern, PatternPiece, PatternSession, Point, SeamPair } from '../../shared/pattern';
import { movePoints, type DxfDocument } from '../dxf/document';
import { add, blockFor, cross, distance, dot, factorFor, last, length, notchLayers, scale, sub } from '../geometry';
import { upDirection } from '../neck';
import { followed, sectionsOf, walk } from '../seams/walk';
import { applyField, smooth, type Field } from './field';

/** A cap may become higher or lower by this share. */
const MAX_SHARE = 0.15;
const SAME_PLACE = 0.5;

/** Raises the top of the cap. The underarms, the lower part of the cap and everything below stay. */
export function capField(piece: PatternPiece, cap: readonly Point[], amount: number): Field {
  const up = upDirection(piece), start = cap[0]!, width = cross(up, sub(last(cap), start));
  const above = (p: Point) => dot(sub(p, start), up) - cross(up, sub(p, start)) / width * dot(sub(last(cap), start), up);
  const height = Math.max(...cap.map(above));
  return (p) => scale(up, amount * smooth(above(p) / height));
}

export function capHeightOf(piece: PatternPiece, cap: readonly Point[]): number {
  const up = upDirection(piece), start = cap[0]!, width = cross(up, sub(last(cap), start));
  return Math.max(...cap.map((p) => dot(sub(p, start), up) - cross(up, sub(p, start)) / width * dot(sub(last(cap), start), up)));
}

/** The height that makes the cap this much longer, measured on the drawn points. */
function amountFor(piece: PatternPiece, cap: readonly Point[], change: number): number | null {
  const limit = MAX_SHARE * capHeightOf(piece, cap), sign = Math.sign(change);
  const changeAt = (amount: number) => {
    const field = capField(piece, cap, amount);
    return length(cap.map((p) => add(p, field(p)))) - length(cap);
  };
  if (sign * changeAt(sign * limit) < Math.abs(change)) return null;
  let low = 0, high = limit;
  for (let i = 0; i < 40; i += 1) {
    const middle = (low + high) / 2;
    if (sign * changeAt(sign * middle) < Math.abs(change)) low = middle; else high = middle;
  }
  return sign * high;
}

const total = (pair: SeamPair) => pair.a.reduce((sum, { points }) => sum + length(points), 0);

/** Lengthens or shortens every cap as much as its armhole, so that the ease stays. Null when a cap cannot follow. */
export function fitCaps(doc: DxfDocument, before: Pattern, changed: Pattern, pairs: readonly SeamPair[]): DxfDocument | null {
  const done = new Set<string>();
  let current = doc;
  for (const pair of pairs) {
    const next = followed(before, changed, pair), part = pair.b[0]!;
    if (!next) return null;
    const change = total(next) - total(pair);
    if (done.has(part.pieceId) || Math.abs(change) < 0.01) continue;
    const piece = before.pieces.find(({ id }) => id === part.pieceId)!; // the pair was found in this pattern
    const amount = amountFor(piece, part.points, change);
    if (amount === null) return null;
    current = applyField(current, before, piece, capField(piece, part.points, amount));
    done.add(part.pieceId);
  }
  return current;
}

function pointAt(line: readonly Point[], at: number): Point {
  let left = at;
  for (let i = 1; i < line.length; i += 1) {
    const size = distance(line[i - 1]!, line[i]!);
    if (left <= size) return add(line[i - 1]!, scale(sub(line[i]!, line[i - 1]!), size ? left / size : 0));
    left -= size;
  }
  return last(line);
}

const sums = (sections: readonly (readonly [a: number, b: number])[], side: 0 | 1) =>
  sections.map((_, i) => sections.slice(0, i + 1).reduce((sum, section) => sum + section[side], 0));

/** Moves every matching notch of the caps as far along the seam as its partner on the armhole has moved. */
export function moveCapNotches(doc: DxfDocument, before: PatternSession, changed: Pattern, pairs: readonly SeamPair[]): DxfDocument {
  const isMark = new Set<number>(notchLayers), factor = factorFor(changed.units), done = new Set<string>();
  return pairs.reduce((current, pair) => {
    const walked = walk(before.pattern, pair), next = followed(before.pattern, changed, walked.pair);
    const old = sectionsOf(before.pattern, walked), now = next && sectionsOf(changed, { ...walked, pair: next });
    const line = next?.b[0], piece = changed.pieces.find(({ id }) => id === line?.pieceId);
    if (!line || !piece || !old || !now || done.has(piece.id)) return current;
    done.add(piece.id);
    const armBefore = sums(old, 0), armAfter = sums(now, 0), capBefore = sums(old, 1);
    const moves = walked.matches.flatMap(({ b }, i) => {
      const mark = b.notch === null ? undefined : piece.notches[b.notch];
      return mark ? [{ mark, by: sub(pointAt(line.points, capBefore[i]! + armAfter[i]! - armBefore[i]!), mark) }] : [];
    });
    return movePoints(current, blockFor(current, changed, piece.id)!, (p, path) => {
      const move = isMark.has(path.layer) && moves.find(({ mark }) => distance(scale(path.points[0]!, factor), mark) <= SAME_PLACE);
      return move ? add(p, scale(move.by, 1 / factor)) : p;
    }, changed.units === 'inch' ? 5 : 4);
  }, doc);
}
