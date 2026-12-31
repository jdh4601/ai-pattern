import type { Adjustment, Pattern } from '../../shared/pattern';
import { isBody, isSleeve } from './armhole-shape';

function namesOf(adjustment: Adjustment): readonly string[] {
  if ('pieceNames' in adjustment) return adjustment.pieceNames;
  if (adjustment.kind === 'change-width') return adjustment.pieces.map(({ pieceName }) => pieceName);
  if (adjustment.kind !== 'change-armhole') return [];
  return [...adjustment.armholes ?? [], ...adjustment.sleeveCaps ?? []].map(({ pieceName }) => pieceName);
}

/** The reason that the user can act on, when a change was refused because of one piece. */
export function refusalOf(pattern: Pattern, adjustment: Adjustment): string | null {
  if (!adjustment) return null; // proposals of the AI arrive unchecked
  const names = namesOf(adjustment);
  const unreadable = pattern.unreadable?.find(({ name }) => names.includes(name));
  if (unreadable) return `‘${unreadable.name}’ 조각을 바꿀 수 없습니다. ${unreadable.message}`;
  const isShapeChange = 'pieceNames' in adjustment ? adjustment.kind !== 'change-length' : adjustment.kind === 'change-armhole' || adjustment.kind === 'change-width';
  if (!isShapeChange) return null;
  const unconfirmed = pattern.pieces.filter((piece) => piece.blocked?.kind === 'direction' &&
    (names.length > 0 ? names.includes(piece.name) : isBody(piece) || isSleeve(piece)));
  if (!unconfirmed.length) return null;
  return `${unconfirmed.map(({ name }) => `‘${name}’`).join(', ')} 조각의 위아래를 먼저 확인해 주세요.`;
}
