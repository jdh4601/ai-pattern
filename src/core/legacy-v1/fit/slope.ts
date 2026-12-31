import type { PatternPiece, Point } from '../../../shared/pattern';
import { add, distance, dot, last, norm, scale, sub, unit } from '../../geometry';
import { upDirection } from '../../neck';
import type { SeamShape } from '../seams/shape';
import { bentLines, NOWHERE, PROBE_MM, smooth, type Field } from '../../fit/field';

/** The part of the armhole, from the shoulder down, that follows the tip. */
const FOLLOWING = 0.7;
/** The neck turns with the shoulder over this length. It reaches past the next drawn point, or nothing would turn, but not further, to keep the neck length. */
const NECK_TURN = [30, 40] as const, POINTS = 2.2;
/** Lines this far below the shoulder are its stitching or facing. */
const NEAR_SHOULDER = 40;

interface Shoulder { neckPoint: Point; up: Point; out: Point; width: number; /** Height of the tip above the neck point, normally negative. */ rise: number; neckTurn: number }

function readShoulder(piece: PatternPiece, points: readonly Point[], neck: readonly Point[]): Shoulder {
  const up = upDirection(piece), neckPoint = last(points), across = sub(points[0]!, neckPoint);
  const rise = dot(across, up), level = sub(across, scale(up, rise));
  const spacing = Math.min(...neck.filter((p) => p !== neckPoint).map((p) => distance(p, neckPoint)));
  const neckTurn = Math.min(NECK_TURN[1], Math.max(NECK_TURN[0], POINTS * spacing));
  return { neckPoint, neckTurn, up, out: unit(level), width: norm(level), rise };
}

const place = ({ neckPoint, up, out, width, rise }: Shoulder, p: Point) => {
  const from = sub(p, neckPoint), along = dot(from, out) / width;
  return { along, below: Math.max(0, along * rise - dot(from, up)) };
};

/** Tilts the shoulder about the neck point. The armhole turns with it at the tip, so that no new corner appears there. */
function fieldOf(shoulder: Shoulder, depth: number, mm: number): Field {
  const { up, out, width } = shoulder;
  return (p) => {
    const { along, below } = place(shoulder, p), from = sub(p, shoulder.neckPoint);
    const atNeck = 1 - smooth(norm(from) / shoulder.neckTurn);
    if (along <= 0) return scale(add(scale(up, dot(from, out)), scale(out, -dot(from, up))), mm / width * atNeck);
    const share = 1 - smooth(below / (FOLLOWING * depth));
    return add(scale(up, mm * along * share), scale(out, mm / width * below * Math.max(Math.min(1, along), atNeck) * share));
  };
}

/** The reason in Korean when the shoulder cannot be tilted. */
export function slopeField({ piece, shoulders, armholes, neck }: SeamShape, mm: number): Field | string {
  const sides = shoulders.map(({ points }, i) => {
    const shoulder = readShoulder(piece, points, neck?.points ?? []);
    return { shoulder, depth: dot(sub(points[0]!, armholes[i]!.points[0]!), shoulder.up) };
  });
  if (sides.some(({ shoulder }) => shoulder.rise + mm >= 0)) return '어깨 끝이 옆목점보다 높아집니다. 조정량을 줄여 주세요.';
  const fieldFor = (amount: number): Field => {
    const fields = sides.map(({ shoulder, depth }) => fieldOf(shoulder, depth, amount));
    return (p) => fields.reduce((sum, field) => add(sum, field(p)), NOWHERE);
  };
  const isNear = (p: Point) => sides.some(({ shoulder }) => norm(sub(p, shoulder.neckPoint)) <= shoulder.neckTurn ||
    (place(shoulder, p).along > 0 && place(shoulder, p).below <= NEAR_SHOULDER));
  return bentLines(piece, fieldFor(Math.sign(mm) * Math.max(PROBE_MM, Math.abs(mm))), isNear)
    ? '어깨와 암홀에 이어진 내부선의 용도를 알 수 없어 함께 옮길 수 없습니다. 원본 CAD에서 확인해 주세요.' : fieldFor(mm);
}
