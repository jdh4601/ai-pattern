import type { Pattern, PatternEdge, PatternPiece, Point } from '../shared/pattern';
import type { MeasureRow } from '../shared/ui';

/** The most lines that one question carries. */
const MAX_LINES = 500;
/** A line this close to the middle of its piece has no side. */
const MIDDLE = 0.15;
/** A line this much longer than the distance between its ends is drawn as a curve. */
const CURVE = 1.005;

export const lengthOf = ({ points }: PatternEdge): number =>
  points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0); // slice(1) keeps i in range

/** Where the user sees the points, because a file may store its pieces lying on their side. */
function onSheet({ placements }: Pattern, { id }: PatternPiece, points: readonly Point[]): readonly Point[] {
  const matrix = placements.find(({ pieceId }) => pieceId === id)?.matrix;
  if (!matrix) return points;
  const { a, b, c, d, e, f } = matrix;
  return points.map(({ x, y }) => ({ x: a * x + c * y + e, y: b * x + d * y + f }));
}

function boundsOf(points: readonly Point[]) {
  const xs = points.map(({ x }) => x), ys = points.map(({ y }) => y);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

function sideOf(center: number, start: number, size: number, [low, high]: readonly [string, string]): string {
  const offset = size > 0 ? (center - start) / size - 0.5 : 0;
  if (Math.abs(offset) < MIDDLE) return '';
  return offset < 0 ? low : high;
}

function shapeOf(edge: PatternEdge, points: readonly Point[]): string {
  const [first, last] = [points[0]!, points[points.length - 1]!]; // an edge always has two ends
  const [dx, dy] = [Math.abs(last.x - first.x), Math.abs(last.y - first.y)];
  const direction = dx > 2 * dy ? '가로' : dy > 2 * dx ? '세로' : '비스듬한';
  return `${direction} ${lengthOf(edge) > CURVE * Math.hypot(dx, dy) ? '곡선' : '직선'}`;
}

/** For example "Body_Front 3번 선 (오른쪽 위, 세로 곡선)". */
export function lineLabel(pattern: Pattern, piece: PatternPiece, edge: PatternEdge): string {
  const whole = boundsOf(onSheet(pattern, piece, piece.outline));
  const points = onSheet(pattern, piece, edge.points);
  const own = boundsOf(points);
  const side = sideOf(own.left + own.width / 2, whole.left, whole.width, ['왼쪽', '오른쪽']);
  const level = sideOf(own.top + own.height / 2, whole.top, whole.height, side ? ['위', '아래'] : ['위쪽', '아래쪽']);
  const place = [side, level].filter(Boolean).join(' ') || '가운데';
  return `${piece.name} ${piece.edges.indexOf(edge) + 1}번 선 (${place}, ${shapeOf(edge, points)})`;
}

/** The present length of every piece whose hem can be moved. */
export const describeLengthPieces = (pattern: Pattern): readonly MeasureRow[] =>
  pattern.pieces.filter(({ canChangeLength }) => canChangeLength).slice(0, MAX_LINES)
    .map((piece) => ({ label: piece.name, mm: boundsOf(onSheet(pattern, piece, piece.outline)).height }));

/** Gives the AI the shape of a pattern whose neck and collar cannot be measured. */
export function describeLines(pattern: Pattern): readonly MeasureRow[] {
  return pattern.pieces.flatMap((piece) => {
    const { width, height } = boundsOf(onSheet(pattern, piece, piece.outline));
    return [
      { label: `${piece.name} 전체 세로 크기`, mm: height },
      { label: `${piece.name} 전체 가로 크기`, mm: width },
      ...piece.edges.map((edge) => ({ label: lineLabel(pattern, piece, edge), mm: lengthOf(edge) })),
    ];
  }).slice(0, MAX_LINES);
}
