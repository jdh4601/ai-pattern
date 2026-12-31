import type { PatternPiece, Point } from '../../shared/pattern';
import { widthBodyShape } from '../armhole-shape';
import { cross, distance, dot, joinTolerance, last, length, norm, span } from '../geometry';
import { upDirection } from '../neck';
import { isUnconfirmed } from '../piece-kind';

export interface SeamLine { edgeIds: readonly string[]; points: readonly Point[] }

/** The sewn lines of one piece. Lines run upwards, and from the armhole to the neck. */
export interface SeamShape {
  piece: PatternPiece;
  part: 'body' | 'sleeve' | 'leg';
  /** Drawn from the centre to one side only, so its neck occurs twice in the garment. */
  isHalf: boolean;
  /** From the hem up, the left one of the drawing first. Trousers with an outseam have the inseam first. */
  sides: readonly SeamLine[];
  /** From the underarm up, in the order of `sides`. A raglan sleeve has them too. */
  armholes: readonly SeamLine[];
  shoulders: readonly SeamLine[];
  neck: SeamLine | null;
  /** The cap of a set-in sleeve, from the left underarm to the right one. */
  cap: SeamLine | null;
}

/** Shares of the height. Hems lie within the first and sides reach at least the second. */
const HEM = 0.12, SIDE = 0.2;
/** Sides of one piece that end at the same height, and the highest place for an underarm. */
const SAME_LEVEL = 0.05, HIGHEST_UNDERARM = 0.85;
/** Some files cut the end of a side seam into short pieces. */
const SHORT = 0.05;
const NOTHING = 0.5;

export const reversed = ({ edgeIds, points }: SeamLine): SeamLine => ({ edgeIds: [...edgeIds].reverse(), points: [...points].reverse() });
const joined = (lines: readonly SeamLine[]): SeamLine => ({
  edgeIds: lines.flatMap(({ edgeIds }) => edgeIds),
  // A line too short to read may lie between two of them. Then the next one starts at a point of its own.
  points: lines.flatMap(({ points }, i) => (i && distance(points[0]!, last(lines[i - 1]!.points)) === 0 ? points.slice(1) : points)),
});

function ringOf(piece: PatternPiece): SeamLine[] {
  const lines = piece.edges.filter(({ points }) => length(points) >= NOTHING).map(({ id, points }) => ({ edgeIds: [id], points }));
  if (!lines.length) return [];
  // A sewing line may be open at the fold.
  const start = lines[0]!.points[0]!, end = last(last(lines).points);
  return distance(start, end) > Math.max(joinTolerance, NOTHING) ? [...lines, { edgeIds: [], points: [end, start] }] : lines;
}

interface Frame { up: Point; low: number; height: number; /** Share of the height that a side reaches at least. */ side: number }

function frameOf(piece: PatternPiece, lines: readonly SeamLine[]): Frame {
  const up = upDirection(piece);
  const levels = lines.flatMap(({ points }) => points.map((p) => dot(p, up)));
  const low = Math.min(...levels);
  return { up, low, height: Math.max(...levels) - low, side: piece.isShortSleeve ? HEM : SIDE };
}

const levelOf = ({ up, low, height }: Frame, p: Point) => (dot(p, up) - low) / height;
const rise = ({ up }: Frame, { points }: SeamLine) => dot(span(points), up);
const run = ({ up }: Frame, { points }: SeamLine) => Math.abs(cross(up, span(points)));
const across = ({ up }: Frame, p: Point) => -cross(up, p);

/** The lines after the hem, in outline order, or null when the hem is not one unbroken stretch. */
function aboveHem(lines: readonly SeamLine[], frame: Frame): SeamLine[] | null {
  const isHem = lines.map(({ points }) => points.every((p) => levelOf(frame, p) <= HEM));
  const starts = isHem.flatMap((hem, i) => (!hem && isHem[(i + lines.length - 1) % lines.length] ? [i] : []));
  if (starts.length !== 1) return null;
  return lines.map((_, i) => lines[(starts[0]! + i) % lines.length]!).filter((line) => !isHem[lines.indexOf(line)]);
}

function sideFrom(lines: readonly SeamLine[], frame: Frame): { side: SeamLine; count: number } | null {
  const first = lines[0]!;
  let count = 1;
  while (count < lines.length - 1 && length(lines[count]!.points) < SHORT * length(first.points) && rise(frame, lines[count]!) > 0) count += 1;
  const side = joined(lines.slice(0, count));
  return rise(frame, side) >= frame.side * frame.height && rise(frame, side) > run(frame, side) ? { side, count } : null;
}

interface Split { left: SeamLine; right: SeamLine; /** From the left side to the right one. */ upper: readonly SeamLine[]; frame: Frame }

/** Null when the piece has no two sides that start at one hem. */
export function splitPiece(piece: PatternPiece): Split | null {
  const lines = ringOf(piece);
  if (lines.length < 4) return null;
  const frame = frameOf(piece, lines);
  const above = aboveHem(lines, frame);
  if (!above || above.length < 3) return null;
  const first = sideFrom(above, frame);
  const second = sideFrom([...above].reverse().map(reversed), frame);
  if (!first || !second || first.count + second.count >= above.length) return null;
  const upper = above.slice(first.count, above.length - second.count);
  return across(frame, first.side.points[0]!) < across(frame, second.side.points[0]!)
    ? { left: first.side, right: second.side, upper, frame }
    : { left: second.side, right: first.side, upper: [...upper].reverse().map(reversed), frame };
}

const topOf = (frame: Frame, side: SeamLine) => levelOf(frame, last(side.points));
const isStraight = ({ points }: SeamLine) => norm(span(points)) >= 0.99 * length(points);
/** Seen from the armhole, a shoulder is straight and rises gently towards the neck. */
const isShoulder = (frame: Frame, line: SeamLine) => isStraight(line) && rise(frame, line) >= 0 && rise(frame, line) < run(frame, line);
const isArmhole = (frame: Frame, line: SeamLine) => rise(frame, line) > 0.5 * run(frame, line);

/** Reads the lines from an underarm: armhole, shoulder and neck, or a raglan armhole and neck. */
function readUpper(frame: Frame, lines: readonly SeamLine[]): { armhole: SeamLine; shoulder: SeamLine | null; rest: readonly SeamLine[] } | null {
  const [armhole, next, ...rest] = lines;
  if (!armhole || !next || !isArmhole(frame, armhole)) return null;
  return isShoulder(frame, next) ? { armhole, shoulder: next, rest } : { armhole, shoulder: null, rest: [next, ...rest] };
}

const present = <T>(items: readonly (T | null)[]): T[] => items.filter((item): item is T => item !== null);

function halfBody(piece: PatternPiece, side: SeamLine, centre: SeamLine, lines: readonly SeamLine[], frame: Frame): SeamShape | null {
  const upper = readUpper(frame, lines);
  if (!isStraight(centre) || !upper || upper.rest.length !== 1 || topOf(frame, side) > HIGHEST_UNDERARM) return null;
  return { piece, part: 'body', isHalf: true, sides: [side], armholes: [upper.armhole], shoulders: present([upper.shoulder]), neck: upper.rest[0]!, cap: null };
}

function wholeBody(piece: PatternPiece, { left, right, upper, frame }: Split): SeamShape | null {
  const mirrored = [...upper].reverse().map(reversed);
  const a = readUpper(frame, upper), b = readUpper(frame, mirrored);
  if (!a || !b || !a.shoulder !== !b.shoulder || topOf(frame, left) > HIGHEST_UNDERARM) return null;
  const taken = a.shoulder ? 2 : 1;
  const neck = upper.slice(taken, upper.length - taken);
  if (!neck.length) return null;
  return { piece, part: 'body', isHalf: false, sides: [left, right], armholes: [a.armhole, b.armhole],
    shoulders: present([a.shoulder, b.shoulder]), neck: joined(neck), cap: null };
}

/** Some files draw the armhole and the side seam as one smooth edge. */
function mergedBody(piece: PatternPiece): SeamShape | null {
  const shape = widthBodyShape(piece);
  const merged = shape?.edges[0];
  if (!shape || shape.panel || !merged) return null;
  const tip = shape.curve[0]!;
  const seam = piece.edges.find((edge) => edge !== merged && (edge.points[0] === tip || last(edge.points) === tip));
  if (!seam) return null;
  const shoulder: SeamLine = { edgeIds: [seam.id], points: seam.points };
  const edgeIds = shape.edges.map(({ id }) => id);
  return { piece, part: 'body', isHalf: true, neck: null, cap: null,
    sides: [reversed({ edgeIds: sideIds(piece, shape.sides[0]!, edgeIds), points: shape.sides[0]! })], armholes: [reversed({ edgeIds, points: shape.curve })],
    shoulders: [seam.points[0] === tip ? shoulder : reversed(shoulder)] };
}

const sideIds = (piece: PatternPiece, side: readonly Point[], merged: readonly string[]): readonly string[] => {
  const own = piece.edges.find(({ points }) => points.includes(side[0]!) && points.includes(last(side)));
  return own ? [own.id] : merged;
};

function readBody(piece: PatternPiece): SeamShape | null {
  const parts = splitPiece(piece);
  if (!parts) return mergedBody(piece);
  const { left, right, upper, frame } = parts;
  const difference = topOf(frame, left) - topOf(frame, right);
  const shape = Math.abs(difference) <= SAME_LEVEL ? wholeBody(piece, parts)
    : difference < 0 ? halfBody(piece, left, right, upper, frame)
      : halfBody(piece, right, left, [...upper].reverse().map(reversed), frame);
  return shape ?? mergedBody(piece);
}

function readSleeve(piece: PatternPiece): SeamShape | null {
  const parts = splitPiece(piece);
  if (!parts || Math.abs(topOf(parts.frame, parts.left) - topOf(parts.frame, parts.right)) > SAME_LEVEL) return null;
  const { left, right, upper } = parts;
  const base = { piece, part: 'sleeve', isHalf: false, sides: [left, right], shoulders: [] } as const;
  if (upper.length === 1) return isStraight(upper[0]!) ? null : { ...base, armholes: [], neck: null, cap: upper[0]! };
  if (upper.length !== 3) return null;
  return { ...base, armholes: [upper[0]!, reversed(upper[2]!)], neck: upper[1]!, cap: null };
}

function readLeg(piece: PatternPiece): SeamShape | null {
  const parts = splitPiece(piece);
  if (!parts) return null;
  const { left, right, upper, frame } = parts;
  const base = { piece, part: 'leg', armholes: [], shoulders: [], neck: null, cap: null } as const;
  const difference = topOf(frame, left) - topOf(frame, right);
  if (Math.abs(difference) <= SAME_LEVEL) return upper.length === 3 ? { ...base, isHalf: false, sides: [left, right] } : null;
  // The outseam reaches the waist, and the inseam ends at the crotch.
  return upper.length === 2 ? { ...base, isHalf: true, sides: difference < 0 ? [left, right] : [right, left] } : null;
}

/** Null when the lines are not in the order of a simple body, sleeve or leg. Nothing is assumed about such a piece. */
export function readSeams(piece: PatternPiece): SeamShape | null {
  if (isUnconfirmed(piece)) return null;
  if (piece.role === 'front' || piece.role === 'back') return readBody(piece);
  if (piece.kind === 'front' || piece.kind === 'back') return readBody(piece);
  if (piece.kind === 'sleeve') return readSleeve(piece);
  if (piece.kind === 'lower') return readLeg(piece);
  if (piece.kind || piece.role === 'collar') return null;
  return readBody(piece) ?? readSleeve(piece);
}
