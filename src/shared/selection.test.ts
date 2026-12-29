import { NO_SELECTION, selectedEdges } from './selection';

const neck = { pieceId: 'front', edgeId: 'neck' };
const hem = { pieceId: 'front', edgeId: 'hem' };

test('lines of overlapping areas are listed once, in the order they were selected', () => {
  expect(selectedEdges({ areas: [{ area: null, edges: [neck] }, { area: null, edges: [hem, { ...neck }] }] })).toEqual([neck, hem]);
  expect(selectedEdges(NO_SELECTION)).toEqual([]);
});
