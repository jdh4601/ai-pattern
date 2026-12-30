import type { SolutionCard } from '../shared/ui';
import { compareGroups, compareMeasurements, compareDrawings } from './compare-layout';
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
