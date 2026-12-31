import type { ConfirmedSeam, OpenOptions, Pattern, PieceDirections, SeamLineRef, Point, UpDirection } from '../shared/pattern';
import type { Block, DxfDocument } from './dxf/document';
import { blockFor, contour, convexHull, dot, last, norm, paths, span, unit } from './geometry';
import { contradicts } from './seams/confirmed';

/** Directions in which the size of a piece is compared. A quarter turn is a quarter of them. */
const STEPS = 16;
/** Sizes of one piece differ by at most 0.05 in the bundled patterns. */
const SAME_SHAPE = 0.1;
/** Cosine of the largest angle between the grainlines of two sizes that are drawn the same way. */
const SAME_GRAIN = 0.99;

/** How far the piece reaches from its middle in every direction. Its area is the unit, so that a larger size gives the same numbers. */
function reachOf(outline: readonly Point[]): number[] {
  const origin = outline[0]!; // a contour has at least four points
  const parts = outline.slice(1).map((p, i) => {
    const a = { x: outline[i]!.x - origin.x, y: outline[i]!.y - origin.y }, b = { x: p.x - origin.x, y: p.y - origin.y };
    const area = (a.x * b.y - a.y * b.x) / 2;
    return { area, x: area * (a.x + b.x) / 3, y: area * (a.y + b.y) / 3 };
  });
  const sum = (of: (part: typeof parts[number]) => number) => parts.reduce((total, part) => total + of(part), 0);
  const area = sum((part) => part.area), middle = { x: origin.x + sum((part) => part.x) / area, y: origin.y + sum((part) => part.y) / area };
  const hull = convexHull(outline);
  return Array.from({ length: STEPS }, (_, i) => {
    const angle = 2 * Math.PI * i / STEPS, axis = { x: Math.cos(angle), y: Math.sin(angle) };
    return (Math.max(...hull.map((p) => dot(p, axis))) - dot(middle, axis)) / Math.sqrt(Math.abs(area));
  });
}

/** Whether both sizes lie the same way in the file, so that "up" on one of them is "up" on the other. */
function isDrawnAlike(one: Block, other: Block): boolean {
  const outlines = [one, other].map((block) => contour(block, 1, 1)), grains = [one, other].map((block) => paths(block, 7, 1)[0]);
  const [a, b] = outlines, [grainA, grainB] = grains;
  if (!a || !b || !grainA || !grainB) return false;
  if (norm(span(grainA)) === 0 || dot(unit(span(grainA)), unit(span(grainB))) < SAME_GRAIN) return false;
  const reachA = reachOf(a), reachB = reachOf(b);
  const difference = (from: (i: number) => number) => Math.max(...reachA.map((reach, i) => Math.abs(reach - reachB[(from(i) + STEPS) % STEPS]!)));
  const straight = difference((i) => i), quarter = STEPS / 4;
  const otherwise = [difference((i) => i + quarter), difference((i) => i + 2 * quarter), difference((i) => i + 3 * quarter), difference((i) => -i)];
  return straight <= SAME_SHAPE && otherwise.every((turned) => straight <= turned);
}

/** The same piece in other sizes. A name that one size uses twice does not identify a piece. */
function otherSizesOf(block: Block, { blocks }: DxfDocument): Block[] {
  const named = blocks.filter(({ name }) => name === block.name);
  const isOnly = ({ size }: Block) => named.filter((other) => other.size === size).length === 1;
  return isOnly(block) ? named.filter((other) => other.size !== block.size && isOnly(other)) : [];
}

/** Some programs write the category in the sample size only. */
export function withCategory(block: Block, doc: DxfDocument): Block {
  const category = block.category ?? otherSizesOf(block, doc).find(({ size }) => size === doc.sampleSize)?.category;
  return category ? { ...block, category } : block;
}

/** Adds what the user has said about the same piece in other sizes, unless those answers disagree or a size is drawn another way. */
export function directionsFor(blocks: readonly Block[], doc: DxfDocument, { pieceUp }: OpenOptions): PieceDirections {
  if (!pieceUp) return {};
  const inherited = blocks.flatMap((block): [string, UpDirection][] => {
    const answered = otherSizesOf(block, doc).filter(({ id }) => pieceUp[id]);
    const answers = [...new Set(answered.map(({ id }) => pieceUp[id]!))]; // filtered above
    return answers.length === 1 && answered.every((other) => isDrawnAlike(block, other)) ? [[block.id, last(answers)]] : [];
  });
  return { ...Object.fromEntries(inherited), ...pieceUp };
}

/** Adds the seams that the user has confirmed on the same pieces in other sizes, unless these answers disagree or a size is drawn another way. */
export function seamsFor(pattern: Pattern, doc: DxfDocument, answers: readonly ConfirmedSeam[]): readonly ConfirmedSeam[] {
  const blocks = pattern.pieces.flatMap(({ id }) => blockFor(doc, pattern, id) ?? []), ids = new Set(blocks.map(({ id }) => id));
  const here = ({ pieceId, ...line }: SeamLineRef): SeamLineRef[] => blocks.flatMap((block) => {
    const other = otherSizesOf(block, doc).find(({ id }) => id === pieceId);
    return other && isDrawnAlike(block, other) ? [{ pieceId: block.id, ...line }] : [];
  });
  const own = answers.filter(({ a, b }) => [...a, ...b].some(({ pieceId }) => ids.has(pieceId)));
  const inherited = answers.filter((answer) => !own.includes(answer)).flatMap(({ kind, a, b }): ConfirmedSeam[] => {
    const [first, second] = [a.flatMap(here), b.flatMap(here)];
    return first.length === a.length && second.length === b.length ? [{ kind, a: first, b: second }] : [];
  });
  const unique = [...new Map(inherited.map((answer) => [JSON.stringify(answer), answer])).values()];
  return [...answers, ...unique.filter((answer) => ![...own, ...unique].some((other) => other !== answer && contradicts(other, answer)))];
}
