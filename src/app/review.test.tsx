/** @jest-environment jsdom */
// Regressions found in the cross review: late answers, switching files, undo and restored conversations.
import { act, renderHook } from '@testing-library/react';

import type { SolutionAdvice, SymptomAnalysis } from '../shared/ai';
import type { ConversationRecord, DesktopApi, MenuCommand } from '../shared/desktop';
import type { Adjustment, Measurements, PatternEngine, PatternSession } from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import { useWorkspace } from './useWorkspace';
import { toPastBlocks } from './view';

const m: Measurements = {
  frontNeckHalf: 1, backNeckHalf: 1, neckTotal: 461.5, collarLength: 439.8, frontNeckDepth: 1, frontNeckWidth: 78,
  backNeckWidth: 1, frontShoulder: 1, backShoulder: 1, armholeTotal: 1,
};
const session = (source: string) => ({
  source, options: {}, measurements: ok(m), pattern: { styleName: source, size: '50', units: 'mm', sizes: ['50'], pieces: [
    { id: 'p', name: 'FR', edges: [{ id: 'neck', role: 'front-neck', points: [] }, { id: 'back', role: 'back-neck', points: [] }] },
  ], placements: [] },
}) as unknown as PatternSession;
const analysis = (title: string): SymptomAnalysis => ({
  conversationTitle: title,
  heading: title,
  intro: '요약',
  evidence: [],
  symptoms: [{ id: 'neck-tension', title: '목둘레 당김', summary: '근거', checkPoint: '확인', canModify: true }],
});
const proposals = (kinds: readonly Adjustment[]): SolutionAdvice => ({
  summary: '요약',
  evidence: [],
  proposals: kinds.map((adjustment) => ({
    adjustment,
    title: adjustment.kind,
    guide: '안내',
    description: ['설명'],
    appliedSummary: '적용됨',
    reason: '',
  })),
});
const ALL: readonly Adjustment[] = [{ kind: 'raise-front-neck', mm: 5 }, { kind: 'narrow-neck', mm: 5 }, { kind: 'match-collar' }];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  return { promise: new Promise<T>((done, fail) => { resolve = done; reject = fail; }), resolve, reject };
}

function setup() {
  let menu: (command: MenuCommand) => void = () => undefined;
  let nextFile = 'A';
  const records = new Map<string, ConversationRecord>();
  const api = {
    openDxf: jest.fn(async () => ok({ documentId: nextFile, fileName: `${nextFile}.dxf`, text: nextFile })),
    suggestExportName: jest.fn(async (id: string) => `${id}_v2.dxf`),
    saveDxf: jest.fn(async (): Promise<Result<{ fileName: string; originalFileName: string }, unknown>> => ok({ fileName: 'x', originalFileName: 'y' })),
    pickAttachments: jest.fn(async (): Promise<Result<unknown, unknown>> => ok([{ id: 'photo', name: 'photo.png', kind: 'image', bytes: 1 }])),
    removeAttachment: jest.fn(async () => undefined),
    hasApiKey: jest.fn(async () => true),
    setApiKey: jest.fn(async (): Promise<Result<undefined, unknown>> => ok(undefined)),
    clearApiKey: jest.fn(async (): Promise<Result<undefined, unknown>> => ok(undefined)),
    analyze: jest.fn(async (_id: string, { question }: { question: string }) => ok(analysis(question))),
    propose: jest.fn(async () => ok(proposals(ALL))),
    cancelAi: jest.fn(async () => undefined),
    listConversations: jest.fn(async () => [...records.values()]),
    loadConversation: jest.fn(async (id: string) => records.get(id) ?? null),
    saveConversation: jest.fn(async (r: ConversationRecord) => { records.set(r.id, JSON.parse(JSON.stringify(r)) as ConversationRecord); }),
    loadVersionHistory: jest.fn(async () => []),
    appendVersion: jest.fn(async () => undefined),
    onAiDraft: () => () => undefined,
    onMenuCommand: (listener: typeof menu) => { menu = listener; return () => undefined; },
  };
  const refused = new Set<string>();
  const engine = {
    open: (source: string) => ok(session(source)),
    preview: (before: PatternSession, adjustment: Adjustment) => refused.has(adjustment.kind)
      ? err({ code: 'invalid-geometry', message: '' })
      : ok({ before, after: session(`${before.source}+${adjustment.kind}`), adjustment, measurementsBefore: m, measurementsAfter: m, pieceLengths: [], changedEdges: [], warnings: [] }),
    exportDxf: (s: PatternSession) => ok(s.source),
  } as unknown as PatternEngine;
  const { result } = renderHook(() => useWorkspace(api as unknown as DesktopApi, engine));
  const now = () => result.current;
  const command = (name: MenuCommand) => act(async () => { menu(name); });
  const openFile = async (name: string) => { nextFile = name; await command('open'); };
  const type = (text: string) => act(() => now().setDraftText(text));
  const pick = (edgeId: string) => act(() => now().select({ areas: [{ area: null, edges: [{ pieceId: 'p', edgeId }] }] }));
  const send = async (text: string) => { type(text); await act(async () => { await now().send(); }); };
  const choose = () => act(async () => { await now().chooseSymptom('neck-tension'); });
  const solve = async (text: string) => { await send(text); await choose(); };
  const apply = () => act(() => now().apply());
  return { api, records, refused, now, command, openFile, type, pick, send, choose, solve, apply };
}
type Setup = ReturnType<typeof setup>;
const stepOf = ({ now }: Setup) => now().state.step;

test('a conversation that loads after another file was opened is ignored', async () => {
  const t = setup();
  await t.openFile('A');
  await t.solve('첫 질문');
  const [id, record] = [...t.records][0]!;
  const slow = deferred<ConversationRecord | null>();
  t.api.loadConversation.mockReturnValueOnce(slow.promise);
  let loading!: Promise<void>;
  act(() => { loading = t.now().openConversation(id); });
  await t.openFile('B');
  await act(async () => { slow.resolve(record); await loading; });
  expect(stepOf(t).name).toBe('compose');
  expect(t.now().state.document?.session.source).toBe('B');
});

test('undo returns to the conversation that made the change without overwriting another one', async () => {
  const t = setup();
  await t.openFile('A');
  await t.solve('첫 질문');
  t.apply();
  act(() => t.now().newConversation());
  await t.send('둘째 질문');
  await t.command('undo');
  expect(t.now().state.title).toBe('첫 질문');
  const titlesAndQuestions = [...t.records.values()].map(({ title, state }) => [title, (state as { question: { text: string } }).question.text]);
  expect(titlesAndQuestions).toEqual([['첫 질문', '첫 질문'], ['둘째 질문', '둘째 질문']]);
});

test('a restored conversation whose attachments are gone does not ask without them', async () => {
  const t = setup();
  await t.openFile('A');
  await act(async () => { await t.now().attach('files'); });
  await t.send('사진을 봐 주세요');
  act(() => t.now().newConversation());
  await act(async () => { await t.now().openConversation([...t.records.keys()][0]!); });
  await t.choose();
  expect(t.api.propose).not.toHaveBeenCalled();
  expect(t.now().notice).toContain('photo.png');
});

test('an export name that arrives after another file was opened is ignored', async () => {
  const t = setup();
  await t.openFile('A');
  await t.solve('질문');
  t.apply();
  const slow = deferred<string>();
  t.api.suggestExportName.mockReturnValueOnce(slow.promise);
  await t.command('export');
  await t.openFile('B');
  await act(async () => { slow.resolve('A_v2.dxf'); await slow.promise; });
  expect(t.now().dialog).toBeNull();
});

test('export is refused while an unapplied solution is on screen', async () => {
  const t = setup();
  await t.openFile('A');
  await t.solve('질문');
  t.apply();
  await t.solve('다시');
  await t.command('export');
  expect(t.now().dialog).toBeNull();
  expect(t.now().notice).toContain('적용');
});

test('a cancelled follow-up leaves the earlier question with its own lines', async () => {
  const t = setup();
  await t.openFile('A');
  t.pick('neck');
  await t.send('앞목 질문');
  t.pick('back');
  t.api.analyze.mockResolvedValueOnce(err({ code: 'cancelled', message: '' }) as never);
  await t.send('뒤목 질문');
  await t.choose();
  const calls = t.api.propose.mock.calls as unknown as [string, { selection: { label: string }[] }][];
  expect(calls[0]![1].selection.some(({ label }) => label.includes('뒤목'))).toBe(false);
});

test('cancelling takes effect at once, and a late answer is ignored', async () => {
  const t = setup();
  await t.openFile('A');
  const slow = deferred<ReturnType<typeof ok<SymptomAnalysis>>>();
  t.api.analyze.mockReturnValueOnce(slow.promise);
  t.type('질문');
  let sending!: Promise<void>;
  act(() => { sending = t.now().send(); });
  await act(async () => { await t.now().cancel(); });
  expect(stepOf(t).name).toBe('compose');
  await act(async () => { slow.resolve(ok(analysis('늦음'))); await sending; });
  expect(stepOf(t).name).toBe('compose');
  expect(t.now().state.draft.text).toBe('질문');
});

test('text and files added while waiting are kept', async () => {
  const t = setup();
  await t.openFile('A');
  const slow = deferred<ReturnType<typeof ok<SymptomAnalysis>>>();
  t.api.analyze.mockReturnValueOnce(slow.promise);
  t.type('질문');
  let sending!: Promise<void>;
  act(() => { sending = t.now().send(); });
  t.type('다음 질문');
  await act(async () => { await t.now().attach('files'); });
  await act(async () => { slow.resolve(ok(analysis('답'))); await sending; });
  expect(t.now().state.draft).toMatchObject({ text: '다음 질문', attachments: [{ id: 'photo' }] });
});

test('files picked for one pattern are not added to the next', async () => {
  const t = setup();
  await t.openFile('A');
  const slow = deferred<Result<unknown, unknown>>();
  t.api.pickAttachments.mockReturnValueOnce(slow.promise);
  let picking!: Promise<void>;
  act(() => { picking = t.now().attach('files'); });
  await t.openFile('B');
  await act(async () => { slow.resolve(ok([{ id: 'late', name: 'a.png', kind: 'image', bytes: 1 }])); await picking; });
  expect(t.now().state.draft.attachments).toEqual([]);
  expect(t.api.removeAttachment).toHaveBeenCalledWith('late');
});

test('a restored conversation keeps the chosen solution even when an earlier one no longer fits', async () => {
  const t = setup();
  await t.openFile('A');
  await t.solve('질문');
  act(() => t.now().showSolution(1));
  await act(async () => undefined);
  act(() => t.now().newConversation());
  t.refused.add('raise-front-neck');
  await act(async () => { await t.now().openConversation([...t.records.keys()][0]!); });
  const step = stepOf(t);
  expect(step.name === 'solutions' && step.cards[step.index]?.preview.adjustment.kind).toBe('narrow-neck');
});

test('a late proposal for the previous file shows nothing on the new one', async () => {
  const t = setup();
  await t.openFile('A');
  await t.send('질문');
  const slow = deferred<ReturnType<typeof ok<SolutionAdvice>>>();
  t.api.propose.mockReturnValueOnce(slow.promise);
  t.refused.add('match-collar');
  let proposing!: Promise<void>;
  act(() => { proposing = t.now().chooseSymptom('neck-tension'); });
  await t.openFile('B');
  await act(async () => { slow.resolve(ok(proposals(ALL))); await proposing; });
  expect(t.now().notice).toBeNull();
});

describe('two clicks before the screen changes', () => {
  test('send one question', async () => {
    const t = setup();
    await t.openFile('A');
    t.type('질문');
    await act(async () => { await Promise.all([t.now().send(), t.now().send()]); });
    expect(t.api.analyze).toHaveBeenCalledTimes(1);
  });

  test('ask for solutions once', async () => {
    const t = setup();
    await t.openFile('A');
    await t.send('질문');
    await act(async () => { await Promise.all([t.now().chooseSymptom('neck-tension'), t.now().chooseSymptom('neck-tension')]); });
    expect(t.api.propose).toHaveBeenCalledTimes(1);
    expect(stepOf(t).name).toBe('solutions');
  });

  test('save one file', async () => {
    const t = await readyToExport();
    await act(async () => { await Promise.all([t.now().confirmExport(), t.now().confirmExport()]); });
    expect(t.api.saveDxf).toHaveBeenCalledTimes(1);
  });
});

test('opening another file stops the request that is still running', async () => {
  const t = setup();
  await t.openFile('A');
  t.api.analyze.mockReturnValueOnce(new Promise(() => undefined));
  t.type('질문');
  act(() => { void t.now().send(); });
  const { requestId } = stepOf(t) as { requestId: string };
  await t.openFile('B');
  expect(t.api.cancelAi).toHaveBeenCalledWith(requestId);
});

test('a diagnosis that is unknown or cannot be modified asks nothing', async () => {
  const t = setup();
  await t.openFile('A');
  t.api.analyze.mockResolvedValueOnce(ok({ ...analysis('질문'), symptoms: [{ ...analysis('').symptoms[0]!, canModify: false }] }));
  await t.send('질문');
  await t.choose();
  await act(async () => { await t.now().chooseSymptom('unknown'); });
  expect(t.api.propose).not.toHaveBeenCalled();
});

test('solutions for a second question carry only the earlier turn as history', async () => {
  const t = setup();
  await t.openFile('A');
  await t.send('첫 질문');
  await t.solve('둘째 질문');
  const calls = t.api.propose.mock.calls as unknown as [string, { history?: { question: string }[] }][];
  expect(calls[0]![1].history?.map(({ question }) => question)).toEqual(['첫 질문']);
});

test('a follow-up after reopening a conversation knows what was asked before', async () => {
  const t = setup();
  await t.openFile('A');
  await t.send('첫 질문');
  act(() => t.now().newConversation());
  await act(async () => { await t.now().openConversation([...t.records.keys()][0]!); });
  await t.send('그럼 카라는요?');
  const calls = t.api.analyze.mock.calls as unknown as [string, { history?: { question: string }[] }][];
  expect(calls.at(-1)![1].history?.map(({ question }) => question)).toEqual(['첫 질문']);
});

const readyToExport = async () => {
  const t = setup();
  await t.openFile('A');
  await t.solve('질문');
  t.apply();
  await t.command('export');
  return t;
};

describe('a late or broken answer from the main process', () => {
  beforeEach(() => { jest.spyOn(console, 'error').mockImplementation(() => undefined); });
  afterEach(() => { jest.restoreAllMocks(); });
  const broken = () => Promise.reject(new Error('ipc'));

  test('does not show the finished export of a file that is no longer open', async () => {
    const t = await readyToExport();
    const slow = deferred<Result<{ fileName: string; originalFileName: string }, unknown>>();
    t.api.saveDxf.mockReturnValueOnce(slow.promise);
    let saving!: Promise<void>;
    act(() => { saving = t.now().confirmExport(); });
    await t.openFile('B');
    await act(async () => { slow.resolve(ok({ fileName: 'A_v2.dxf', originalFileName: 'A.dxf' })); await saving; });
    expect(t.now().dialog).toBeNull();
    expect(t.now().notice).toContain('A_v2.dxf');
  });

  test('lets the user try the export again', async () => {
    const t = await readyToExport();
    t.api.saveDxf.mockImplementationOnce(broken);
    await act(async () => { await t.now().confirmExport(); });
    expect(t.now().dialog).toMatchObject({ name: 'export', isSaving: false, error: expect.stringContaining('저장') as string });
  });

  test('shows no error when the save window was cancelled', async () => {
    const t = await readyToExport();
    t.api.saveDxf.mockResolvedValueOnce(err({ code: 'cancelled', message: '' }));
    await act(async () => { await t.now().confirmExport(); });
    expect(t.now().dialog).toMatchObject({ name: 'export', isSaving: false, error: null });
  });

  test('lets the user save the API key again', async () => {
    const t = setup();
    await t.command('settings');
    t.api.setApiKey.mockImplementationOnce(broken);
    await act(async () => { await t.now().saveApiKey('key'); });
    expect(t.now().dialog).toMatchObject({ name: 'settings', isSaving: false, error: expect.stringContaining('저장') as string });
    t.api.clearApiKey.mockImplementationOnce(broken);
    await act(async () => { await t.now().clearApiKey(); });
    expect(t.now().dialog).toMatchObject({ name: 'settings', isSaving: false, error: expect.stringContaining('삭제') as string });
  });

  test('does not reopen settings that were closed while saving', async () => {
    const t = setup();
    await t.command('settings');
    const slow = deferred<Result<undefined, unknown>>();
    t.api.setApiKey.mockReturnValueOnce(slow.promise);
    let saving!: Promise<void>;
    act(() => { saving = t.now().saveApiKey('key'); });
    act(() => t.now().closeDialog());
    await act(async () => { slow.resolve(err({ code: 'invalid-key', message: '잘못된 키' })); await saving; });
    expect(t.now().dialog).toBeNull();
  });

  test.each<[string, (t: Setup) => void, (t: Setup) => Promise<void>]>([
    ['opening a file', (t) => t.api.openDxf.mockImplementationOnce(broken), (t) => t.command('open')],
    ['attaching a file', (t) => t.api.pickAttachments.mockImplementationOnce(broken), (t) => act(async () => { await t.now().attach('files'); })],
    ['opening the settings', (t) => t.api.hasApiKey.mockImplementationOnce(broken), (t) => t.command('settings')],
    ['loading a conversation', (t) => t.api.loadConversation.mockImplementationOnce(broken), (t) => act(async () => { await t.now().openConversation('c'); })],
    ['saving a conversation', (t) => t.api.saveConversation.mockImplementationOnce(broken), (t) => t.send('질문')],
  ])('is reported after %s', async (_name, arrange, action) => {
    const t = setup();
    await t.openFile('A');
    arrange(t);
    await action(t);
    expect(t.now().notice).toMatch(/못했습니다/);
  });

  test('never replaces a newer list of conversations with an older one', async () => {
    const t = setup();
    await t.openFile('A');
    const slow = deferred<ConversationRecord[]>();
    t.api.listConversations.mockReturnValueOnce(slow.promise);
    await t.send('첫 질문');
    await t.send('둘째 질문');
    const shown = t.now().history;
    expect(shown).toHaveLength(1);
    await act(async () => { slow.resolve([]); await slow.promise; });
    expect(t.now().history).toBe(shown);
  });
});

test('while a window is open the menu only opens files and settings', async () => {
  const t = await readyToExport();
  for (const command of ['undo', 'redo', 'new-conversation', 'toggle-panel', 'fit-view'] as const) await t.command(command);
  expect(t.now()).toMatchObject({ dialog: { name: 'export' }, isPanelOpen: true, fitRequest: 0, state: { step: { name: 'applied' } } });
  await t.command('settings');
  expect(t.now().dialog).toMatchObject({ name: 'settings' });
});

describe('opening a saved conversation', () => {
  const blocks = (t: Setup) => toPastBlocks(t.now().state).map((block) => (block.kind === 'question' ? block.question.text : block.kind));
  const longConversation = async (t: Setup) => {
    await t.openFile('A');
    await act(async () => { await t.now().attach('files'); });
    await t.solve('질문 1');
    await act(async () => { t.now().apply(); });
    for (const n of [2, 3, 4, 5, 6, 7, 8]) await t.send(`질문 ${n}`);
    return [...t.records.keys()][0]!;
  };

  test('shows every question and answer of a long conversation, also when it was applied or had files', async () => {
    const t = setup();
    const id = await longConversation(t);
    const before = blocks(t);
    act(() => t.now().newConversation());
    await act(async () => { await t.now().openConversation(id); });
    expect(blocks(t)).toEqual(before);
    expect(before.slice(0, 4)).toEqual(['질문 1', 'diagnosis', 'applied', '질문 2']);
    expect(toPastBlocks(t.now().state)[0]).toMatchObject({ question: { attachments: [{ id: 'photo', name: 'photo.png' }] } });
    expect(t.now().state.step).toMatchObject({ name: 'symptoms', question: { text: '질문 8' } });
  });

  test('can be read without a pattern or with another one, and a new question does not change the record', async () => {
    const t = setup();
    const id = await longConversation(t);
    const all = [...blocks(t), '질문 8', 'diagnosis'];
    const reader = setup();
    reader.records.set(id, t.records.get(id)!);
    const saved = JSON.stringify(t.records.get(id));
    await act(async () => { await reader.now().openConversation(id); });
    expect(blocks(reader)).toEqual(all);
    expect(reader.now().notice).toContain('A.dxf');
    await reader.openFile('B');
    await act(async () => { await reader.now().openConversation(id); });
    expect(blocks(reader)).toEqual(all);
    await reader.send('이 도면은 어때요?');
    expect(JSON.stringify(reader.records.get(id))).toBe(saved);
    expect(reader.records.size).toBe(2);
  });

  test('does not save it again until something changes', async () => {
    const t = setup();
    await t.openFile('A');
    await t.solve('첫 질문');
    const [id, record] = [...t.records][0]!;
    act(() => t.now().newConversation());
    t.api.saveConversation.mockClear();
    await act(async () => { await t.now().openConversation(id); });
    expect(stepOf(t).name).toBe('solutions');
    expect(t.api.saveConversation).not.toHaveBeenCalled();
    expect(t.records.get(id)).toEqual(record);
    await act(async () => { t.now().apply(); });
    expect(t.api.saveConversation).toHaveBeenCalledTimes(1);
  });

  test('saves it when undo returns to it from a later question', async () => {
    const t = setup();
    await t.openFile('A');
    await t.solve('첫 질문');
    const [id] = [...t.records][0]!;
    act(() => t.now().newConversation());
    await act(async () => { await t.now().openConversation(id); });
    await act(async () => { t.now().apply(); });
    await t.send('이어진 질문');
    await t.command('undo');
    expect(stepOf(t).name).toBe('solutions');
    expect(t.records.get(id)?.title).toBe(t.now().state.title);
    expect((t.records.get(id)?.state as { question: { text: string } }).question.text).toBe('첫 질문');
  });

  test('does not report a failure on a screen that has moved on', async () => {
    const t = setup();
    await t.openFile('A');
    const slow = deferred<ConversationRecord | null>();
    t.api.loadConversation.mockReturnValueOnce(slow.promise);
    const logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    let loading!: Promise<void>;
    act(() => { loading = t.now().openConversation('c'); });
    await t.openFile('B');
    await act(async () => { slow.reject(new Error('disk')); await loading; });
    expect(t.now().notice).toBeNull();
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});

describe('a window that opens late', () => {
  test('settings do not replace a window that was opened in the meantime', async () => {
    const t = setup();
    await t.openFile('A');
    await t.solve('질문');
    t.apply();
    const slow = deferred<boolean>();
    t.api.hasApiKey.mockReturnValueOnce(slow.promise);
    await t.command('settings');
    await t.command('export');
    await act(async () => { slow.resolve(true); });
    expect(t.now().dialog?.name).toBe('export');
  });

  test('the export does not replace a window that was opened in the meantime', async () => {
    const t = setup();
    await t.openFile('A');
    await t.solve('질문');
    t.apply();
    const slow = deferred<string>();
    t.api.suggestExportName.mockReturnValueOnce(slow.promise);
    await t.command('export');
    await t.command('settings');
    await act(async () => { slow.resolve('A_v2.dxf'); });
    expect(t.now().dialog?.name).toBe('settings');
  });
});
