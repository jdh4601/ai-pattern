import type { SymptomAnalysis } from '../shared/ai';
import { selectedEdges } from '../shared/selection';
import type { PatternSession, SolutionPreview } from '../shared/pattern';
import { initialState, reduce, type AppAction, type AppState } from './state';

const session = (source: string) => ({ source }) as PatternSession;
const original = session('original');
const preview = (source: string) => ({ before: original, after: session(source), adjustment: { kind: 'raise-front-neck', mm: 5 } }) as SolutionPreview;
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

let nextVersion = 0;
const applyAction = () => ({ type: 'apply' as const, versionId: `test-${++nextVersion}`, createdAt: '2026-12-28T00:00:00Z' });

const run = (actions: readonly AppAction[], from: AppState = initialState): AppState => actions.reduce(reduce, from);
const opened: AppAction = { type: 'opened', documentId: 'd1', fileName: 'polo.dxf', session: original };
const composed = run([opened, { type: 'select', selection: { areas: [{ area, edges }] } }, { type: 'draft-text', text: '카라가 처져요' }]);
const sent: AppAction = { type: 'send', requestId: 'r1', conversationId: 'c1', selectionLabels: ['앞목둘레'] };
const symptoms = run([sent, { type: 'analyzed', requestId: 'r1', analysis }], composed);
const solutions = run([
  { type: 'propose', requestId: 'r2', symptomId: 'neck-tension' },
  { type: 'proposed', requestId: 'r2', summary: '요약', cards, evidence: [] },
], symptoms);

describe('selecting several areas', () => {
  const hem = [{ pieceId: 'front', edgeId: 'hem' }];
  const both = run([{ type: 'select', selection: { areas: [{ area, edges }, { area, edges: [...hem, ...edges] }] } }], composed);

  test('one area is removed without the others', () => {
    expect(reduce(both, { type: 'selection-removed', index: 0 }).selection.areas).toEqual([{ area, edges: [...hem, ...edges] }]);
  });

  test('the question carries the lines of every area once, records the area count, and a failure brings the areas back', () => {
    const pending = reduce(both, sent);
    expect(pending.step).toMatchObject({ question: { edges: [...edges, ...hem], selectionCount: 2 } });
    const failed = reduce(pending, { type: 'ai-failed', requestId: 'r1', error: { code: 'connection-failed', message: '' } });
    expect(failed.selection).toEqual(both.selection);
  });

  test('sending records 0 selectionCount without areas and keeps selectionCount when lines have no labels', () => {
    const plain = run([opened, { type: 'draft-text', text: '일반 질문' }, { ...sent, selectionLabels: [] }]);
    expect(plain.step).toMatchObject({ question: { selectionCount: 0 } });
    const unnamed = reduce(both, { ...sent, selectionLabels: [] });
    expect(unnamed.step).toMatchObject({ question: { selectionCount: 2, selectionLabels: [] } });
  });
});

describe('asking', () => {
  test('sending clears the input and selection immediately and keeps them empty on success', () => {
    const pending = run([sent], composed);
    expect(pending.step).toMatchObject({ name: 'analyzing', question: { text: '카라가 처져요', selectionLabels: ['앞목둘레'] } });
    expect(pending.draft).toEqual({ text: '', attachments: [] });
    expect(pending.selection.areas).toEqual([]);

    expect(symptoms.step).toMatchObject({ name: 'symptoms', question: { text: '카라가 처져요', selectionLabels: ['앞목둘레'] } });
    expect(symptoms.draft.text).toBe('');
    expect(symptoms.title).toBe('카라 처짐');
    expect(symptoms.selection.areas).toEqual([]);
    expect(symptoms.step).toMatchObject({ question: { edges } });
  });

  test('a failure returns to the previous step, keeps the draft and shows the error', () => {
    const error = { code: 'connection-failed', message: '연결 실패' } as const;
    const failed = run([sent, { type: 'ai-failed', requestId: 'r1', error }], composed);
    expect(failed.step.name).toBe('compose');
    expect(failed.draft.text).toBe('카라가 처져요');
    expect(selectedEdges(failed.selection)).toEqual(edges);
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
    applyAction(),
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
    const applied = run([{ type: 'solution-index', index: 1 }, applyAction()], solutions);
    expect(applied.step.name).toBe('applied');
    expect(applied.document?.session.source).toBe('two');
    const undone = reduce(applied, { type: 'undo' });
    expect(undone.document?.session).toBe(original);
    expect(undone.step).toMatchObject({ name: 'solutions', index: 1 });
    expect(reduce(undone, { type: 'redo' })).toMatchObject({ document: { session: { source: 'two' } }, step: { name: 'applied' } });
  });

  test('applying another solution after undo keeps the earlier branch without redoing it from the new child', () => {
    const undone = run([applyAction(), { type: 'undo' }], solutions);
    const other = run([{ type: 'solution-index', index: 2 }, applyAction()], undone);
    expect(reduce(other, { type: 'redo' })).toBe(other);
  });

  test('undo does nothing while a request is running', () => {
    const applied = reduce(solutions, applyAction());
    const pending = run([{ type: 'draft-text', text: '더 줄여 주세요' }, sent], applied);
    expect(reduce(pending, { type: 'undo' })).toBe(pending);
  });
});

test('a new conversation keeps the pattern and its undo history', () => {
  const next = run([applyAction(), { type: 'new-conversation' }], solutions);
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
  expect(next).toMatchObject({ document: { id: 'd2' }, step: { name: 'compose' }, versionHistory: { currentId: 'original', entries: [] } });
});

describe('undo/redo and multi-turn invariants', () => {
  const chainSolutions = (state: AppState, stepName: string, n: number) => {
    const baseSession = state.document!.session;
    const nextCards = [0, 1].map((idx) => ({
      preview: {
        before: baseSession,
        after: session(`${baseSession.source}->${stepName}-${idx}`),
        adjustment: { kind: 'raise-front-neck' as const, mm: n + idx },
      } as SolutionPreview,
      title: `${stepName} ${idx}`,
      guide: '안내',
      description: ['설명'],
      appliedSummary: '적용됨',
      reason: null,
    }));
    const reqA = `ra-${n}`;
    const reqP = `rp-${n}`;
    return run([
      { type: 'draft-text', text: `질문 ${n}` },
      { type: 'send', requestId: reqA, conversationId: `c-${n}`, selectionLabels: [] },
      { type: 'analyzed', requestId: reqA, analysis: { ...analysis, conversationTitle: `대화 ${n}`, heading: `진단 ${n}` } },
      { type: 'propose', requestId: reqP, symptomId: 'neck-tension' },
      { type: 'proposed', requestId: reqP, summary: `요약 ${n}`, cards: nextCards, evidence: [] },
    ], state);
  };

  test.each([1, 2, 3])('k=%i applies followed by k undos and k redos preserves exact session, step, title, and turns', (k) => {
    const snapshots: AppState[] = [];
    let cur = run([opened]);
    for (let i = 1; i <= k; i += 1) {
      cur = chainSolutions(cur, `s${i}`, i);
      cur = reduce(cur, { type: 'solution-index', index: i % 2 });
      snapshots.push(cur);
      cur = reduce(cur, applyAction());
    }
    const finalState = cur;

    // Undo k times back to original session
    for (let i = k - 1; i >= 0; i -= 1) {
      cur = reduce(cur, { type: 'undo' });
      expect(cur.document?.session).toBe(snapshots[i]!.document?.session);
      expect(cur.step).toEqual(snapshots[i]!.step);
      expect(cur.title).toBe(snapshots[i]!.title);
      expect(cur.turns).toEqual(snapshots[i]!.turns);
    }
    expect(cur.document?.session).toBe(original);
    expect(cur.versionHistory?.currentId).toBe('original');
    expect(cur.versionHistory?.entries).toHaveLength(k);
    // Extra undo is a no-op
    expect(reduce(cur, { type: 'undo' })).toBe(cur);

    // Redo k times back to final state
    for (let i = 0; i < k; i += 1) {
      cur = reduce(cur, { type: 'redo' });
    }
    expect(cur.document?.session).toBe(finalState.document?.session);
    expect(cur.step).toEqual(finalState.step);
    expect(cur.title).toBe(finalState.title);
    expect(cur.turns).toEqual(finalState.turns);
    expect(cur.versionHistory?.currentId).toBe(finalState.versionHistory?.currentId);
    expect(cur.versionHistory?.entries).toHaveLength(k);
    // Extra redo is a no-op
    expect(reduce(cur, { type: 'redo' })).toBe(cur);
  });

  test('slices conversation turns to the most recent 6 and guards invalid transitions', () => {
    let cur = run([opened]);
    for (let i = 1; i <= 8; i += 1) {
      cur = run([
        { type: 'draft-text', text: `질문 ${i}` },
        { type: 'send', requestId: `r-${i}`, conversationId: 'c1', selectionLabels: [] },
        { type: 'analyzed', requestId: `r-${i}`, analysis: { ...analysis, heading: `진단 ${i}` } },
      ], cur);
    }
    expect(cur.turns.map((t) => t.question)).toEqual(['질문 3', '질문 4', '질문 5', '질문 6', '질문 7', '질문 8']);

    // Guarded no-op transitions
    const emptyDoc = initialState;
    expect(reduce(emptyDoc, { type: 'reidentified', session: original })).toBe(emptyDoc);
    expect(reduce(emptyDoc, { type: 'propose', requestId: 'x', symptomId: 'neck-tension' })).toBe(emptyDoc);
    expect(reduce(emptyDoc, { type: 'solution-index', index: 1 })).toBe(emptyDoc);
    expect(reduce(emptyDoc, { type: 'back' })).toBe(emptyDoc);
    expect(reduce(emptyDoc, applyAction())).toBe(emptyDoc);

    // Zero-card solutions step clamps index to 0 and ignores apply
    const zeroCards = run([
      { type: 'propose', requestId: 'z1', symptomId: 'neck-tension' },
      { type: 'proposed', requestId: 'z1', summary: '불가', cards: [], evidence: [] },
    ], symptoms);
    expect(reduce(zeroCards, { type: 'solution-index', index: 5 }).step).toMatchObject({ index: 0 });
    expect(reduce(zeroCards, applyAction())).toBe(zeroCards);
    expect(reduce(zeroCards, { type: 'back' }).step.name).toBe('symptoms');

    // Pending step blocks new-conversation and restored
    const pending = run([sent], composed);
    expect(reduce(pending, { type: 'new-conversation' })).toBe(pending);
    expect(reduce(pending, { type: 'restored', conversationId: 'c2', title: 't', step: { name: 'compose' }, turns: [], log: [] })).toBe(pending);
    // Proposed arriving during analyzing (previous !== symptoms) is ignored
    expect(reduce(pending, { type: 'proposed', requestId: 'r1', summary: 's', cards, evidence: [] })).toBe(pending);

    // Failed analyze does not overwrite a newer draft text, newer attachment, or newer selection made while waiting
    const withNewDraft = reduce(pending, { type: 'draft-text', text: '새 입력' });
    const failed = reduce(withNewDraft, { type: 'ai-failed', requestId: 'r1', error: { code: 'rate-limited', message: '한도' } });
    expect(failed.draft.text).toBe('새 입력');

    const withNewAttachment = reduce(pending, {
      type: 'attached',
      attachments: [{ id: 'new-a', name: 'new.png', kind: 'image', bytes: 5 }],
    });
    const failedAttach = reduce(withNewAttachment, { type: 'ai-failed', requestId: 'r1', error: { code: 'rate-limited', message: '한도' } });
    expect(failedAttach.draft).toEqual({
      text: '',
      attachments: [{ id: 'new-a', name: 'new.png', kind: 'image', bytes: 5 }],
    });

    const newEdges = [{ pieceId: 'back', edgeId: 'shoulder' }];
    const withNewSelection = reduce(pending, { type: 'select', selection: { areas: [{ area: null, edges: newEdges }] } });
    const failedSel = reduce(withNewSelection, { type: 'ai-failed', requestId: 'r1', error: { code: 'rate-limited', message: '한도' } });
    expect(selectedEdges(failedSel.selection)).toEqual(newEdges);

    // Apply ignores a card whose preview.before no longer matches the current document session
    const reidentified = reduce(solutions, { type: 'reidentified', session: session('replaced') });
    expect(reduce(reidentified, applyAction())).toBe(reidentified);
  });
});

describe('the earlier conversation', () => {
  const ask = (text: string, requestId: string): readonly AppAction[] => [
    { type: 'draft-text', text }, { type: 'send', requestId, conversationId: 'c1', selectionLabels: [] },
  ];
  const second = run([...ask('다시 질문', 'r3'), { type: 'analyzed', requestId: 'r3', analysis }], reduce(solutions, applyAction()));

  test('an answered step stays readable after the next answer', () => {
    expect(symptoms.log).toEqual([]);
    expect(second.log).toMatchObject([{ name: 'applied', from: { question: { text: '카라가 처져요' } } }]);
  });

  test('a failed question adds nothing', () => {
    const failed = run([...ask('다시 질문', 'r3'), { type: 'ai-failed', requestId: 'r3', error: { code: 'connection-failed', message: '' } }], symptoms);
    expect(failed.log).toEqual([]);
  });

  test('undo and redo bring back the conversation of that moment', () => {
    const undone = reduce(second, { type: 'undo' });
    expect(undone.log).toEqual([]);
    expect(reduce(undone, { type: 'redo' }).log).toEqual(second.log);
  });

  test('a restored conversation shows its saved answers, and a new one is empty', () => {
    const saved = { name: 'saved', question: { text: '처음', attachments: [], selectionLabels: [] }, analysis, solutions: null, applied: null } as const;
    const restored = reduce(second, { type: 'restored', conversationId: 'c2', title: '제목', step: { name: 'compose' }, turns: [], log: [saved] });
    expect(restored.log).toEqual([saved]);
    expect(reduce(restored, { type: 'new-conversation' }).log).toEqual([]);
  });
});

describe('answering a question of the AI', () => {
  const answered = reduce({ ...symptoms, draft: { text: '쓰던 글', attachments: [] } }, { type: 'answer', requestId: 'r4', text: '깊이를 줄입니다' });

  test('sends the answer with the lines and area count of the first question and keeps what was being typed', () => {
    expect(answered.step).toMatchObject({
      name: 'analyzing',
      question: { text: '깊이를 줄입니다', edges, selectionLabels: ['앞목둘레'], selectionCount: 1 },
    });
    expect(answered.draft.text).toBe('쓰던 글');
    const twoAreasSymptoms = run([
      opened,
      { type: 'select', selection: { areas: [{ area, edges }, { area, edges: [{ pieceId: 'front', edgeId: 'hem' }] }] } },
      { type: 'draft-text', text: '두 군데 확인' },
      sent,
      { type: 'analyzed', requestId: 'r1', analysis },
    ]);
    const answeredTwo = reduce(twoAreasSymptoms, { type: 'answer', requestId: 'r5', text: '둘레를 줄입니다' });
    expect(answeredTwo.step).toMatchObject({ question: { selectionCount: 2 } });
  });

  test('is ignored when no diagnosis is shown', () => {
    expect(reduce(solutions, { type: 'answer', requestId: 'r4', text: '깊이' })).toBe(solutions);
  });

  test('comes back to the input when it fails', () => {
    const sentAnswer = reduce(symptoms, { type: 'answer', requestId: 'r4', text: '깊이를 줄입니다' });
    const failed = reduce(sentAnswer, { type: 'ai-failed', requestId: 'r4', error: { code: 'connection-failed', message: '' } });
    expect(failed.step.name).toBe('symptoms');
    expect(failed.draft.text).toBe('깊이를 줄입니다');
    expect(selectedEdges(failed.selection)).toEqual(edges);
  });
});

describe('version history', () => {
  const chosen = (state: AppState, title: string, mm: number): AppState => {
    const before = state.document!.session;
    return run([
      { type: 'draft-text', text: title }, { type: 'send', requestId: title, conversationId: 'c1', selectionLabels: [] },
      { type: 'analyzed', requestId: title, analysis }, { type: 'propose', requestId: title, symptomId: 'neck-tension' },
      { type: 'proposed', requestId: title, summary: '', evidence: [], cards: [{ ...cards[0]!, title,
        preview: { before, after: session(title), adjustment: { kind: 'raise-front-neck', mm } } as SolutionPreview }] },
    ], state);
  };
  const first = () => reduce(chosen(run([opened]), '첫 수정', 5), { type: 'apply', versionId: 'v1', createdAt: '2026-12-28T00:00:00Z' });
  const second = () => reduce(chosen(first(), '둘째 수정', 7), { type: 'apply', versionId: 'v2', createdAt: '2026-12-28T00:01:00Z' });

  test('clicking an older version keeps every version, conversation and draft, and clears stale solutions', () => {
    const before = chosen(second(), '아직 적용하지 않은 수정', 9);
    const selected = reduce({ ...before, selection: { areas: [{ area, edges }] } }, { type: 'go-version', id: 'v1' });
    expect(selected.document?.session.source).toBe('첫 수정');
    expect(selected.versionHistory?.entries.map(v => v.record.id)).toEqual(['v1', 'v2']);
    expect(selected.versionHistory?.currentId).toBe('v1');
    expect(selected.step.name).toBe('compose');
    expect(selected.log.at(-1)?.name).toBe('solutions');
    expect(selected.selection).toEqual({ areas: [] });
    expect(selected.title).toBe(before.title);
    expect(selected.turns[0]?.appliedAdjustment).toEqual({ kind: 'raise-front-neck', mm: 5 });
    expect(selected.turns[1]).not.toHaveProperty('appliedAdjustment');
    const latest = reduce(selected, { type: 'go-version', id: 'v2' });
    expect(latest.turns[1]?.appliedAdjustment).toEqual({ kind: 'raise-front-neck', mm: 7 });
  });

  test('new edits branch from the chosen version, preserve the former branch, and undo/redo follows the child left behind', () => {
    const earlier = reduce(second(), { type: 'go-version', id: 'v1' });
    const branched = reduce(chosen(earlier, '갈래 수정', 8), { type: 'apply', versionId: 'v3', createdAt: '2026-12-28T00:02:00Z' });
    expect(branched.versionHistory?.entries.map(v => [v.record.id, v.record.parentId])).toEqual([['v1', 'original'], ['v2', 'v1'], ['v3', 'v1']]);
    const undo = reduce(branched, { type: 'undo' });
    expect(undo.document?.session.source).toBe('첫 수정');
    expect(reduce(undo, { type: 'redo' }).document?.session.source).toBe('갈래 수정');
    const other = reduce(undo, { type: 'go-version', id: 'v2' });
    expect(other.document?.session.source).toBe('둘째 수정');
    expect(reduce(reduce(other, { type: 'undo' }), { type: 'redo' }).document?.session.source).toBe('둘째 수정');
  });

  test('reidentifying another size clears the old version list and ignores its delayed load', () => {
    const state = second();
    const oldRoot = state.versionHistory!.root;
    const root = { ...original, pattern: { ...original.pattern, size: 'L', units: 'mm' } } as PatternSession;
    const changed = reduce(state, { type: 'reidentified', session: root });
    expect(changed.versionHistory?.entries).toEqual([]);
    expect(changed.versionHistory?.currentId).toBe('original');
    expect(reduce(changed, { type: 'versions-loaded', root: oldRoot, records: state.versionHistory!.entries.map(e => e.record) })).toBe(changed);
  });

  test('version navigation is ignored while awaiting AI', () => {
    const pending = run([{ type: 'draft-text', text: '질문' }, sent], second());
    expect(reduce(pending, { type: 'go-version', id: 'original' })).toBe(pending);
  });
});

describe('an answer that is being written', () => {
  const pending = reduce(composed, sent);
  const drafted = reduce(pending, { type: 'drafted', requestId: 'r1', text: '첫 문장.' });

  test('is shown only for the current request', () => {
    expect(drafted.step).toMatchObject({ name: 'analyzing', draft: '첫 문장.' });
    expect(reduce(pending, { type: 'drafted', requestId: 'r1', text: '균형을 봅니다.', isThought: true }).step).toMatchObject({ thought: '균형을 봅니다.' });
    expect(reduce(pending, { type: 'drafted', requestId: 'old', text: '늦은 글' })).toBe(pending);
    expect(reduce(symptoms, { type: 'drafted', requestId: 'r1', text: '늦은 글' })).toBe(symptoms);
  });

  test('is gone after a cancellation', () => {
    const cancelled = reduce(drafted, { type: 'ai-failed', requestId: 'r1', error: { code: 'cancelled', message: '' } });
    expect(JSON.stringify(cancelled)).not.toContain('첫 문장.');
  });
});

describe('context usage', () => {
  const usage1 = { model: 'gpt-6.2-sol', usedTokens: 12_920, contextWindow: 258_400 };
  const usage2 = { model: 'claude-opus-5-6', usedTokens: 4_500, contextWindow: null };

  test('tracks the last completed reply usage and clears on new or reopened conversation', () => {
    expect(initialState.contextUsage).toBeNull();
    const pending = reduce(composed, sent);
    const afterAnalyze = reduce(pending, { type: 'analyzed', requestId: 'r1', analysis: { ...analysis, usage: usage1 } });
    expect(afterAnalyze.contextUsage).toEqual(usage1);

    const proposing = reduce(afterAnalyze, { type: 'propose', requestId: 'r2', symptomId: 'neck-tension' });
    const afterPropose = reduce(proposing, { type: 'proposed', requestId: 'r2', summary: '요약', cards, evidence: [], usage: usage2 });
    expect(afterPropose.contextUsage).toEqual(usage2);

    // Failed request preserves previous usage.
    const nextPending = run([{ type: 'draft-text', text: '추가 질문' }, { ...sent, requestId: 'r3' }], afterPropose);
    const failed = reduce(nextPending, { type: 'ai-failed', requestId: 'r3', error: { code: 'connection-failed', message: '' } });
    expect(failed.contextUsage).toEqual(usage2);

    // Starting a new conversation, restoring another, or opening another file clears previous usage.
    expect(reduce(afterPropose, { type: 'new-conversation' }).contextUsage).toBeNull();
    expect(reduce(afterPropose, { type: 'restored', conversationId: 'c2', title: '다른 대화', step: { name: 'compose' }, turns: [], log: [] }).contextUsage).toBeNull();
    expect(reduce(afterPropose, { ...opened, documentId: 'd2' }).contextUsage).toBeNull();
  });

  test('clears previous usage when a newer reply reports none', () => {
    const withUsage = run([sent, { type: 'analyzed', requestId: 'r1', analysis: { ...analysis, usage: usage1 } }], composed);
    expect(withUsage.contextUsage).toEqual(usage1);
    const next = run([
      { type: 'draft-text', text: '두 번째 질문' },
      { ...sent, requestId: 'r2' },
      { type: 'analyzed', requestId: 'r2', analysis },
    ], withUsage);
    expect(next.contextUsage).toBeNull();
  });
});
