import type { OpenOptions, PatternPiece, Point, UpDirection } from '../shared/pattern';
import { convexHull, cross, dot, norm, span, sub, unit } from './geometry';
import { knownUp } from './neck';
import { isCollar } from './piece-kind';

export const DIRECTIONS: Readonly<Record<UpDirection, Point>> = {
  up: { x: 0, y: 1 }, down: { x: 0, y: -1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 },
};

/** Sine of the largest angle between the grainline and an axis of the file. */
export const MAX_TILT = 0.1;
/** Level lines are looked for in the outer fifth of the height, so that a slightly curved hem counts too. */
const END = 0.2;
/** Share of the width that is level. In the bundled patterns hems have at least 0.41 and the other ends at most 0.25. */
const LEVEL = 0.4, NOT_LEVEL = 0.3;
/** Share of the width by which the upper end curves inwards. In the bundled patterns it is at least 0.025. */
const HOLLOW = 0.02;
/** A hem of a body is nearly as wide as the piece. */
const WIDE = 0.85;
/** A narrower cuff or trouser hem counts only when the piece is widest below this share of its height: a flared hem is wider. */
const WIDEST_BELOW = 0.85;

/** An underarm lies lower than this share of the height below the upper end. */
const TOP = 0.15;
/** Share of the width. The shoulder tip of a bundled back lies 0.02 outside its hem. */
const FLARE = 0.03;

/** The axis of the file that the grainline follows from its first to its last point. */
function arrowOf({ grainline }: PatternPiece): Point | null {
  const grain = grainline ? unit(span(grainline)) : null;
  if (!grain || norm(grain) === 0) return null;
  return Object.values(DIRECTIONS).find((axis) => dot(axis, grain) > 0 && Math.abs(cross(axis, grain)) <= MAX_TILT) ?? null;
}

/** How much of the width the nearly level lines at the lower end cover. */
function levelShare(outline: readonly Point[], up: Point, width: number): number {
  const levels = outline.map((p) => dot(p, up));
  const lowest = Math.min(...levels), end = lowest + END * (Math.max(...levels) - lowest);
  const covered = outline.slice(1).reduce((sum, p, i) => {
    const line = sub(p, outline[i]!); // slice(1) keeps i in range
    const across = Math.abs(cross(up, line));
    const isLevel = levels[i]! <= end && levels[i + 1]! <= end && Math.abs(dot(up, line)) <= MAX_TILT * across;
    return isLevel ? sum + across : sum;
  }, 0);
  return covered / width;
}

/** A neck, armhole, cap or crotch curves inwards. The rounded hem of a skirt and the bottom of a pocket do not. */
function isHollowAbove(outline: readonly Point[], up: Point, width: number): boolean {
  const hull = convexHull(outline), levels = outline.map((p) => dot(p, up));
  const middle = (Math.min(...levels) + Math.max(...levels)) / 2;
  const depth = (p: Point) => Math.min(...hull.map((a, i) => {
    const side = sub(hull[(i + 1) % hull.length]!, a);
    return Math.abs(cross(side, sub(p, a))) / norm(side);
  }));
  return outline.some((p, i) => levels[i]! >= middle && depth(p) >= HOLLOW * width);
}

/** A flared hem read upside down reaches further out than the straight waist, which would then be the hem. */
function isFlaredAbove(levels: readonly number[], sides: readonly number[], width: number): boolean {
  const highest = Math.max(...levels), lowest = Math.min(...levels), height = highest - lowest;
  const low = sides.filter((_, i) => levels[i]! <= lowest + END * height);
  const isOnlyAbove = (widest: number) => sides.every((side, i) => Math.abs(side - widest) > 0.5 || levels[i]! > highest - TOP * height);
  const left = Math.min(...sides), right = Math.max(...sides);
  const flare = (isOnlyAbove(left) ? Math.min(...low) - left : 0) + (isOnlyAbove(right) ? right - Math.max(...low) : 0);
  return flare > FLARE * width;
}

/** Whether the piece has a straight hem at its lower end only. The straight waist of a skirt must not be taken for one. */
function hasHemBelow({ outline, kind }: PatternPiece, up: Point): boolean {
  const levels = outline.map((p) => dot(p, up)), sides = outline.map((p) => cross(up, p));
  const width = Math.max(...sides) - Math.min(...sides);
  // The waist of a skirt can be as straight and nearly as wide as a hem.
  if (width === 0 || kind === 'skirt') return false;
  const below = levelShare(outline, up, width), above = levelShare(outline, { x: -up.x, y: -up.y }, width);
  if (below < LEVEL || above > NOT_LEVEL) return false;
  if (!isHollowAbove(outline, up, width)) return false;
  if (isFlaredAbove(levels, sides, width)) return false;
  if (below >= WIDE) return true;
  if (kind === 'front' || kind === 'back') return false;
  const low = Math.min(...levels), height = Math.max(...levels) - low;
  const widest = [Math.min(...sides), Math.max(...sides)].map((side) => levels[sides.indexOf(side)]!);
  return widest.every((level) => level <= low + WIDEST_BELOW * height);
}

/** Nothing on the piece itself shows which end is up, and the user has not said it either. */
export const isUnconfirmed = ({ upSource }: PatternPiece): boolean => upSource === 'guess' || upSource === 'convention';

type Oriented = Required<Pick<PatternPiece, 'up' | 'upSource'>>;

function directionOf(piece: PatternPiece, told: UpDirection | undefined): Oriented {
  const known = knownUp(piece);
  if (known) return { up: known, upSource: 'neck' };
  if (told) return { up: DIRECTIONS[told], upSource: 'user' };
  const arrow = arrowOf(piece);
  if (!arrow) return { up: DIRECTIONS.up, upSource: 'guess' };
  if (hasHemBelow(piece, arrow)) return { up: arrow, upSource: 'shape' };
  const isUpsideDown = hasHemBelow(piece, { x: -arrow.x, y: -arrow.y });
  return { up: arrow, upSource: arrow === DIRECTIONS.up && !isUpsideDown ? 'convention' : 'guess' };
}

const orientPiece = (piece: PatternPiece, { pieceUp }: OpenOptions): PatternPiece =>
  ({ ...piece, ...directionOf(piece, pieceUp?.[piece.id]) });

/** Some piece proves that the whole drawing is upright, and none proves the opposite. */
function isUprightDrawing(pieces: readonly PatternPiece[]): boolean {
  const garment = pieces.filter((piece) => !isCollar(piece));
  const proven = garment.filter(({ upSource }) => upSource === 'neck' || upSource === 'shape');
  const isTurned = (piece: PatternPiece) => arrowOf(piece) === DIRECTIONS.up && hasHemBelow(piece, DIRECTIONS.down);
  return proven.length > 0 && proven.every(({ up }) => up && dot(up, DIRECTIONS.up) > 0) && !garment.some(isTurned);
}

/**
 * The arrow of a grainline is not a rule of the file format, so it is believed only when the shape of the piece
 * agrees. Next to a piece that proves to be upright it is a suggestion for the user, who must confirm it.
 */
export function orient(pieces: readonly PatternPiece[], options: OpenOptions): PatternPiece[] {
  const oriented = pieces.map((piece) => orientPiece(piece, options));
  if (isUprightDrawing(oriented)) return oriented;
  return oriented.map((piece) => (piece.upSource === 'convention' ? { ...piece, upSource: 'guess' } : piece));
}
