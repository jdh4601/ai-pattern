import type { SymptomAnalysis } from '../shared/ai';
import type { PatternSession, SolutionPreview } from '../shared/pattern';
import { initialState, reduce, type AppAction, type AppState } from './state';

const session = (source: string) => ({ source }) as PatternSession;
const original = session('original');
const preview = (source: string) => ({ before: original, after: session(source) }) as SolutionPreview;
const cards = ['one', 'two', 'three'].map((name) => ({
  preview: preview(name),
  title: `${name} 제목`,
  guide: `${name} 안내`,
  description: [`${name} 설명`],
  appliedSummary: `${name} 적용됨`,
  reason: name,
}));
const analysis: SymptomAnalysis = {
  conversationTitle: '카라 처짐',
  heading: '카라 진단',
  intro: '진단 요약',
  symptoms: [{ id: 'neck-tension', title: '목둘레 당김', summary: '당김', checkPoint: '확인', canModify: true }],
  evidence: [],
};
const area = { x: 0, y: 0, width: 1, height: 1 };
const edges = [{ pieceId: 'front', edgeId: 'neck' }];

const run = (actions: readonly AppAction[], from: AppState = initialState): AppState => actions.reduce(reduce, from);
const opened: AppAction = { type: 'opened', documentId: 'd1', fileName: 'polo.dxf', session: original };
const composed = run([opened, { type: 'select', selection: { area, edges } }, { type: 'draft-text', text: '카라가 처져요' }]);
const sent: AppAction = { type: 'send', requestId: 'r1', conversationId: 'c1', selectionLabels: ['앞목둘레'] };
const symptoms = run([sent, { type: 'analyzed', requestId: 'r1', analysis }], composed);
const solutions = run([
  { type: 'propose', requestId: 'r2', symptomId: 'neck-tension' },
  { type: 'proposed', requestId: 'r2', summary: '요약', cards, evidence: [] },
], symptoms);

describe('asking', () => {
  test('sending clears the input and selection immediately and keeps them empty on success', () => {
    const pending = run([sent], composed);
    expect(pending.step).toMatchObject({ name: 'analyzing', question: { text: '카라가 처져요', selectionLabels: ['앞목둘레'] } });
    expect(pending.draft).toEqual({ text: '', attachments: [] });
    expect(pending.selection.edges).toEqual([]);

    expect(symptoms.step).toMatchObject({ name: 'symptoms', question: { text: '카라가 처져요', selectionLabels: ['앞목둘레'] } });
    expect(symptoms.draft.text).toBe('');
    expect(symptoms.title).toBe('카라 처짐');
    expect(symptoms.selection.edges).toEqual([]);
    expect(symptoms.step).toMatchObject({ question: { edges } });
  });

  test('a failure returns to the previous step, keeps the draft and shows the error', () => {
    const error = { code: 'connection-failed', message: '연결 실패' } as const;
    const failed = run([sent, { type: 'ai-failed', requestId: 'r1', error }], composed);
    expect(failed.step.name).toBe('compose');
    expect(failed.draft.text).toBe('카라가 처져요');
    expect(failed.selection.edges).toEqual(edges);
    expect(failed.error).toEqual(error);
  });

  test('a cancelled request shows no error', () => {
    const cancelled = run([sent, { type: 'ai-failed', requestId: 'r1', error: { code: 'cancelled', message: '' } }], composed);
    expect(cancelled.step.name).toBe('compose');
    expect(cancelled.error).toBeNull();
  });

  test('a late answer to an older request is ignored', () => {
    const pending = run([sent], composed);
    expect(reduce(pending, { type: 'analyzed', requestId: 'old', analysis })).toBe(pending);
  });

  test('sending does nothing without a pattern or a question', () => {
    expect(reduce(initialState, sent)).toBe(initialState);
    const blank = run([opened, { type: 'draft-text', text: '  ' }]);
    expect(reduce(blank, sent)).toBe(blank);
  });

  test('a failed follow-up keeps the solutions that were on screen', () => {
    const asked = run([{ type: 'draft-text', text: '조금만 줄여 주세요' }, { ...sent, requestId: 'r3' }], solutions);
    const failed = reduce(asked, { type: 'ai-failed', requestId: 'r3', error: { code: 'rate-limited', message: '' } });
    expect(failed.step).toEqual(solutions.step);
  });
});

describe('a failed proposal', () => {
  const proposing = reduce(symptoms, { type: 'propose', requestId: 'r2', symptomId: 'collar-gap' });
  const fail = (code: 'rate-limited' | 'cancelled') =>
    reduce(proposing, { type: 'ai-failed', requestId: 'r2', error: { code, message: '' } });

  test('remembers which diagnosis was chosen, so that the same one is asked again', () => {
    expect(fail('rate-limited')).toMatchObject({ step: { name: 'symptoms' }, failedSymptomId: 'collar-gap' });
  });

  test('is forgotten when it was cancelled, asked again or left behind', () => {
    expect(fail('cancelled').failedSymptomId).toBeNull();
    const failed = fail('rate-limited');
    expect(reduce(failed, { type: 'propose', requestId: 'r3', symptomId: 'collar-gap' }).failedSymptomId).toBeNull();
    expect(reduce(failed, { type: 'new-conversation' }).failedSymptomId).toBeNull();
    expect(run([{ type: 'draft-text', text: '다른 질문' }, sent], failed).failedSymptomId).toBeNull();
  });
});

test('the applied amount is kept with the turn for follow-up questions, and undo removes it', () => {
  const adjustment = { kind: 'raise-front-neck', mm: 7 } as const;
  const card = { ...cards[0]!, preview: { ...cards[0]!.preview, adjustment } };
  const applied = run([
    { type: 'propose', requestId: 'r2', symptomId: 'neck-tension' },
    { type: 'proposed', requestId: 'r2', summary: '', cards: [card], evidence: [] },
    { type: 'apply' },
  ], symptoms);
  expect(applied.turns).toMatchObject([{ appliedTitle: 'one 제목', appliedAdjustment: adjustment }]);
  expect(reduce(applied, { type: 'undo' }).turns[0]).not.toHaveProperty('appliedAdjustment');
});

describe('solutions', () => {
  test('the index stays inside the three solutions', () => {
    expect(run([{ type: 'solution-index', index: 9 }], solutions).step).toMatchObject({ index: 2 });
    expect(run([{ type: 'solution-index', index: -1 }], solutions).step).toMatchObject({ index: 0 });
  });

  test('back returns to the symptoms', () => {
    expect(reduce(solutions, { type: 'back' }).step).toEqual(symptoms.step);
  });

  test('applying replaces the pattern, and undo returns to the same solution', () => {
    const applied = run([{ type: 'solution-index', index: 1 }, { type: 'apply' }], solutions);
    expect(applied.step.name).toBe('applied');
    expect(applied.document?.session.source).toBe('two');
    const undone = reduce(applied, { type: 'undo' });
    expect(undone.document?.session).toBe(original);
    expect(undone.step).toMatchObject({ name: 'solutions', index: 1 });
    expect(reduce(undone, { type: 'redo' })).toMatchObject({ document: { session: { source: 'two' } }, step: { name: 'applied' } });
  });

  test('applying another solution after undo drops the redo history', () => {
    const undone = run([{ type: 'apply' }, { type: 'undo' }], solutions);
    const other = run([{ type: 'solution-index', index: 2 }, { type: 'apply' }], undone);
    expect(reduce(other, { type: 'redo' })).toBe(other);
  });

  test('undo does nothing while a request is running', () => {
    const applied = reduce(solutions, { type: 'apply' });
    const pending = run([{ type: 'draft-text', text: '더 줄여 주세요' }, sent], applied);
    expect(reduce(pending, { type: 'undo' })).toBe(pending);
  });
});

test('a new conversation keeps the pattern and its undo history', () => {
  const next = run([{ type: 'apply' }, { type: 'new-conversation' }], solutions);
  expect(next.step.name).toBe('compose');
  expect(next.document?.session.source).toBe('one');
  expect(reduce(next, { type: 'undo' }).document?.session).toBe(original);
});

test('opening the first file preserves any draft text and attachments already entered', () => {
  const withDraft = run([
    { type: 'draft-text', text: '카라가 처져요' },
    { type: 'attached', attachments: [{ id: 'a1', name: 'memo.txt', kind: 'text', bytes: 10 }] },
  ]);
  const next = reduce(withDraft, opened);
  expect(next.document?.id).toBe('d1');
  expect(next.draft).toEqual({
    text: '카라가 처져요',
    attachments: [{ id: 'a1', name: 'memo.txt', kind: 'text', bytes: 10 }],
  });
});

test('opening another file starts over', () => {
  const next = reduce(solutions, { ...opened, documentId: 'd2' });
  expect(next).toMatchObject({ document: { id: 'd2' }, step: { name: 'compose' }, past: [], future: [] });
});
