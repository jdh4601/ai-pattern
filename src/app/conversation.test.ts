import type { SymptomAnalysis } from '../shared/ai';
import type { PatternEngine, PatternSession, SolutionPreview } from '../shared/pattern';
import { err, ok } from '../shared/result';
import { restoreStep, toSnapshot } from './conversation';
import { initialState, type AppState } from './state';

const analysis: SymptomAnalysis = {
  conversationTitle: '카라 처짐',
  heading: '카라 진단',
  intro: '진단 요약',
  evidence: [],
  symptoms: [{ id: 'neck-tension', title: '목둘레 당김', summary: '당김', checkPoint: '확인', canModify: true }],
};
const edges = [{ pieceId: 'p', edgeId: '1' }];
const question = { text: '카라가 처져요', selectionLabels: ['앞목둘레'], attachments: [], edges, lostAttachments: [] };
const session = { source: 'current' } as PatternSession;
const adjustment = { kind: 'narrow-neck', mm: 5 } as const;
const preview = { adjustment, before: session, after: session } as SolutionPreview;
const document = { id: 'd', fileName: 'polo.dxf', session };
const engine = { preview: jest.fn(() => ok(preview)) } as unknown as jest.Mocked<Pick<PatternEngine, 'preview'>>;
const solutions = {
  name: 'solutions' as const,
  question,
  analysis,
  summary: '요약',
  cards: [{
    preview,
    title: '목너비 축소',
    guide: '목둘레 차이를 줄입니다',
    description: ['옆목점을 안쪽으로 옮깁니다.'],
    appliedSummary: '목너비를 줄였습니다.',
    reason: '넓음',
  }],
  index: 0,
  evidence: [],
};
const roundTrip = (state: AppState) => JSON.parse(JSON.stringify(toSnapshot(state))) as unknown;

test('a conversation without an answer is not saved', () => {
  expect(toSnapshot({ ...initialState, document })).toBeNull();
});

test('solutions are recalculated on the pattern that is open now', () => {
  const saved = roundTrip({ ...initialState, document, step: solutions });
  expect(JSON.stringify(saved)).not.toContain('current');
  expect(restoreStep(engine, document, saved)).toEqual(ok(solutions));
  expect(engine.preview).toHaveBeenCalledWith(session, adjustment);
});

test('an applied solution reopens as a solution, because the open pattern may not include it', () => {
  const restored = restoreStep(engine, document, roundTrip({ ...initialState, document, step: { name: 'applied', from: solutions } }));
  expect(restored.ok && restored.value.name).toBe('solutions');
});

test('solutions that no longer fit fall back to the symptoms', () => {
  const failing = { preview: () => err({ code: 'invalid-geometry', message: '' } as const) };
  const restored = restoreStep(failing, document, roundTrip({ ...initialState, document, step: solutions }));
  expect(restored.ok && restored.value.name).toBe('symptoms');
});

test('a conversation about another file asks for that file', () => {
  const saved = roundTrip({ ...initialState, document, step: solutions });
  const restored = restoreStep(engine, { ...document, fileName: 'tee.dxf' }, saved);
  expect(!restored.ok && restored.error).toContain('polo.dxf');
});

test('a damaged record is reported', () => {
  expect(restoreStep(engine, document, { version: 9 }).ok).toBe(false);
});
