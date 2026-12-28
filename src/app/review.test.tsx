/** @jest-environment jsdom */
// Regressions found in the cross review: late answers, switching files, undo and restored conversations.
import { act, renderHook } from '@testing-library/react';

import type { SolutionAdvice, SymptomAnalysis } from '../shared/ai';
import type { ConversationRecord, DesktopApi, MenuCommand } from '../shared/desktop';
import type { Adjustment, Measurements, PatternEngine, PatternSession } from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import { useWorkspace } from './useWorkspace';

const m = { neckTotal: 461.5 } as Measurements;
const session = (source: string) => ({
  source, options: {}, measurements: ok(m), pattern: { styleName: source, size: '50', sizes: ['50'], pieces: [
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
  return { promise: new Promise<T>((done) => { resolve = done; }), resolve };
}

function setup() {
  let menu: (command: MenuCommand) => void = () => undefined;
  let nextFile = 'A';
  const records = new Map<string, ConversationRecord>();
  const api = {
    openDxf: jest.fn(async () => ok({ documentId: nextFile, fileName: `${nextFile}.dxf`, text: nextFile })),
    suggestExportName: jest.fn(async (id: string) => `${id}_v2.dxf`),
    saveDxf: jest.fn(async () => ok({ fileName: 'x', originalFileName: 'y' })),
    pickAttachments: jest.fn(async (): Promise<Result<unknown, unknown>> => ok([{ id: 'photo', name: 'photo.png', kind: 'image', bytes: 1 }])),
    removeAttachment: jest.fn(async () => undefined),
    analyze: jest.fn(async (_id: string, { question }: { question: string }) => ok(analysis(question))),
    propose: jest.fn(async () => ok(proposals(ALL))),
    cancelAi: jest.fn(async () => undefined),
    listConversations: jest.fn(async () => [...records.values()]),
    loadConversation: jest.fn(async (id: string) => records.get(id) ?? null),
    saveConversation: jest.fn(async (r: ConversationRecord) => { records.set(r.id, JSON.parse(JSON.stringify(r)) as ConversationRecord); }),
    onMenuCommand: (listener: typeof menu) => { menu = listener; return () => undefined; },
  };
  const refused = new Set<string>();
  const engine = {
    open: (source: string) => ok(session(source)),
    preview: (before: PatternSession, adjustment: Adjustment) => refused.has(adjustment.kind)
      ? err({ code: 'invalid-geometry', message: '' })
      : ok({ before, after: session(`${before.source}+${adjustment.kind}`), adjustment, measurementsBefore: m, measurementsAfter: m, changedEdges: [], warnings: [] }),
    exportDxf: (s: PatternSession) => ok(s.source),
  } as unknown as PatternEngine;
  const { result } = renderHook(() => useWorkspace(api as unknown as DesktopApi, engine));
  const now = () => result.current;
  const command = (name: MenuCommand) => act(async () => { menu(name); });
  const openFile = async (name: string) => { nextFile = name; await command('open'); };
  const type = (text: string) => act(() => now().setDraftText(text));
  const pick = (edgeId: string) => act(() => now().select({ area: null, edges: [{ pieceId: 'p', edgeId }] }));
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
