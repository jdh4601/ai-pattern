import type { SymptomAnalysis } from '../shared/ai';
import type { Adjustment, PatternEngine, PatternSession, SolutionPreview } from '../shared/pattern';
import { err, ok } from '../shared/result';
import { restoreConversation, toSnapshot } from './conversation';
import { readSnapshot } from './snapshot';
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
const turn = { question: question.text, heading: analysis.heading, intro: analysis.intro };
const session = { source: 'current' } as PatternSession;
const adjustment = { kind: 'narrow-neck', mm: 5 } as const;
const preview = { adjustment, before: session, after: session, measurementsBefore: null, measurementsAfter: null, pieceLengths: [], warnings: ['노치 확인'] } as unknown as SolutionPreview;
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
  expect(restoreConversation(engine, document, saved)).toEqual(ok({ step: solutions, turns: [turn], log: [], readOnlyFileName: null }));
  expect(engine.preview).toHaveBeenCalledWith(session, adjustment);
});

test('an applied solution reopens as something that was done, with its numbers and without its drawings', () => {
  const armhole = { girth: { before: 480, after: 500 }, sleeveCap: null, pieces: [{ name: 'FR', depth: null, curve: { before: 240, after: 250 } }] };
  const drawn = { ...armhole, depthChange: 1, edges, focus: { pieceId: 'p', vertexIndices: [1] } };
  const card = { ...solutions.cards[0]!, preview: { ...preview, armhole: drawn } as unknown as SolutionPreview };
  const saved = roundTrip({ ...initialState, document, step: { name: 'applied', from: { ...solutions, cards: [card] } } });
  expect(JSON.stringify(saved)).not.toContain('current');
  const restored = restoreConversation(engine, document, saved);
  expect(restored.ok && restored.value).toMatchObject({
    step: { name: 'compose' }, readOnlyFileName: null,
    log: [{ name: 'saved', question: { text: question.text }, applied: { title: '목너비 축소' } }],
  });
  const last = restored.ok ? restored.value.log[0] : undefined;
  expect(last?.name === 'saved' && last.applied?.preview).toEqual({ measurementsBefore: null, measurementsAfter: null, pieceLengths: [], armhole, warnings: ['노치 확인'] });
});

test('solutions that no longer fit fall back to the symptoms', () => {
  const failing = { preview: () => err({ code: 'invalid-geometry', message: '' } as const) };
  const restored = restoreConversation(failing, document, roundTrip({ ...initialState, document, step: solutions }));
  expect(restored.ok && restored.value.step.name).toBe('symptoms');
});

test.each([['another file', { ...document, fileName: 'tee.dxf' }], ['no file', null]])('with %s open, a conversation can only be read', (_name, open) => {
  const restored = restoreConversation(engine, open, roundTrip({ ...initialState, document, step: solutions }));
  expect(restored.ok && restored.value).toMatchObject({
    step: { name: 'compose' }, readOnlyFileName: 'polo.dxf',
    turns: [],
    log: [{ name: 'saved', applied: null, solutions: {
      summary: '요약', cards: [{ title: '목너비 축소', description: ['옆목점을 안쪽으로 옮깁니다.'], reason: '넓음', preview: { warnings: ['노치 확인'] } }],
    } }],
  });
});

test('a record of version 2 opens with the summaries it has and the names of its files', () => {
  const { log: _log, applied: _applied, cards: _cards, question: asked, ...rest } = roundTrip({ ...initialState, document, step: solutions }) as Record<string, object>;
  const first = { question: '첫 질문', heading: '첫 진단', intro: '첫 요약' };
  const old = { ...rest, version: 2, question: { ...asked, attachmentNames: ['사진.png'] }, turns: [first, turn] };
  const restored = restoreConversation(engine, document, old);
  expect(restored.ok && restored.value).toMatchObject({
    log: [{ name: 'saved', question: { text: '첫 질문' }, analysis: { heading: '첫 진단', intro: '**첫 진단**\n\n첫 요약' } }],
    step: { name: 'solutions', question: { attachments: [{ name: '사진.png' }], lostAttachments: ['사진.png'] } },
  });
});

test('a damaged record is reported', () => {
  expect(restoreConversation(engine, document, { version: 9 }).ok).toBe(false);
});

test('a reason that was hidden stays empty', () => {
  const [card] = solutions.cards;
  const saved = roundTrip({ ...initialState, document, step: { ...solutions, cards: [{ ...card!, reason: null }] } });
  const restored = restoreConversation(engine, document, saved);
  expect(restored.ok && restored.value.step).toMatchObject({ cards: [{ reason: null }] });
});

test('an explained refusal without solutions reopens as it was', () => {
  const refusal = { ...solutions, summary: '두 길이를 모두 고정할 수는 없습니다.', cards: [] };
  const restored = restoreConversation(engine, document, roundTrip({ ...initialState, document, step: refusal }));
  expect(restored).toEqual(ok({ step: refusal, turns: [turn], log: [], readOnlyFileName: null }));
});

test('earlier turns are kept, but not what was applied, because the open pattern may not include it', () => {
  const first = { question: '첫 질문', heading: '첫 진단', intro: '첫 요약' };
  const turns = [{ ...first, appliedTitle: '목너비 축소', appliedAdjustment: adjustment }, turn];
  const restored = restoreConversation(engine, document, roundTrip({ ...initialState, document, turns, step: solutions }));
  expect(restored.ok && restored.value.turns).toEqual([first, turn]);
});

test('names of lost attachments survive being saved again', () => {
  const lost = { ...solutions, question: { ...question, attachments: [{ id: 'a', name: '사진.png', kind: 'image' as const, bytes: 1 }], lostAttachments: ['사진.png'] } };
  const restored = restoreConversation(engine, document, roundTrip({ ...initialState, document, step: lost }));
  expect(restored.ok && restored.value.step).toMatchObject({ question: { lostAttachments: ['사진.png'] } });
});

const calculated = { preview: (_: PatternSession, a: Adjustment) => ok({ ...preview, adjustment: a }) };

test('reopens at the amount that was on screen, and accepts records that only name its kind', () => {
  const cardWith = (mm: number) => ({ ...solutions.cards[0]!, preview: { ...preview, adjustment: { kind: 'narrow-neck' as const, mm } } });
  const saved = roundTrip({ ...initialState, document, step: { ...solutions, cards: [cardWith(3), cardWith(2)], index: 1 } });
  const indexOf = (record: unknown) => {
    const restored = restoreConversation(calculated, document, record);
    return restored.ok && restored.value.step.name === 'solutions' ? restored.value.step.index : restored;
  };
  expect(indexOf(saved)).toBe(1);
  expect(indexOf({ ...(saved as object), chosen: 'narrow-neck' })).toBe(0);
});

describe('a conversation saved by version 1', () => {
  const saved = {
    version: 1, fileName: 'polo.dxf', edges, question: { text: question.text, selectionLabels: ['앞목둘레'], attachmentNames: ['사진.png'] },
    analysis: {
      conversationTitle: '카라 처짐', evidence: [],
      symptoms: [{ id: 'seam-wavy', reason: '카라가 짧습니다.' }, { id: 'collar-tip-drops', reason: '' }],
    },
    proposals: [{ adjustment: { kind: 'match-collar' }, reason: '' }, { adjustment, reason: '목이 넓습니다.' }],
    chosen: 'narrow-neck',
  };

  test('opens with the texts that were shown then', () => {
    const restored = restoreConversation(calculated, document, saved);
    expect(restored.ok && restored.value).toMatchObject({
      turns: [{ question: question.text, heading: '카라 처짐' }],
      step: {
        name: 'solutions', index: 1, question: { lostAttachments: ['사진.png'] },
        analysis: { symptoms: [
          { id: 'seam-wavy', title: '카라가 붙는 선이 울거나 늘어나요', summary: '카라가 짧습니다.', canModify: true },
          { id: 'collar-tip-drops', title: '카라 끝만 아래로 떨어져요', canModify: false },
        ] },
        cards: [{ title: '카라를 목둘레 길이에 맞추기', reason: null }, { title: '목너비 줄이기, 어깨 끝점 유지', reason: '목이 넓습니다.' }],
      },
    });
    const step = restored.ok ? restored.value.step : null;
    const texts = step?.name === 'solutions' ? step.analysis.symptoms.flatMap(({ summary, checkPoint }) => [summary, checkPoint]) : [''];
    expect(texts.every((text) => text !== '')).toBe(true);
  });

  test('opens when it is the first form, with an index and without attachments', () => {
    const { chosen: _chosen, question: { attachmentNames: _names, ...asked }, ...rest } = saved;
    const restored = restoreConversation(calculated, document, { ...rest, question: asked, index: 1 });
    expect(restored.ok && restored.value.step).toMatchObject({ name: 'solutions', index: 1, question: { lostAttachments: [] } });
  });

  test('opens without a chosen solution when none was chosen', () => {
    expect(readSnapshot({ ...saved, chosen: null })?.chosen).toBeNull();
  });

  test('opens as symptoms when no solution had been made', () => {
    const restored = restoreConversation(engine, document, { ...saved, proposals: [], chosen: null });
    expect(restored.ok && restored.value.step.name).toBe('symptoms');
  });
});

test.each([
  ['nothing', null], ['a text', 'x'], ['a newer version', { version: 4 }],
  ['an unknown adjustment', { ...(JSON.parse(JSON.stringify(toSnapshot({ ...initialState, document, step: solutions }))) as object), proposals: [{ adjustment: { kind: 'widen', mm: 1 } }] }],
])('a record with %s is reported without failing', (_name, saved) => {
  expect(restoreConversation(engine, document, saved)).toEqual(err('저장된 대화를 읽지 못했습니다.'));
});

describe('a damaged record is refused', () => {
  const saved = roundTrip({ ...initialState, document, step: solutions }) as { analysis: object; proposals: object[] };
  test.each([
    ['an amount of zero', { ...saved, proposals: [{ ...saved.proposals[0], adjustment: { kind: 'narrow-neck', mm: 0 } }] }],
    ['a negative amount', { ...saved, proposals: [{ ...saved.proposals[0], adjustment: { kind: 'narrow-neck', mm: -5 } }] }],
    ['two diagnoses with one id', { ...saved, analysis: { ...saved.analysis, symptoms: [...analysis.symptoms, ...analysis.symptoms] } }],
  ])('with %s', (_name, record) => {
    expect(readSnapshot(saved)).not.toBeNull();
    expect(readSnapshot(record)).toBeNull();
  });
});

test('a saved length change comes back with its pieces and its direction', () => {
  const length = { kind: 'change-length', mm: -30, pieceNames: ['Body_Front', 'Body_Back'] } as const;
  const shown = { ...solutions, cards: [{ ...solutions.cards[0]!, preview: { ...preview, adjustment: length } }] };
  const saved = roundTrip({ ...initialState, document, step: shown, turns: [turn] } as AppState);
  expect(readSnapshot(saved)).toMatchObject({ proposals: [{ adjustment: length }], chosen: length });
});

test.each<Adjustment>([
  { kind: 'change-armhole', basis: 'girth', mm: -20 },
  { kind: 'change-width', part: 'body', basis: 'girth', mm: 40, pieces: [{ pieceName: 'Body_Front', copies: 2 }] },
  { kind: 'change-shoulder-slope', mm: -5, pieceNames: ['Body_Front'] },
  { kind: 'shift-shoulder-seam', mm: 5, pieceNames: ['Body_Front', 'Body_Back'] },
  { kind: 'change-body-balance', mm: 5, pieceNames: ['Body_Back'] },
  { kind: 'change-sleeve-cap', mm: -5, pieceNames: ['Sleeve'] },
  { kind: 'compound', steps: [{ kind: 'change-body-balance', mm: 5, pieceNames: ['Body_Back'] }, { kind: 'match-collar' }] },
])('a saved $kind comes back as it was', (change) => {
  const shown = { ...solutions, cards: [{ ...solutions.cards[0]!, preview: { ...preview, adjustment: change } }] };
  const saved = roundTrip({ ...initialState, document, step: shown, turns: [turn] } as AppState);
  expect(readSnapshot(saved)).toMatchObject({ proposals: [{ adjustment: change }], chosen: change });
});

test('compound solutions reopen at the selected set of ordered changes', () => {
  const card = (mm: number) => ({ ...solutions.cards[0]!, preview: { ...preview, adjustment: {
    kind: 'compound', steps: [{ kind: 'change-length', mm, pieceNames: ['Body_Back'] }, { kind: 'match-collar' }],
  } as const } });
  const saved = roundTrip({ ...initialState, document, step: { ...solutions, cards: [card(10), card(20)], index: 1 } });
  const restored = restoreConversation(calculated, document, saved);
  expect(restored.ok && restored.value.step).toMatchObject({ name: 'solutions', index: 1 });
});

test('the same amount of depth and of girth are told apart when a conversation is reopened', () => {
  const card = (basis: 'depth' | 'girth') => ({ ...solutions.cards[0]!, preview: { ...preview, adjustment: { kind: 'change-armhole', basis, mm: 10 } } });
  const saved = roundTrip({ ...initialState, document, step: { ...solutions, cards: [card('depth'), card('girth')], index: 1 }, turns: [turn] } as AppState);
  const echo = { preview: (_: PatternSession, change: Adjustment) => ok({ ...preview, adjustment: change }) };
  const restored = restoreConversation(echo, document, saved);
  expect(restored.ok && restored.value.step).toMatchObject({ name: 'solutions', index: 1 });
});

test('the same amount on different pieces is told apart when a conversation is reopened', () => {
  const card = (name: string) => ({ ...solutions.cards[0]!, preview: { ...preview, adjustment: { kind: 'change-length', mm: -30, pieceNames: [name] } } });
  const saved = roundTrip({ ...initialState, document, step: { ...solutions, cards: [card('앞판'), card('뒤판')], index: 1 } } as AppState);
  const restored = restoreConversation(calculated, document, saved);
  expect(restored.ok && restored.value.step).toMatchObject({ name: 'solutions', index: 1 });
});

test('the question of an unclear diagnosis is saved with it', () => {
  const clarification = { question: '무엇을 줄일까요?', options: ['둘레', '깊이'] };
  const unclear = { ...analysis, symptoms: [{ ...analysis.symptoms[0]!, clarification }] };
  const saved = roundTrip({ ...initialState, document, step: { name: 'symptoms', question, analysis: unclear }, turns: [turn] } as AppState);
  expect(readSnapshot(saved)?.analysis.symptoms[0]).toMatchObject({ clarification });
});

test('a plain answer without diagnoses can be saved and read', () => {
  const plain = { ...analysis, symptoms: [] };
  const saved = roundTrip({ ...initialState, document, step: { name: 'symptoms', question, analysis: plain }, turns: [turn] } as AppState);
  expect(readSnapshot(saved)?.analysis).toMatchObject({ intro: analysis.intro, symptoms: [] });
});

test('selectionCount is saved and restored for both current and logged questions, while older records without it still open', () => {
  const twoAreas = { ...question, selectionCount: 2 };
  const loggedQuestion = { ...question, text: '이전 질문', selectionLabels: [], selectionCount: 3 };
  const state: AppState = {
    ...initialState,
    document,
    log: [{ name: 'symptoms', question: loggedQuestion, analysis }],
    step: { name: 'symptoms', question: twoAreas, analysis },
    turns: [turn],
  };
  const saved = roundTrip(state);
  const restored = restoreConversation(engine, document, saved);
  expect(restored.ok && restored.value).toMatchObject({
    step: { name: 'symptoms', question: { selectionCount: 2 } },
    log: [{ name: 'saved', question: { text: '이전 질문', selectionCount: 3 } }],
  });

  // Legacy v3 snapshot without selectionCount still restores cleanly with selectionLabels intact.
  const legacy = JSON.parse(JSON.stringify(saved)) as { question: Record<string, unknown>; log: { question: Record<string, unknown> }[] };
  delete legacy.question.selectionCount;
  delete legacy.log[0]!.question.selectionCount;
  const legacyRestored = restoreConversation(engine, document, legacy);
  expect(legacyRestored.ok && legacyRestored.value).toMatchObject({
    step: { name: 'symptoms', question: { selectionLabels: ['앞목둘레'] } },
  });
  if (legacyRestored.ok && legacyRestored.value.step.name === 'symptoms') {
    expect(legacyRestored.value.step.question.selectionCount).toBeUndefined();
  }

  // Negative or non-integer selectionCount is rejected.
  const damaged = JSON.parse(JSON.stringify(saved)) as { question: Record<string, unknown> };
  damaged.question.selectionCount = -1;
  expect(readSnapshot(damaged)).toBeNull();
});
