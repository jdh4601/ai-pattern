import type { PatternEngine, PatternPiece, PatternSession, UpDirection } from '../shared/pattern';
import { describeAbilities, describeRefusals } from './abilities';

export interface PieceState {
  piece: PatternPiece;
  /** The changes that work on this piece, as Korean names. */
  changes: readonly string[];
  /** Why the piece cannot be changed. */
  reason: string | null;
  /** Changes of the shoulder and balance that do not work, one entry for each message of the engine. */
  refused: readonly { changes: readonly string[]; reason: string }[];
  needsDirection: boolean;
  /** There is a reason for the direction on screen, and it only has to be confirmed. */
  isSuggested: boolean;
  /** False when the neck proves the direction, or when it would make no difference. */
  canTurn: boolean;
}

const NO_ROOM = '노치나 내부선을 피해 기장을 바꿀 자리가 없습니다.';
/** Small enough to work wherever any change does. */
const TRIAL_MM = 1;
const NO_NECK = '목둘레를 잴 수 없어 카라를 수정할 수 없습니다.';
const isBlockedByDirection = ({ blocked }: PatternPiece) => blocked?.kind === 'direction';
/** Pockets, plackets and interlinings are counted apart, because the main pieces can be changed without them. */
export function countUnknownDirections({ pattern }: PatternSession): { main: number; auxiliary: number } {
  const unknown = pattern.pieces.filter(isBlockedByDirection);
  const auxiliary = unknown.filter(({ kind }) => kind === 'auxiliary').length;
  return { main: unknown.length - auxiliary, auxiliary };
}

export function pieceStates(engine: Pick<PatternEngine, 'preview'>, session: PatternSession): readonly PieceState[] {
  const { armhole = [], bodyWidthPieces = [], sleeveWidthPieces = [], sleeveCapPieces = [] } = describeAbilities(engine, session);
  const hasNeck = session.measurements.ok;
  const refusals = describeRefusals(engine, session);
  return session.pattern.pieces.map((piece) => {
    const { name, role, blocked, canChangeLength, upSource, upHint } = piece;
    const isIn = (rows: readonly { label: string }[]) => rows.some(({ label }) => label === name);
    const hasRoom = canChangeLength === true && [-TRIAL_MM, TRIAL_MM].some((mm) =>
      engine.preview(session, { kind: 'change-length', mm, pieceNames: [name] }).ok);
    const changes = [
      ...(hasRoom ? ['기장'] : []),
      ...(hasNeck && role && role !== 'other' ? ['목·카라'] : []),
      ...(armhole.some(({ label }) => label.startsWith(`${name} `)) ? ['암홀'] : []),
      ...(isIn(bodyWidthPieces) ? ['품'] : []),
      ...(isIn(sleeveWidthPieces) ? ['소매통'] : []),
      ...(sleeveCapPieces.includes(name) ? ['소매산 높이'] : []),
    ];
    const reason = changes.length > 0 ? null : role === 'collar' || piece.kind === 'collar' ? NO_NECK : blocked?.message ?? (canChangeLength ? NO_ROOM : null);
    const needsDirection = isBlockedByDirection(piece);
    const own = refusals.filter((refusal) => refusal.piece === name);
    const refused = [...new Set(own.map((refusal) => refusal.reason))]
      .map((message) => ({ changes: own.filter((refusal) => refusal.reason === message).map(({ change }) => change), reason: message }));
    return { piece, changes, reason, refused, needsDirection, isSuggested: needsDirection && (upSource === 'convention' || upHint !== undefined), canTurn: needsDirection || (hasRoom && upSource !== 'neck') };
  });
}

/** The direction in the file that is up on the screen, or the opposite one. */
export function directionOf({ up = { x: 0, y: 1 } }: PatternPiece, isTurned: boolean): UpDirection {
  const sign = isTurned ? -1 : 1;
  if (Math.abs(up.x) > Math.abs(up.y)) return up.x * sign > 0 ? 'right' : 'left';
  return up.y * sign > 0 ? 'up' : 'down';
}
