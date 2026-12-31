import type { Point } from '../../../shared/pattern';
import { add, distance, dot, last, scale } from '../../geometry';
import { upDirection } from '../../neck';
import type { SeamShape } from '../seams/shape';
import { ATTACHED, gapTo, NOWHERE, PROBE_MM, smooth, type Field, type PieceMove } from '../../fit/field';

/** The armhole beside the underarm stays, and its lower notch with it. */
const UNDERARM = 10, ABOVE_NOTCH = 5;
/** The change is at most this share of the height over which it is spread. */
const SHARE = 0.1;
const JOINED = 0.6, ON_LINE = 0.5;

type Line = readonly Point[];

const touches = (a: Line, b: Line) => [a[0]!, last(a)].some((p) => [b[0]!, last(b)].some((q) => distance(p, q) <= JOINED));

/** Lines whose ends meet, such as the two sides of a placket. */
function groupsOf(lines: readonly Line[]): Line[][] {
  return lines.filter((line) => line.length > 1).reduce<Line[][]>((groups, line) => {
    const joined = groups.filter((group) => group.some((other) => touches(line, other)));
    return [...groups.filter((group) => !joined.includes(group)), [...joined.flat(), line]];
  }, []);
}

/** Moves the neck and the shoulder up by `mm`. The change fades out between the neck and the underarm. The text is the reason why not. */
export function balanceMove({ piece, neck, shoulders, armholes }: SeamShape, mm: number): PieceMove | string {
  if (!neck) return '목선을 구분할 수 없습니다.';
  const up = upDirection(piece), level = (p: Point) => dot(p, up);
  const underarm = Math.max(...armholes.map(({ points }) => level(points[0]!)));
  const top = Math.min(...[...neck.points, ...shoulders.flatMap(({ points }) => points)].map(level));
  const lowNotches = piece.notches.filter((p) => armholes.some(({ points }) => gapTo(points, p) <= 2) && level(p) < (underarm + top) / 2).map(level);
  const start = Math.max(underarm + UNDERARM, ...lowNotches.map((at) => at + ABOVE_NOTCH));
  if (Math.abs(mm) > SHARE * (top - start)) return '목선과 겨드랑이 사이가 좁아 이만큼 바꿀 수 없습니다. 조정량을 줄여 주세요.';
  const shareAt = (p: Point) => smooth((level(p) - start) / (top - start));
  const field: Field = (p) => { const share = shareAt(p); return share ? scale(up, mm * share) : NOWHERE; };

  const probe = Math.sign(mm) * Math.max(PROBE_MM, Math.abs(mm));
  const isMoved = (p: Point) => Math.abs(probe) * shareAt(p) > ON_LINE;
  const attached = groupsOf(piece.internalLines).filter((group) => group.flat().some((p) => gapTo(piece.outline, p) <= ATTACHED && isMoved(p)));
  const outline = piece.outline.map((p) => add(p, scale(up, probe * shareAt(p))));
  // A placket or a yoke keeps its size, so it moves as a whole and must still end on the outline.
  const fits = attached.every((group) => group.flat().every((p) => gapTo(piece.outline, p) > ON_LINE || gapTo(outline, add(p, scale(up, probe))) <= ON_LINE));
  if (!fits) return '암홀에 이어진 내부선이 바뀌는 구간에 걸쳐 있어 함께 옮길 수 없습니다. 원본 CAD에서 확인해 주세요.';
  return { outline: field, notch: field,
    line: (points) => (attached.some((group) => group.some((line) => touches(points, line))) ? points.map((p) => add(p, scale(up, mm))) : null) };
}
