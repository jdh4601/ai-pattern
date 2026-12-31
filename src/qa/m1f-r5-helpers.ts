/** Measures from the saved DXF, using the original drawing only to know which vertex is which. */
import { seamEngine } from '../core';
import { openConfirmed, templateText } from '../core/testing-templates';
import type { Adjustment, PatternSession, Point, SeamPart } from '../shared/pattern';
import { coordinates, splitBlock } from './m0-dxf';

export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const lengthOf = (points: readonly Point[]) => points.slice(1).reduce((sum, q, i) => sum + dist(points[i]!, q), 0);
export const nearest = (points: readonly Point[], q: Point) => points.reduce((best, p, i) => (dist(p, q) < dist(points[best]!, q) ? i : best), 0);
export const sizesOf = (file: string) => openConfirmed(templateText(file), { size: '50' }).pattern.sizes;

export function opened(file: string, size: string): { source: string; session: PatternSession } {
  const source = templateText(file);
  return { source, session: openConfirmed(source, { size }) };
}

/** The outline of a piece as saved. Scale is not applied, so use templates drawn in millimetres. */
export const outlineOf = (text: string, pieceId: string) => coordinates(splitBlock(text, pieceId).text, 1);

/** The vertex numbers of a line of the original drawing. */
export const indicesOf = (source: string, part: SeamPart) => { const all = outlineOf(source, part.pieceId); return part.points.map(p => nearest(all, p)); };
export const lengthIn = (text: string, pieceId: string, indices: readonly number[]) => { const all = outlineOf(text, pieceId); return lengthOf(indices.map(i => all[i]!)); };

/** The upper ends of the two underarm lines of a sleeve, set-in or raglan. */
export function underarms(source: string, session: PatternSession, name: string): { pieceId: string; at: readonly [number, number] } | null {
  const pair = seamEngine.measureSeams(session).seams.map(s => s.pair).find(p => p.kind === 'underarm' && p.a[0]!.pieceName === name);
  if (!pair) return null;
  const piece = session.pattern.pieces.find(p => p.name === name)!, all = outlineOf(source, piece.id);
  const level = (p: Point) => p.x * piece.up!.x + p.y * piece.up!.y;
  const top = (part: SeamPart) => { const [a, b] = [part.points[0]!, part.points.at(-1)!]; return nearest(all, level(a) > level(b) ? a : b); };
  return { pieceId: piece.id, at: [top(pair.a[0]!), top(pair.b[0]!)] };
}

/** Cuff vertices lie on the lower of the two perimeter paths between the side-seam ends. */
export function cuffMovement(source: string, out: string, session: PatternSession, name: string): number {
  const piece = session.pattern.pieces.find(p => p.name === name)!;
  const pair = seamEngine.measureSeams(session).seams.map(s => s.pair).find(p => p.kind === 'underarm' && p.a[0]!.pieceName === name);
  if (!pair || !piece.up) throw Error(`부리의 양 끝을 찾지 못함: ${name}`);
  const before = outlineOf(source, piece.id), after = outlineOf(out, piece.id);
  const level = (p: Point) => p.x * piece.up!.x + p.y * piece.up!.y;
  const bottom = (part: SeamPart) => { const a = part.points[0]!, b = part.points.at(-1)!; return nearest(before, level(a) < level(b) ? a : b); };
  const ends = [bottom(pair.a[0]!), bottom(pair.b[0]!)].sort((a, b) => a - b);
  const [a, b] = ends as [number, number];
  const paths = [before.map((_, i) => i).slice(a, b + 1), before.map((_, i) => i).slice(b).concat(before.map((_, i) => i).slice(0, a + 1))];
  const top = (indices: number[]) => Math.max(...indices.map(i => level(before[i]!)));
  const cuff = top(paths[0]!) < top(paths[1]!) ? paths[0]! : paths[1]!;
  return Math.max(...cuff.map(i => dist(before[i]!, after[i]!)));
}

export const widthIn = (text: string, { pieceId, at }: { pieceId: string; at: readonly [number, number] }) => {
  const all = outlineOf(text, pieceId);
  return dist(all[at[0]]!, all[at[1]]!);
};

/** How much longer the caps became than their armholes, in mm, for every seam of these sleeves. */
export function capGaps(source: string, out: string, session: PatternSession, names: readonly string[]) {
  return seamEngine.measureSeams(session).seams.map(s => s.pair)
    .filter(p => p.kind === 'armhole-cap' && p.b.some(part => names.includes(part.pieceName)))
    .map((pair) => {
      const change = (parts: readonly SeamPart[]) => parts.reduce((sum, part) => {
        const at = indicesOf(source, part);
        return sum + lengthIn(out, part.pieceId, at) - lengthIn(source, part.pieceId, at);
      }, 0);
      return { sleeve: pair.b[0]!.pieceName, gap: change(pair.b) - change(pair.a) };
    });
}

export const POLO = 'SS17_M_POLO_REG_ASTM.DXF', GMX = 'GMX1016S18_AAMA.DXF';
export const SLEEVES = { [POLO]: ['SS17_M POLO REG SL1'], [GMX]: ['GMX1016S18SS', 'GMX1016S18SS1'] } as const;
export const BODIES = { [POLO]: ['SS17_M POLO REG FR', 'SS17_M POLO REG BK'], [GMX]: ['GMX1016S18FR', 'GMX1016S18BK'] } as const;
export const compound = (...steps: Adjustment[]) => ({ kind: 'compound', steps }) as Adjustment;
export const widthOf = (names: readonly string[], mm: number): Adjustment =>
  ({ kind: 'change-width', part: 'sleeve', basis: 'piece', mm, pieces: names.map(pieceName => ({ pieceName, copies: 1 })) });
/** The smallest, the sample and the largest size. Every size passed once on 41aedc0 (M1F-qa-5.md). */
export const sampled = (file: string) => { const all = sizesOf(file); return [all[0]!, '50', all.at(-1)!]; };
