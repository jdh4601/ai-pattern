import type { Pattern, PatternPiece, Point, SeamPair, SeamPart } from '../../shared/pattern';
import { add, distance, dot, length, scale, sub } from '../geometry';

/** A notch may lie this far beside its seam. */
const BESIDE = 2;
/** Marks closer than this to the end of a seam only repeat the end. */
const AT_END = 3;
/** Notches that belong together are about as far along their seams. */
const APART_MM = 8, APART_SHARE = 0.03;
/** Directions of a cap that differ less than this cannot be told apart. */
const CLEAR = 1;

/** One notch of a part, or the joint after that part when `notch` is null. */
interface Mark { part: number; notch: number | null; at: number }
interface Match { a: Mark; b: Mark }

const pieceOf = (pattern: Pattern, { pieceId }: SeamPart): PatternPiece | undefined => pattern.pieces.find(({ id }) => id === pieceId);

/** Distance along the line to the place next to `p`, or null when the line is not there. */
function along(line: readonly Point[], p: Point): number | null {
  let walked = 0, best: { gap: number; at: number } | null = null;
  for (let i = 1; i < line.length; i += 1) {
    const a = line[i - 1]!, step = sub(line[i]!, a), size = dot(step, step);
    const t = size > 0 ? Math.min(1, Math.max(0, dot(sub(p, a), step) / size)) : 0;
    const gap = distance(p, add(a, scale(step, t)));
    if (gap <= BESIDE && (!best || gap < best.gap)) best = { gap, at: walked + t * Math.sqrt(size) };
    walked += Math.sqrt(size);
  }
  return best?.at ?? null;
}

const startOf = (parts: readonly SeamPart[], index: number) => parts.slice(0, index).reduce((sum, { points }) => sum + length(points), 0);

function marksOf(pattern: Pattern, parts: readonly SeamPart[]): Mark[] {
  const notches = parts.flatMap((part, i) => (pieceOf(pattern, part)?.notches ?? []).flatMap((p, notch) => {
    const at = along(part.points, p);
    return at === null || at < AT_END || at > length(part.points) - AT_END ? [] : [{ part: i, notch, at: startOf(parts, i) + at }];
  }));
  const joints = parts.slice(1).map((_, i) => ({ part: i, notch: null, at: startOf(parts, i + 1) }));
  return [...notches, ...joints].sort((x, y) => x.at - y.at).filter(({ at }, i, all) => !i || at - all[i - 1]!.at > 0.5);
}

const nearest = (marks: readonly Mark[], at: number) => marks.reduce<Mark | null>((best, mark) => (!best || Math.abs(mark.at - at) < Math.abs(best.at - at) ? mark : best), null);

function matches(a: readonly Mark[], b: readonly Mark[], total: number): Match[] {
  const reach = Math.max(APART_MM, APART_SHARE * total);
  return a.flatMap((mark) => {
    const other = nearest(b, mark.at);
    return other && nearest(a, other.at) === mark && Math.abs(other.at - mark.at) <= reach ? [{ a: mark, b: other }] : [];
  });
}

const errorOf = (found: readonly Match[]) => found.reduce((sum, { a, b }) => sum + Math.abs(a.at - b.at), 0);
const backwards = (parts: readonly SeamPart[]): SeamPart[] => [...parts].reverse().map((part) => ({ ...part, points: [...part.points].reverse() }));

export interface Walk { pair: SeamPair; matches: readonly Match[] }

/** The notches that meet when the seam is sewn. A cap is walked from the underarm of the front, whichever end that is. */
export function walk(pattern: Pattern, pair: SeamPair): Walk {
  if (pair.kind === 'neck-collar') return { pair, matches: [] };
  const total = startOf(pair.a, pair.a.length);
  const marks = marksOf(pattern, pair.a);
  const forward = { pair, matches: matches(marks, marksOf(pattern, pair.b), total) };
  if (pair.a.length === 1) return forward;
  const turned = { ...pair, b: backwards(pair.b) };
  const backward = { pair: turned, matches: matches(marks, marksOf(pattern, turned.b), total) };
  const gain = backward.matches.length - forward.matches.length;
  if (gain !== 0) return gain > 0 ? backward : forward;
  const better = errorOf(forward.matches) - errorOf(backward.matches);
  if (Math.abs(better) <= CLEAR) return { pair, matches: [] };
  return better > 0 ? backward : forward;
}

function placeOf(pattern: Pattern, parts: readonly SeamPart[], mark: Mark): number | null {
  if (mark.notch === null) return startOf(parts, mark.part + 1);
  const part = parts[mark.part]!, notch = pieceOf(pattern, part)?.notches[mark.notch];
  const at = notch ? along(part.points, notch) : null;
  return at === null ? null : startOf(parts, mark.part) + at;
}

/** Lengths between the matching notches, or null when a notch has left its seam. */
export function sectionsOf(pattern: Pattern, { pair, matches: found }: Walk): readonly (readonly [a: number, b: number])[] | null {
  if (!found.length) return [];
  const places = found.map(({ a, b }) => [placeOf(pattern, pair.a, a), placeOf(pattern, pair.b, b)] as const);
  if (places.some(([a, b]) => a === null || b === null)) return null;
  const stops = [[0, 0], ...places as (readonly [number, number])[], [startOf(pair.a, pair.a.length), startOf(pair.b, pair.b.length)]] as const;
  return stops.slice(1).map(([a, b], i) => [a - stops[i]![0], b - stops[i]![1]] as const);
}

/** The same lines after a change, which moves points but neither adds nor removes any. */
export function followed(before: Pattern, after: Pattern, pair: SeamPair): SeamPair | null {
  const follow = (part: SeamPart): SeamPart | null => {
    const old = pieceOf(before, part), next = pieceOf(after, part);
    if (!old || !next) return null;
    const lines = [[old.outline, next.outline] as const, ...old.edges.flatMap((edge) => {
      const same = next.edges.find(({ id }) => id === edge.id);
      return same ? [[edge.points, same.points] as const] : [];
    })];
    const source = lines.find(([from, to]) => from.length === to.length && part.points.every((p) => from.includes(p)));
    return source ? { ...part, points: part.points.map((p) => source[1][source[0].indexOf(p)]!) } : null;
  };
  const a = pair.a.map(follow), b = pair.b.map(follow);
  const isKept = (part: SeamPart | null): part is SeamPart => part !== null;
  return a.every(isKept) && b.every(isKept) ? { ...pair, a, b } : null;
}

/** Notches on either side that meet no other one. A joint between two parts is no notch. */
export function unmatchedOf(pattern: Pattern, { pair, matches: found }: Walk): { a: number; b: number } {
  if (pair.kind === 'neck-collar') return { a: 0, b: 0 };
  const count = (parts: readonly SeamPart[], side: 'a' | 'b') => marksOf(pattern, parts)
    .filter((mark) => mark.notch !== null && !found.some((match) => match[side].part === mark.part && match[side].notch === mark.notch)).length;
  return { a: count(pair.a, 'a'), b: count(pair.b, 'b') };
}
