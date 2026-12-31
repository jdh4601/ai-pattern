import type { PatternPiece, PieceDirections, Point, UpDirection } from '../../shared/pattern';
import { convexHull, cross, dot, last, norm, span, sub, unit } from '../geometry';
import { knownUp } from '../neck';
import { isCollar } from './piece-kind';
import { readSeams, splitPiece, type SeamShape } from './seams/shape';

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
/** Share of the width by which a shoulder may reach beyond the underarm. */
const BESIDE = 0.01;
/** A hem of a body is nearly as wide as the piece. */
const WIDE = 0.85;
/** A narrower cuff or trouser hem counts only when the piece is widest below this share of its height: a flared hem is wider. */
const WIDEST_BELOW = 0.85;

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

/** A shoulder runs from the armhole towards the centre. The hem of a skirt read upside down runs outwards from the knee. */
function hasShoulders({ isHalf, neck, sides, shoulders }: SeamShape, up: Point): boolean {
  const across = (p: Point) => cross(up, p);
  const centre = isHalf && neck ? across(last(neck.points)) : (across(sides[0]!.points[0]!) + across(last(sides).points[0]!)) / 2;
  const isInward = (points: readonly Point[]) => Math.abs(across(last(points)) - centre) < Math.abs(across(points[0]!) - centre);
  // The half of a body whose armhole and side are one curve has no centre here, and its shoulder was checked with the armhole.
  return (isHalf && !neck) || shoulders.every(({ points }) => isInward(points));
}

/** Whether a neck, armhole, cap or crotch curves inwards above the side seams and between them. */
function isHollowBetweenSides(piece: PatternPiece, up: Point, width: number): boolean {
  const parts = splitPiece({ ...piece, up });
  if (!parts) return false;
  const across = (p: Point) => cross(up, p);
  const upper = parts.upper.flatMap(({ points }) => points), ends = [parts.left, parts.right].map(({ points }) => across(last(points)));
  const isBetween = (p: Point) => across(p) >= Math.min(...ends) - BESIDE * width && across(p) <= Math.max(...ends) + BESIDE * width;
  const hull = convexHull(piece.outline);
  const depth = (p: Point) => Math.min(...hull.map((a, i) => {
    const side = sub(hull[(i + 1) % hull.length]!, a);
    return Math.abs(cross(side, sub(p, a))) / norm(side);
  }));
  return upper.every(isBetween) && upper.some((p) => depth(p) >= HOLLOW * width);
}

/** Whether the piece itself shows its upper end. Curved sides alone do not: a skirt has them both ways. */
function hasUpperEnd(piece: PatternPiece, up: Point, width: number): boolean {
  const seams = readSeams({ ...piece, up, upSource: 'user' });
  if (seams?.shoulders.length) return hasShoulders(seams, up);
  if (!seams && (piece.kind === 'front' || piece.kind === 'back')) return false;
  return isHollowBetweenSides(piece, up, width);
}

/** Whether the piece has a straight hem at its lower end only. The straight waist of a skirt must not be taken for one. */
function hasHemBelow(piece: PatternPiece, up: Point): boolean {
  const { outline, kind } = piece;
  const levels = outline.map((p) => dot(p, up)), sides = outline.map((p) => cross(up, p));
  const width = Math.max(...sides) - Math.min(...sides);
  // The waist of a skirt can be as straight and nearly as wide as a hem.
  if (width === 0 || kind === 'skirt') return false;
  const below = levelShare(outline, up, width), above = levelShare(outline, { x: -up.x, y: -up.y }, width);
  if (below < LEVEL || above > NOT_LEVEL) return false;
  if (!hasUpperEnd(piece, up, width)) return false;
  if (below >= WIDE) return true;
  if (kind === 'front' || kind === 'back') return false;
  const low = Math.min(...levels), height = Math.max(...levels) - low;
  const widest = [Math.min(...sides), Math.max(...sides)].map((side) => levels[sides.indexOf(side)]!);
  return widest.every((level) => level <= low + WIDEST_BELOW * height);
}

type Oriented = Required<Pick<PatternPiece, 'up' | 'upSource'>> & Pick<PatternPiece, 'upHint'>;

function directionOf(piece: PatternPiece, told: UpDirection | undefined): Oriented {
  const known = knownUp(piece);
  if (known) return { up: known, upSource: 'neck' };
  if (told) return { up: DIRECTIONS[told], upSource: 'user' };
  const arrow = arrowOf(piece);
  if (!arrow) return { up: DIRECTIONS.up, upSource: 'guess' };
  // A skirt can have the outline of a raglan body or a sleeve upside down, so an unknown piece proves nothing by its shape.
  if (hasHemBelow(piece, arrow)) return piece.kind ? { up: arrow, upSource: 'shape' } : { up: arrow, upSource: 'guess', upHint: 'shape' };
  const isUpsideDown = hasHemBelow(piece, { x: -arrow.x, y: -arrow.y });
  return { up: arrow, upSource: arrow === DIRECTIONS.up && !isUpsideDown ? 'convention' : 'guess' };
}

const isProven = ({ upSource }: PatternPiece): boolean => upSource === 'neck' || upSource === 'shape';

/** The shape of a piece says that its grainline points down. */
function isAgainstGrain(piece: PatternPiece): boolean {
  const arrow = arrowOf(piece);
  return arrow !== null && hasHemBelow(piece, { x: -arrow.x, y: -arrow.y });
}

/** Some piece proves that the whole drawing is upright, and none proves the opposite. */
function isUprightDrawing(garment: readonly PatternPiece[]): boolean {
  const proven = garment.filter(isProven);
  const isTurned = (piece: PatternPiece) => arrowOf(piece) === DIRECTIONS.up && isAgainstGrain(piece);
  return proven.length > 0 && proven.every(({ up }) => up && dot(up, DIRECTIONS.up) > 0) && !garment.some(isTurned);
}

/** Without any proof the user is shown the direction of the grainline, unless a shape contradicts one of them. */
function withGrainHints(pieces: readonly PatternPiece[]): PatternPiece[] {
  const garment = pieces.filter((piece) => !isCollar(piece));
  if (garment.some(isProven) || garment.some(isAgainstGrain)) return [...pieces];
  return pieces.map((piece) => (piece.upSource === 'guess' && !piece.upHint && arrowOf(piece) ? { ...piece, upHint: 'grainline' } : piece));
}

/**
 * The arrow of a grainline is not a rule of the file format, so it is believed only when the shape of the piece
 * agrees and its name or category says what it is. Otherwise it is a suggestion for the user, who must confirm it.
 *
 * Known limit: 9 of 6,000 random skirts that are named "Front" are still read upside down. Their width shrinks
 * by 33 to 54% within 63 to 126 mm below the hip, and turned over they look like a body.
 */
export function orient(pieces: readonly PatternPiece[], pieceUp: PieceDirections): PatternPiece[] {
  const oriented = pieces.map((piece) => ({ ...piece, ...directionOf(piece, pieceUp[piece.id]) }));
  if (isUprightDrawing(oriented.filter((piece) => !isCollar(piece)))) return oriented;
  return withGrainHints(oriented.map((piece) => (piece.upSource === 'convention' ? { ...piece, upSource: 'guess' } : piece)));
}
