import type { SolutionCard } from '../shared/ui';
import { compareDrawings, compareGroupRows, compareGroups, compareMeasurements } from './compare-layout';
import { createCollarMatchPreview, createNeckRaisePreview, createSampleSession } from './test-fixture';

const before = createSampleSession();
export function comparisonCard(index: number): SolutionCard {
  const preview = createNeckRaisePreview(before);
  return { title: `앞목 ${index + 1}mm 올리기`, guide: '', description: [], appliedSummary: '', reason: null,
    preview: { ...preview, adjustment: { kind: 'raise-front-neck', mm: index + 1 } } };
}

test('groups adjustment amounts without losing the original indices, including all 20 cards', () => {
  const cards = Array.from({ length: 20 }, (_, i) => comparisonCard(i));
  cards[2] = { ...cards[2]!, title: '카라 맞춤', preview: createCollarMatchPreview(before) };
  const groups = compareGroups(cards);
  expect(groups.map(group => group.entries.length)).toEqual([19, 1]);
  expect(groups[0]?.title).toBe('앞목 올리기 · 19개 조정량');
  expect(groups[0]?.entries.map(entry => entry.index)).not.toContain(2);
  expect(groups[1]?.entries[0]?.index).toBe(2);
});

test('includes only changes in measured values and works without neck measurements', () => {
  const preview = comparisonCard(0).preview;
  expect(compareMeasurements(preview).map(row => row.label)).toEqual(['목둘레 전체', '카라 길이', '앞목 깊이']);
  expect(compareMeasurements({ ...preview, measurementsBefore: null, measurementsAfter: null,
    pieceLengths: [{ name: '앞판', before: 720, after: 710 }] })).toEqual([{ label: '앞판 기장', before: '72.0', after: '71.0' }]);
  expect(compareMeasurements({ ...preview, measurementsBefore: null, measurementsAfter: null })).toEqual([]);
});

test('uses the same piece window across different solutions and includes every changed piece', () => {
  const cards = [comparisonCard(0), { ...comparisonCard(1), preview: createCollarMatchPreview(before) }];
  const { drawings, windows } = compareDrawings(cards);
  expect(drawings[0]?.map(piece => piece.diff.pieceId)).toEqual(['front', 'collar']);
  expect(drawings[1]?.map(piece => piece.diff.pieceId)).toEqual(['collar']);
  expect(windows.get('collar')).toBeDefined();
  expect(windows.get('front')).toBeDefined();
});

test('groups compound changes by their ordered steps and target pieces', () => {
  const cards = Array.from({ length: 4 }, (_, index): SolutionCard => {
    const card = comparisonCard(index);
    const shoulder = { kind: 'change-shoulder-slope' as const, mm: 2 + index, pieceNames: ['front'] };
    const balance = { kind: 'change-body-balance' as const, mm: 3 + index, pieceNames: [index === 3 ? 'back' : 'front'] };
    return { ...card, preview: { ...card.preview, adjustment: { kind: 'compound', steps: index === 2 ? [balance, shoulder] : [shoulder, balance] } } };
  });
  expect(compareGroups(cards).map(group => group.entries.map(entry => entry.index))).toEqual([[0, 1], [2], [3]]);
});

test('gives a piece one size for every card, so that its scale is the same everywhere', () => {
  const cards = [comparisonCard(0), { ...comparisonCard(1), preview: createCollarMatchPreview(before) }];
  // The collar is alone in the second card, but shares the first one with the front.
  expect([...compareDrawings(cards).sizes]).toEqual([['front', 'half'], ['collar', 'half']]);
  expect(compareDrawings([cards[1]!]).sizes.get('collar')).toBe('full');
});

test('draws a wide change alone on its row as a wide window, not a square', () => {
  const { windows } = compareDrawings([{ ...comparisonCard(0), preview: createCollarMatchPreview(before) }]);
  const window = windows.get('collar')!;
  expect(window.width / window.height).toBeGreaterThanOrEqual(1.5);
});

test('says how much each value changed when amounts of one group round to the same text', () => {
  const measurements = comparisonCard(0).preview.measurementsBefore!;
  const card = (index: number, collarLength: number) => {
    const { preview } = comparisonCard(index);
    return { ...comparisonCard(index), preview: { ...preview, measurementsAfter: { ...measurements, collarLength } } };
  };
  const cards = [card(0, measurements.collarLength - 2), card(1, measurements.collarLength - 2.4)];
  const changes = compareGroupRows(cards).map(rows => rows.find(row => row.label === '카라 길이'));
  expect(changes[0]?.after).toBe(changes[1]?.after);
  expect(changes.map(row => row?.change)).toEqual(['−2.0mm', '−2.4mm']);
  expect(compareGroupRows([cards[0]!])[0]?.every(row => row.change === undefined)).toBe(true);
});
