import type { Pattern } from '../shared/pattern';
import { arrangeForPreview } from './preview-layout';
import { computePatternBounds } from './viewport';

const box = (width: number, height: number) => [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }];
const pattern = (sizes: readonly (readonly [number, number])[]): Pattern => ({
  styleName: '', units: 'mm', size: 'M', sizes: ['M'],
  pieces: sizes.map(([w, h], i) => ({ id: `p${i}`, name: '', role: null, outline: box(w, h), edges: [], internalLines: [], grainline: null, notches: [] })),
  // One long row that is upside down, as DXF points have y pointing up.
  placements: sizes.map((_, i) => ({ pieceId: `p${i}`, matrix: { a: 1, b: 0, c: 0, d: -1, e: i * 1000, f: 700 } })),
});
const boxes = (arranged: Pattern) => arranged.pieces.map((piece) => computePatternBounds({ ...arranged, pieces: [piece] })!);

test('pieces in one long row are wrapped to fill the preview, without overlap or resizing', () => {
  const before = pattern([[500, 700], [500, 700], [400, 600], [300, 50], [300, 50], [200, 100]]);
  const after = arrangeForPreview(before, 1.3);
  const { width, height } = computePatternBounds(after)!;
  expect(width / height).toBeGreaterThan(0.8);
  expect(width / height).toBeLessThan(2.2);
  const placed = boxes(after);
  expect(placed.map((b) => [b.width, b.height])).toEqual(boxes(before).map((b) => [b.width, b.height]));
  placed.forEach((a, i) => placed.slice(i + 1).forEach((b) => {
    const apart = a.x + a.width < b.x || b.x + b.width < a.x || a.y + a.height < b.y || b.y + b.height < a.y;
    expect(apart).toBe(true);
  }));
});

test('a single piece and an empty pattern are kept', () => {
  expect(boxes(arrangeForPreview(pattern([[10, 20]]), 1.3))).toMatchObject([{ width: 10, height: 20 }]);
  expect(arrangeForPreview(pattern([]), 1.3).placements).toEqual([]);
});
