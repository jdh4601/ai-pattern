import type { PatternEngine, PatternPiece, PatternSession, UpDirection } from '../shared/pattern';
import { describeAbilities } from './abilities';

export interface PieceState {
  piece: PatternPiece;
  /** The changes that work on this piece, as Korean names. */
  changes: readonly string[];
  /** Why the piece cannot be changed. */
  reason: string | null;
  needsDirection: boolean;
  /** False when the neck proves the direction, or when it would make no difference. */
  canTurn: boolean;
}

const NO_NECK = '목둘레를 잴 수 없어 카라를 수정할 수 없습니다.';
const isBlockedByDirection = ({ blocked }: PatternPiece) => blocked?.kind === 'direction';
export const countUnknownDirections = ({ pattern }: PatternSession): number => pattern.pieces.filter(isBlockedByDirection).length;

export function pieceStates(engine: Pick<PatternEngine, 'preview'>, session: PatternSession): readonly PieceState[] {
  const { armhole = [], bodyWidthPieces = [], sleeveWidthPieces = [] } = describeAbilities(engine, session);
  const hasNeck = session.measurements.ok;
  return session.pattern.pieces.map((piece) => {
    const { name, role, blocked, canChangeLength, upSource } = piece;
    const isIn = (rows: readonly { label: string }[]) => rows.some(({ label }) => label === name);
    const changes = [
      ...(canChangeLength ? ['기장'] : []),
      ...(hasNeck && role && role !== 'other' ? ['목·카라'] : []),
      ...(armhole.some(({ label }) => label.startsWith(`${name} `)) ? ['암홀'] : []),
      ...(isIn(bodyWidthPieces) ? ['품'] : []),
      ...(isIn(sleeveWidthPieces) ? ['소매통'] : []),
    ];
    const reason = changes.length > 0 ? null : role === 'collar' ? NO_NECK : blocked?.message ?? null;
    const needsDirection = isBlockedByDirection(piece);
    return { piece, changes, reason, needsDirection, canTurn: needsDirection || (canChangeLength === true && upSource !== 'neck') };
  });
}

/** The direction in the file that is up on the screen, or the opposite one. */
export function directionOf({ up = { x: 0, y: 1 } }: PatternPiece, isTurned: boolean): UpDirection {
  const sign = isTurned ? -1 : 1;
  if (Math.abs(up.x) > Math.abs(up.y)) return up.x * sign > 0 ? 'right' : 'left';
  return up.y * sign > 0 ? 'up' : 'down';
}
