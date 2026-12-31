import type { Adjustment, Pattern, PatternError, PatternPiece, Point } from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import type { Block, DxfDocument } from './dxf/document';
import { add, cross, dot, length, norm, scale, span, sub, unit } from './geometry';
import { upDirection } from './neck';
import { MAX_TILT } from './orientation';
import { isUnconfirmed } from './piece-kind';
import { isSimple } from './outline';
import { isCollar } from './piece-kind';
import { transform } from './transform';

type LengthChange = Extract<Adjustment, { kind: 'change-length' }>;
/** Distances above the lowest point of a piece. */
interface Range { low: number; high: number }

/** The part of a piece, from the hem up, in which its length may change. */
const LOWEST = 0.1, HIGHEST = 0.5;
/** Spreading the change over some height keeps the side seams smooth. */
const SPREAD = 0.15;
export const MAX_CHANGE = 0.25;
/** Shortening needs more height than the amount, or lines would fold over each other. */
const ROOM = 1.25;

const drawing = (message: string) => ({ kind: 'drawing', message }) as const;

/** Why the hem cannot be moved, or null. */
export function lengthProblem(piece: PatternPiece, block: Block): PatternPiece['blocked'] | null {
  if (isCollar(piece)) return drawing('카라는 목둘레에 맞출 때만 바뀝니다.');
  if (block.paths.some(({ layer }) => layer === 14)) return drawing('완성선이 따로 있는 조각은 시접을 유지하며 고칠 수 없어 아직 수정하지 않습니다.');
  if (!piece.grainline || norm(span(piece.grainline)) === 0) return drawing('식서선이 없어 밑단이 어느 쪽인지 알 수 없습니다.');
  if (!isSimple(piece.outline)) return drawing('외곽선에 겹치거나 되돌아가는 선이 있습니다. 원본 CAD에서 외곽선을 정리해 주세요.');
  if (Math.abs(cross(unit(span(piece.grainline)), upDirection(piece))) > MAX_TILT) return drawing('식서선이 비스듬해 기장 방향을 알 수 없습니다.');
  return isUnconfirmed(piece) ? { kind: 'direction', message: '위아래를 확인하면 기장을 바꿀 수 있습니다.' } : null;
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
  return freeWithin(pieces, { low: LOWEST * total, high: HIGHEST * total });
}

export function freeWithin(pieces: readonly PatternPiece[], limits: Range): Range {
  const taken = pieces.flatMap(fixedRanges).sort((a, b) => a.low - b.low);
  const top = limits.high;
  let best: Range = { low: 0, high: 0 }, { low } = limits;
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
  const blocked = pieces.find((piece) => piece.blocked);
  if (blocked?.blocked) return err({ code: 'invalid-adjustment', message: `‘${blocked.name}’ 조각의 기장을 바꿀 수 없습니다. ${blocked.blocked.message}` });
  if (!Number.isFinite(mm) || mm === 0 || !pieces.length || !isKnown || pieces.some((piece) => !piece.canChangeLength)) {
    return err({ code: 'invalid-adjustment', message: '기장을 바꿀 조각과 조정량을 확인해 주세요.' });
  }
  return ok(pieces);
}

/**
 * Moves everything below the free height with the hem and stretches or shortens only the lines within it.
 * The height is free in all `pieces`, but only those in `drawn` are changed.
 */
export function changeLength(doc: DxfDocument, pattern: Pattern, pieces: readonly PatternPiece[], mm: number, drawn = pieces): Result<DxfDocument, PatternError> {
  const { low, high } = freeRange(pieces);
  const shortest = Math.min(...pieces.map(pieceLength));
  if (Math.abs(mm) > MAX_CHANGE * shortest || high - low <= 0 || (mm < 0 && high - low < ROOM * -mm)) {
    return err({ code: 'invalid-geometry', message: '다트나 노치를 피해 기장을 이만큼 바꿀 자리가 없습니다. 조정량을 줄여 주세요.' });
  }
  const start = Math.max(low, high - Math.max(SPREAD * shortest, 2 * Math.abs(mm)));
  return ok(drawn.reduce((current, piece) => {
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
