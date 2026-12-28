import type { Adjustment, Pattern, PatternError, PatternPiece, Point } from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import type { Block, DxfDocument } from './dxf/document';
import { add, cross, dot, length, norm, scale, span, sub, unit } from './geometry';
import { upDirection } from './neck';
import { transform } from './transform';

type LengthChange = Extract<Adjustment, { kind: 'change-length' }>;
/** Distances above the lowest point of a piece. */
interface Range { low: number; high: number }

/** Sine of the largest angle between the grainline and the upright direction. */
const MAX_TILT = 0.1;
/** The part of a piece, from the hem up, in which its length may change. */
const LOWEST = 0.1, HIGHEST = 0.5;
/** Spreading the change over some height keeps the side seams smooth. */
const SPREAD = 0.15;
const MAX_CHANGE = 0.25;
/** Shortening needs more height than the amount, or lines would fold over each other. */
const ROOM = 1.25;

/** Without a grainline along the piece it is unknown which end is the hem. */
export function canChangeLength(piece: PatternPiece, block: Block): boolean {
  if (!piece.grainline || piece.role === 'collar' || block.paths.some(({ layer }) => layer === 14)) return false;
  const grain = unit(span(piece.grainline));
  return norm(grain) > 0 && Math.abs(cross(grain, upDirection(piece))) <= MAX_TILT;
}

function heights(piece: PatternPiece) {
  const up = upDirection(piece);
  const levels = piece.outline.map((p) => dot(p, up));
  const hem = Math.min(...levels);
  return { up, total: Math.max(...levels) - hem, above: (p: Point) => dot(p, up) - hem };
}

export const pieceLength = (piece: PatternPiece): number => heights(piece).total;

/** Darts, notches and named seams must keep their shape, but a straight line down to the hem can be stretched. */
function fixedRanges(piece: PatternPiece): Range[] {
  const { up, total, above } = heights(piece);
  const rangeOf = (points: readonly Point[]): Range => {
    const levels = points.map(above);
    return { low: Math.min(...levels), high: Math.max(...levels) };
  };
  const reachesThrough = (points: readonly Point[]): boolean => {
    const { low, high } = rangeOf(points);
    const isUpright = norm(span(points)) >= 0.999 * length(points) && Math.abs(cross(unit(span(points)), up)) <= MAX_TILT;
    return isUpright && low <= LOWEST * total && high >= HIGHEST * total;
  };
  return [
    ...piece.internalLines.filter((points) => points.length > 0 && !reachesThrough(points)).map(rangeOf),
    ...piece.notches.map((p) => rangeOf([p])),
    ...piece.edges.filter(({ role }) => role !== 'other').map(({ points }) => rangeOf(points)),
  ];
}

/** The tallest free height that all pieces share, so that seams sewn together change alike. */
function freeRange(pieces: readonly PatternPiece[]): Range {
  const total = Math.min(...pieces.map(pieceLength));
  const taken = pieces.flatMap(fixedRanges).sort((a, b) => a.low - b.low);
  const top = HIGHEST * total;
  let best: Range = { low: 0, high: 0 }, low = LOWEST * total;
  for (const range of [...taken, { low: top, high: top }]) {
    const high = Math.min(range.low, top);
    if (high - low > best.high - best.low) best = { low, high };
    low = Math.max(low, range.high);
  }
  return best;
}

export function lengthPieces(pattern: Pattern, { mm, pieceNames }: LengthChange): Result<readonly PatternPiece[], PatternError> {
  const pieces = pattern.pieces.filter(({ name }) => pieceNames.includes(name));
  const isKnown = pieceNames.every((name) => pieces.some((piece) => piece.name === name));
  if (!Number.isFinite(mm) || mm === 0 || !pieces.length || !isKnown || pieces.some((piece) => !piece.canChangeLength)) {
    return err({ code: 'invalid-adjustment', message: '기장을 바꿀 조각과 조정량을 확인해 주세요.' });
  }
  return ok(pieces);
}

/** Moves everything below the free height with the hem and stretches or shortens only the lines within it. */
export function changeLength(doc: DxfDocument, pattern: Pattern, pieces: readonly PatternPiece[], mm: number): Result<DxfDocument, PatternError> {
  const { low, high } = freeRange(pieces);
  const shortest = Math.min(...pieces.map(pieceLength));
  if (Math.abs(mm) > MAX_CHANGE * shortest || high - low <= 0 || (mm < 0 && high - low < ROOM * -mm)) {
    return err({ code: 'invalid-geometry', message: '다트나 노치를 피해 기장을 이만큼 바꿀 자리가 없습니다. 조정량을 줄여 주세요.' });
  }
  const start = Math.max(low, high - Math.max(SPREAD * shortest, 2 * Math.abs(mm)));
  return ok(pieces.reduce((current, piece) => {
    const { up, above } = heights(piece);
    return transform(current, piece.id, pattern, (p) => {
      const share = Math.min(1, Math.max(0, (high - above(p)) / (high - start)));
      return add(p, scale(up, -mm * share));
    });
  }, doc));
}

/** Compares the lines on the screen with those read back from the text. */
export function hasSameLines(a: Pattern, b: Pattern): boolean {
  const samePath = (x: readonly Point[], y: readonly Point[]) => x.length === y.length &&
    x.every((p, j) => norm(sub(p, y[j]!)) <= 0.1);
  return a.pieces.length === b.pieces.length && a.pieces.every((piece, i) => {
    const other = b.pieces[i]!;
    return piece.id === other.id && samePath(piece.outline, other.outline) &&
      samePath(piece.notches, other.notches) && samePath(piece.grainline ?? [], other.grainline ?? []) &&
      piece.internalLines.length === other.internalLines.length &&
      piece.internalLines.every((line, j) => samePath(line, other.internalLines[j]!)) &&
      piece.edges.length === other.edges.length && piece.edges.every((edge, j) =>
        edge.id === other.edges[j]!.id && samePath(edge.points, other.edges[j]!.points));
  });
}
