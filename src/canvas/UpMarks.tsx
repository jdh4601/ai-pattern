import type { Pattern } from '../shared/pattern';
import { computePatternBounds, sheetToScreen, type Viewport } from './viewport';
import styles from './PatternCanvas.module.css';

/** Narrower pieces, in pixels, have no room for the arrow next to the word. An arrow alone would look like a notch. */
const ROOM_FOR_ARROW = 36;
const MARK_HEIGHT = 14;
const MARK_PAD = 4;
/** Marks of neighbouring pieces move up by one line until they stand free. */
const MAX_MARK_ROWS = 6;

export interface UpMarkItem {
  readonly pieceId: string;
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly isUnknown: boolean;
  readonly rect: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
}

function markRect(x: number, baselineY: number, halfW: number): UpMarkItem['rect'] {
  return {
    left: x - halfW - MARK_PAD,
    top: baselineY - MARK_HEIGHT - MARK_PAD,
    right: x + halfW + MARK_PAD,
    bottom: baselineY + MARK_PAD,
  };
}

const isCovering = (a: UpMarkItem['rect'], b: UpMarkItem['rect']): boolean =>
  a.left < b.right && a.right > b.left && a.top + MARK_PAD * 2 < b.bottom && a.bottom > b.top + MARK_PAD * 2;

function freePlace(
  mark: Omit<UpMarkItem, 'y' | 'rect'>,
  halfW: number,
  baselineY: number,
  placed: readonly UpMarkItem[],
): UpMarkItem {
  const rows = Array.from({ length: MAX_MARK_ROWS }, (_, row) => baselineY - row * MARK_HEIGHT);
  const y = rows.find((rowY) => !placed.some(({ rect }) => isCovering(markRect(mark.x, rowY, halfW), rect))) ?? baselineY;
  return { ...mark, y, rect: markRect(mark.x, y, halfW) };
}

export function computeUpMarkItems(pattern: Pattern, viewport: Viewport): readonly UpMarkItem[] {
  const items: UpMarkItem[] = [];
  for (const piece of pattern.pieces) {
    if (!piece.up || piece.role === 'collar' || piece.kind === 'collar') continue;
    const isUnknown = piece.upSource === 'guess' || piece.upSource === 'convention';
    const bounds = computePatternBounds({ ...pattern, pieces: [piece] });
    if (!bounds || (isUnknown && piece.kind === 'auxiliary')) continue;
    const { x, y } = sheetToScreen({ x: bounds.x + bounds.width / 2, y: bounds.y }, viewport);
    const arrow = bounds.width * viewport.scale >= ROOM_FOR_ARROW ? '▲ ' : '';
    const text = isUnknown ? '방향 확인 필요' : `${arrow}위`;
    const halfW = isUnknown ? 40 : arrow ? 18 : 10;
    items.push(freePlace({ pieceId: piece.id, x, text, isUnknown }, halfW, y - 6, items));
  }
  return items;
}

/** Pieces are always drawn with their upper end at the top. The mark tells whether that end is known.
 * A small part whose direction is not known has no mark: the button for the state of the pieces counts these. */
export function UpMarks({ pattern, viewport }: { readonly pattern: Pattern; readonly viewport: Viewport }) {
  const items = computeUpMarkItems(pattern, viewport);
  return (
    <g data-part="up-marks">
      {items.map((item) => (
        <text
          key={item.pieceId}
          data-part="up-mark"
          x={item.x}
          y={item.y}
          textAnchor="middle"
          className={item.isUnknown ? styles.unknownUp : styles.up}
        >
          {item.text}
        </text>
      ))}
    </g>
  );
}
