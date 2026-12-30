import type { Pattern } from '../shared/pattern';
import { computePatternBounds, sheetToScreen, type Viewport } from './viewport';
import styles from './PatternCanvas.module.css';

/** Narrower pieces, in pixels, have no room for the arrow next to the word. An arrow alone would look like a notch. */
const ROOM_FOR_ARROW = 36;

/** Pieces are always drawn with their upper end at the top. The mark tells whether that end is known. */
export function UpMarks({ pattern, viewport }: { readonly pattern: Pattern; readonly viewport: Viewport }) {
  return (
    <g data-part="up-marks">
      {pattern.pieces.filter(({ up, role, kind }) => up && role !== 'collar' && kind !== 'collar').map((piece) => {
        const bounds = computePatternBounds({ ...pattern, pieces: [piece] });
        if (!bounds) return null;
        const { x, y } = sheetToScreen({ x: bounds.x + bounds.width / 2, y: bounds.y }, viewport);
        const isUnknown = piece.upSource === 'guess' || piece.upSource === 'convention';
        const arrow = bounds.width * viewport.scale >= ROOM_FOR_ARROW ? '▲ ' : '';
        return (
          <text key={piece.id} data-part="up-mark" x={x} y={y - 6} textAnchor="middle" className={isUnknown ? styles.unknownUp : styles.up}>
            {`${arrow}위${isUnknown ? '?' : ''}`}
          </text>
        );
      })}
    </g>
  );
}
