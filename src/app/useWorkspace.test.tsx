/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import type { SolutionAdvice, SymptomAnalysis } from '../shared/ai';
import type { ConversationRecord, DesktopApi, MenuCommand } from '../shared/desktop';
import type { Measurements, PatternEngine, PatternSession, SolutionPreview } from '../shared/pattern';
import { err, ok } from '../shared/result';
import { useWorkspace } from './useWorkspace';

const m = { neckTotal: 461.5, collarLength: 439.8, frontNeckWidth: 78 } as Measurements;
const session = (source: string) => ({
  source, options: {}, measurements: ok(m),
  pattern: { styleName: 'POLO', size: '50', sizes: ['50', '52'], pieces: [], placements: [] },
}) as unknown as PatternSession;
const analysis: SymptomAnalysis = {
  conversationTitle: '카라 처짐',
  heading: '카라 진단',
  intro: '진단 요약',
  evidence: [],
  symptoms: [
    { id: 'neck-tension', title: '목둘레 당김', summary: '당김', checkPoint: '확인', canModify: true },
    { id: 'fabric-check', title: '원단 복원력', summary: '원단', checkPoint: '확인', canModify: false },
  ],
};
const advice: SolutionAdvice = {
  summary: '제안 요약',
  evidence: [],
  proposals: [
    {
      adjustment: { kind: 'narrow-neck', mm: 5 },
      title: '목너비 축소',
      guide: '목둘레 줄이기',
      description: ['목너비를 줄입니다.'],
      appliedSummary: '목너비를 줄였습니다.',
      reason: '목이 넓습니다.',
    },
    {
      adjustment: { kind: 'raise-front-neck', mm: 999 },
      title: '앞목 과도 올림',
      guide: '안내',
      description: ['설명'],
      appliedSummary: '적용됨',
      reason: '',
    },
    {
      adjustment: { kind: 'match-collar' },
      title: '카라 길이 맞춤',
      guide: '카라만 조정',
      description: ['카라 길이를 맞춥니다.'],
      appliedSummary: '카라 길이를 맞췄습니다.',
      reason: '',
    },
  ],
};

function setup(overrides: Partial<DesktopApi> = {}, engineOverrides: Partial<PatternEngine> = {}) {
  let menu: (command: MenuCommand) => void = () => undefined;
  const desktop = {
    openDxf: jest.fn(async () => ok({ documentId: 'd', fileName: 'polo.dxf', text: 'original' })),
    suggestExportName: jest.fn(async () => 'polo_v2.dxf'),
    saveDxf: jest.fn(async () => ok({ fileName: 'polo_v2.dxf', originalFileName: 'polo.dxf' })),
    pickAttachments: jest.fn(async () => ok([{ id: 'a', name: 'a.png', kind: 'image', bytes: 1 }])),
    removeAttachment: jest.fn(async () => undefined),
    analyze: jest.fn(async () => ok(analysis)),
    propose: jest.fn(async () => ok(advice)),
    cancelAi: jest.fn(async () => undefined),
    hasApiKey: jest.fn(async () => true),
    setApiKey: jest.fn(async () => ok(undefined)),
    clearApiKey: jest.fn(async () => ok(undefined)),
    listConversations: jest.fn(async () => []),
    loadConversation: jest.fn(async () => null),
    saveConversation: jest.fn(async () => undefined),
    onMenuCommand: (listener: typeof menu) => { menu = listener; return () => undefined; },
    ...overrides,
  } as unknown as jest.Mocked<DesktopApi>;
  const engine = {
    open: jest.fn((source: string) => ok(session(source))),
    preview: jest.fn((before: PatternSession, adjustment) => adjustment.mm === 999
      ? err({ code: 'invalid-geometry', message: '' })
      : ok({ before, after: session(adjustment.kind), adjustment, measurementsBefore: m, measurementsAfter: m, changedEdges: [], warnings: [] } as SolutionPreview)),
    exportDxf: jest.fn((s: PatternSession) => ok(s.source)),
    selectEdges: jest.fn(() => []),
    snap: jest.fn(() => null),
    ...engineOverrides,
  } as unknown as jest.Mocked<PatternEngine>;
  const hook = renderHook(() => useWorkspace(desktop, engine));
  const command = (name: MenuCommand) => act(async () => { menu(name); });
  const ask = async () => {
    await command('open');
    act(() => hook.result.current.setDraftText('카라가 처져요'));
    await act(async () => { await hook.result.current.send(); });
  };
  const reachSolutions = async () => {
    await ask();
    await act(async () => { await hook.result.current.chooseSymptom('neck-tension'); });
  };
  return { desktop, engine, hook, command, ask, reachSolutions, current: () => hook.result.current };
}

test('asking and choosing a modifiable diagnosis reaches the solutions', async () => {
  const { current, reachSolutions, desktop } = setup();
  await reachSolutions();
  expect(current().state.step.name).toBe('solutions');
  expect(desktop.propose.mock.calls[0]![1]).toMatchObject({ symptomId: 'neck-tension', question: '카라가 처져요', measurements: m });
});

test('a proposal that breaks the outline is left out and reported', async () => {
  const { current, reachSolutions } = setup();
  await reachSolutions();
  const { step } = current().state;
  expect(step.name === 'solutions' && step.cards.map(({ preview }) => preview.adjustment.kind)).toEqual(['narrow-neck', 'match-collar']);
  expect(current().notice).toContain('1개');
});

test('no usable proposal is an error, not an empty screen', async () => {
  const { current, reachSolutions } = setup({}, { preview: () => err({ code: 'invalid-geometry', message: '' }) });
  await reachSolutions();
  expect(current().state.step.name).toBe('symptoms');
  expect(current().state.error?.code).toBe('invalid-response');
});

test('a connection failure stops and keeps the question', async () => {
  const { current, ask, engine } = setup({ analyze: async () => err({ code: 'connection-failed', message: '연결 실패' }) });
  await ask();
  expect(current().state).toMatchObject({ step: { name: 'compose' }, draft: { text: '카라가 처져요' }, error: { message: '연결 실패' } });
  expect(engine.preview).not.toHaveBeenCalled();
});

test('a rejected bridge call is shown instead of hanging', async () => {
  const { current, ask } = setup({ analyze: async () => { throw new Error('ipc'); } });
  await ask();
  expect(current().state.step.name).toBe('compose');
  expect(current().state.error?.code).toBe('connection-failed');
});

test('the menu undoes an applied solution and exports the current pattern', async () => {
  const { current, reachSolutions, command, desktop } = setup();
  await reachSolutions();
  act(() => current().apply());
  await command('export');
  expect(current().dialog).toMatchObject({ name: 'export', fileName: 'polo_v2.dxf' });
  await act(async () => { await current().confirmExport(); });
  expect(desktop.saveDxf).toHaveBeenCalledWith('d', 'polo_v2.dxf', 'narrow-neck');
  expect(current().dialog).toMatchObject({ name: 'exported', originalFileName: 'polo.dxf' });
  act(() => current().closeDialog());
  await command('undo');
  expect(current().state.step.name).toBe('solutions');
});

test('export is refused before anything has changed', async () => {
  const { current, command } = setup();
  await command('open');
  await command('export');
  expect(current().dialog).toBeNull();
  expect(current().notice).toContain('적용한 수정');
});

test('a failed check keeps the dialog open and saves nothing', async () => {
  const { current, reachSolutions, command, desktop } = setup({}, { exportDxf: () => err({ code: 'verification-failed', message: '치수 불일치' }) });
  await reachSolutions();
  act(() => current().apply());
  await command('export');
  await act(async () => { await current().confirmExport(); });
  expect(desktop.saveDxf).not.toHaveBeenCalled();
  expect(current().dialog).toMatchObject({ name: 'export', error: '치수 불일치', isSaving: false });
});

test('unidentified pieces open the piece dialog, and the choice reopens the file', async () => {
  const unmeasured = { ...session('x'), measurements: err({ code: 'pieces-unidentified', message: '조각을 지정해 주세요.' }) } as PatternSession;
  const open = jest.fn((_: string, options?: object) => ok(options && 'pieceRoles' in options ? session('x') : unmeasured));
  const { current, command } = setup({}, { open } as never);
  await command('open');
  expect(current().dialog).toMatchObject({ name: 'pieces' });
  act(() => current().assignRoles({ pieceRoles: { p: 'front' }, edgeRoles: {} }));
  expect(open).toHaveBeenLastCalledWith('x', { pieceRoles: { p: 'front' }, edgeRoles: {} });
  expect(current().dialog).toBeNull();
});

test('a file without a base size asks for one', async () => {
  const open = jest.fn((_: string, options?: { size?: string }) => options?.size
    ? ok(session('x')) : err({ code: 'size-required', message: '사이즈', sizes: ['36', '38'] }));
  const { current, command } = setup({}, { open } as never);
  await command('open');
  expect(current().dialog).toMatchObject({ name: 'open-options', sizes: ['36', '38'], needsUnits: false });
  act(() => current().chooseOpenOptions({ size: '38' }));
  expect(current().state.document?.fileName).toBe('polo.dxf');
});

test('cancelling the file picker changes nothing', async () => {
  const { current, command } = setup({ openDxf: async () => err({ code: 'cancelled', message: '' }) });
  await command('open');
  expect(current().state.document).toBeNull();
  expect(current().notice).toBeNull();
});

test('an answered conversation is saved once under one id and can be reopened', async () => {
  const records = new Map<string, ConversationRecord>();
  const { current, reachSolutions } = setup({
    saveConversation: async (record) => { records.set(record.id, JSON.parse(JSON.stringify(record)) as ConversationRecord); },
    loadConversation: async (id) => records.get(id) ?? null,
    listConversations: async () => [...records.values()],
  });
  await reachSolutions();
  expect(current().history).toMatchObject([{ title: '카라 처짐' }]);
  act(() => current().newConversation());
  expect(current().state.step.name).toBe('compose');
  await act(async () => { await current().openConversation([...records.keys()][0]!); });
  expect(current().state).toMatchObject({ title: '카라 처짐', step: { name: 'solutions' } });
  expect(records.size).toBe(1);
});

test('a key that could not be deleted is reported and stays registered', async () => {
  const clearApiKey = jest.fn(async () => err({ code: 'missing-key', message: '삭제하지 못했습니다' }));
  const { current, command } = setup({ clearApiKey } as never);
  await command('settings');
  await act(async () => { await current().clearApiKey(); });
  expect(current().dialog).toMatchObject({ name: 'settings', hasKey: true, error: '삭제하지 못했습니다' });
});

test('the fit command asks the canvas once per use', async () => {
  const { current, command } = setup();
  await command('fit-view');
  await command('fit-view');
  expect(current().fitRequest).toBe(2);
});

test('a piece with a new role loses the line roles chosen for its old role', async () => {
  const opened = (source: string, options = {}) => {
    const base = session(source);
    const pieces = [{ id: 'p', role: 'front', edges: [] }, { id: 'q', role: 'back', edges: [] }];
    return ok({ ...base, options, pattern: { ...base.pattern, pieces } });
  };
  const open = jest.fn(opened);
  const { current, command } = setup({}, { open } as never);
  await command('open');
  act(() => current().assignRoles({ pieceRoles: { p: 'front', q: 'back' }, edgeRoles: { 'p/1': 'front-neck', 'q/1': 'back-neck' } }));
  act(() => current().assignRoles({ pieceRoles: { p: 'collar', q: 'back' }, edgeRoles: {} }));
  expect(open).toHaveBeenLastCalledWith('original', {
    pieceRoles: { p: 'collar', q: 'back' }, edgeRoles: { 'q/1': 'back-neck' },
  });
});

test('a pattern that no choice can make measurable shows the reason, not the piece dialog', async () => {
  const seams = { ...session('x'), measurements: err({ code: 'unsupported-pattern', message: '재봉선이 따로 있습니다.' }) } as PatternSession;
  const { current, command, desktop } = setup({}, { open: jest.fn(() => ok(seams)) } as never);
  await command('open');
  expect(current()).toMatchObject({ dialog: null, notice: '재봉선이 따로 있습니다.' });
  act(() => { current().dismissNotice(); current().setDraftText('카라가 처져요'); });
  await act(async () => { await current().send(); });
  expect(current()).toMatchObject({ dialog: null, notice: '재봉선이 따로 있습니다.' });
  expect(desktop.analyze).not.toHaveBeenCalled();
});

test('sending a question before opening a pattern asks the user to open a DXF first', async () => {
  const { current, desktop } = setup();
  act(() => current().setDraftText('카라가 처져요'));
  await act(async () => { await current().send(); });
  expect(current().notice).toContain('DXF');
  expect(desktop.analyze).not.toHaveBeenCalled();
});
test('intentionally empty proposals stay on solutions step with the AI summary', async () => {
  const emptyAdvice: SolutionAdvice = {
    summary: '목둘레와 카라를 모두 고정한 채 차이를 0으로 만들 수 없습니다.',
    proposals: [],
    evidence: [],
  };
  const { current, reachSolutions } = setup({ propose: jest.fn(async () => ok(emptyAdvice)) });
  await reachSolutions();
  expect(current().state.step).toMatchObject({
    name: 'solutions',
    summary: '목둘레와 카라를 모두 고정한 채 차이를 0으로 만들 수 없습니다.',
    cards: [],
  });
  expect(current().state.error).toBeNull();
});

test('follow-up questions carry previous conversation history', async () => {
  const { current, ask, desktop } = setup();
  await ask();
  act(() => current().setDraftText('그럼 카라만 맞추면 어때요?'));
  await act(async () => { await current().send(); });
  expect(desktop.analyze.mock.calls[1]![1].history).toEqual([
    { question: '카라가 처져요', heading: '카라 진단', intro: '진단 요약' },
  ]);
});

test('opening a saved conversation before opening a pattern asks the user to open a DXF first', async () => {
  const { current, desktop } = setup();
  await act(async () => { await current().openConversation('c1'); });
  expect(current().notice).toContain('DXF');
  expect(desktop.loadConversation).not.toHaveBeenCalled();
});
