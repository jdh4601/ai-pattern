import type { SymptomAnalysis } from '../shared/ai';
import type { PatternEngine, PatternSession, SolutionPreview } from '../shared/pattern';
import { err, ok } from '../shared/result';
import { restoreStep, toSnapshot } from './conversation';
import { initialState, type AppState } from './state';

const analysis: SymptomAnalysis = { conversationTitle: '카라 처짐', evidence: [], symptoms: [{ id: 'seam-wavy', reason: '' }] };
const question = { text: '카라가 처져요', selectionLabels: ['앞목둘레'], attachments: [] };
const edges = [{ pieceId: 'p', edgeId: '1' }];
const session = { source: 'current' } as PatternSession;
const adjustment = { kind: 'narrow-neck', mm: 5 } as const;
const preview = { adjustment, before: session, after: session } as SolutionPreview;
const document = { id: 'd', fileName: 'polo.dxf', session };
const engine = { preview: jest.fn(() => ok(preview)) } as unknown as jest.Mocked<Pick<PatternEngine, 'preview'>>;
const solutions = { name: 'solutions' as const, question, analysis, cards: [{ preview, reason: '넓음' }], index: 0 };
const roundTrip = (state: AppState) => JSON.parse(JSON.stringify(toSnapshot(state, edges))) as unknown;

test('a conversation without an answer is not saved', () => {
  expect(toSnapshot({ ...initialState, document }, edges)).toBeNull();
});

test('solutions are recalculated on the pattern that is open now', () => {
  const saved = roundTrip({ ...initialState, document, step: solutions });
  expect(JSON.stringify(saved)).not.toContain('current');
  expect(restoreStep(engine, document, saved)).toEqual(ok({ step: solutions, edges }));
  expect(engine.preview).toHaveBeenCalledWith(session, adjustment);
});

test('an applied solution reopens as a solution, because the open pattern may not include it', () => {
  const restored = restoreStep(engine, document, roundTrip({ ...initialState, document, step: { name: 'applied', from: solutions } }));
  expect(restored.ok && restored.value.step.name).toBe('solutions');
});

test('solutions that no longer fit fall back to the symptoms', () => {
  const failing = { preview: () => err({ code: 'invalid-geometry', message: '' } as const) };
  const restored = restoreStep(failing, document, roundTrip({ ...initialState, document, step: solutions }));
  expect(restored.ok && restored.value.step.name).toBe('symptoms');
});

test('a conversation about another file asks for that file', () => {
  const saved = roundTrip({ ...initialState, document, step: solutions });
  const restored = restoreStep(engine, { ...document, fileName: 'tee.dxf' }, saved);
  expect(!restored.ok && restored.error).toContain('polo.dxf');
});

test('a damaged record is reported', () => {
  expect(restoreStep(engine, document, { version: 9 }).ok).toBe(false);
});
