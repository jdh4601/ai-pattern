/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { patternEngine } from '../core';
import { jacket, JACKET_UP } from '../core/sample';
import type { SolutionAdvice, SymptomAnalysis } from '../shared/ai';
import type { ConversationRecord, DesktopApi, MenuCommand } from '../shared/desktop';
import type { VersionRecord } from '../shared/version-history';
import type { Measurements, PatternEngine, PatternSession, SolutionPreview } from '../shared/pattern';
import { err, ok } from '../shared/result';
import { useWorkspace } from './useWorkspace';

const m: Measurements = {
  frontNeckHalf: 1, backNeckHalf: 1, neckTotal: 461.5, collarLength: 439.8, frontNeckDepth: 1, frontNeckWidth: 78,
  backNeckWidth: 1, frontShoulder: 1, backShoulder: 1, armholeTotal: 1,
};
const session = (source: string) => ({
  source, options: {}, measurements: ok(m),
  pattern: { styleName: 'POLO', size: '50', units: 'mm', sizes: ['50', '52'], pieces: [], placements: [] },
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
    attachDropped: jest.fn(async () => ok([{ id: 'b', name: 'b.pdf', kind: 'pdf', bytes: 1 }])),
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
    loadVersionHistory: jest.fn(async () => []),
    appendVersion: jest.fn(async () => undefined),
    onAiDraft: () => () => undefined,
    onMenuCommand: (listener: typeof menu) => { menu = listener; return () => undefined; },
    ...overrides,
  } as unknown as jest.Mocked<DesktopApi>;
  const engine = {
    open: jest.fn((source: string) => ok(session(source))),
    preview: jest.fn((before: PatternSession, adjustment) => adjustment.mm === 999
      ? err({ code: 'invalid-geometry', message: '' })
      : ok({ before, after: session(adjustment.kind), adjustment, measurementsBefore: m, measurementsAfter: m, pieceLengths: [], changedEdges: [], warnings: [] } as SolutionPreview)),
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

test('a proposal that breaks the outline is left out and reported in step.skipped instead of notice', async () => {
  const { current, reachSolutions } = setup();
  await reachSolutions();
  const { step } = current().state;
  expect(step.name === 'solutions' && step.cards.map(({ preview }) => preview.adjustment.kind)).toEqual(['narrow-neck', 'match-collar']);
  expect(step.name === 'solutions' && step.skipped).toEqual([
    expect.objectContaining({ title: expect.any(String) as string, reason: expect.any(String) as string }),
  ]);
  expect(current().notice).toBeNull();
});

test('no usable proposal is an error, not an empty screen', async () => {
  const { current, reachSolutions } = setup({}, { preview: () => err({ code: 'invalid-geometry', message: '조정량을 줄여 주세요.' }) });
  await reachSolutions();
  expect(current().state.step.name).toBe('symptoms');
  expect(current().state.error).toMatchObject({ code: 'invalid-response', message: expect.stringContaining('조정량을 줄여 주세요.') as string });
});

test('a connection failure stops and keeps the question', async () => {
  const { current, ask, desktop } = setup({ analyze: async () => err({ code: 'connection-failed', message: '연결 실패' }) });
  await ask();
  expect(current().state).toMatchObject({ step: { name: 'compose' }, draft: { text: '카라가 처져요' }, error: { message: '연결 실패' } });
  expect(desktop.propose).not.toHaveBeenCalled();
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

test('a pattern that cannot be measured shows the reason and can still be asked about', async () => {
  const seams = { ...session('x'), measurements: err({ code: 'unsupported-pattern', message: '재봉선이 따로 있습니다.' }) } as PatternSession;
  const { current, command, desktop } = setup({}, { open: jest.fn(() => ok(seams)) } as never);
  await command('open');
  expect(current().dialog).toBeNull();
  expect(current().notice).toContain('재봉선이 따로 있습니다.');
  expect(current().notice).toContain('질문');
  act(() => { current().dismissNotice(); current().setDraftText('암홀이 당겨요'); });
  await act(async () => { await current().send(); });
  expect(current().dialog).toBeNull();
  expect(desktop.analyze.mock.calls[0]![1]).toMatchObject({ question: '암홀이 당겨요', measurements: null, lines: expect.any(Array) });
  expect(current().state.step.name).toBe('symptoms');
});

test('a question can be asked without choosing the pieces first', async () => {
  const unmeasured = { ...session('x'), measurements: err({ code: 'pieces-unidentified', message: '조각을 지정해 주세요.' }) } as PatternSession;
  const { current, command, desktop } = setup({}, { open: jest.fn(() => ok(unmeasured)) } as never);
  await command('open');
  act(() => { current().closeDialog(); current().setDraftText('소매가 좁아요'); });
  await act(async () => { await current().send(); });
  expect(current().dialog).toBeNull();
  expect(desktop.analyze).toHaveBeenCalledTimes(1);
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

test('handles settings failures, save success, clear success, and bridge rejections safely', async () => {
  const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const { current, command, desktop } = setup();
    desktop.hasApiKey.mockRejectedValueOnce(new Error('ipc'));
    await command('settings');
    expect(current().dialog).toBeNull();
    expect(current().notice).toContain('설정을 불러오지 못했습니다');

    desktop.hasApiKey.mockResolvedValueOnce(true);
    await command('settings');
    expect(current().dialog).toMatchObject({ name: 'settings', hasKey: true });

    desktop.setApiKey.mockRejectedValueOnce(new Error('ipc'));
    await act(async () => { await current().saveApiKey('sk-ant-test'); });
    expect(current().dialog).toMatchObject({ name: 'settings', isSaving: false, error: expect.stringContaining('저장하지 못했습니다') });

    desktop.clearApiKey.mockResolvedValueOnce(ok(undefined));
    await act(async () => { await current().clearApiKey(); });
    expect(current().dialog).toMatchObject({ name: 'settings', hasKey: false, error: null });

    desktop.setApiKey.mockResolvedValueOnce(ok(undefined));
    await act(async () => { await current().saveApiKey('sk-ant-test'); });
    expect(current().dialog).toBeNull();
  } finally {
    errorSpy.mockRestore();
  }
});

test('handles attachment errors, bridge rejections, and removeAttachment failures without crashing', async () => {
  const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const { current, desktop } = setup();
    desktop.pickAttachments.mockResolvedValueOnce(err({ code: 'unsupported', message: '지원하지 않는 파일' }));
    await act(async () => { await current().attach('files'); });
    expect(current().notice).toBe('지원하지 않는 파일');

    desktop.pickAttachments.mockRejectedValueOnce(new Error('ipc'));
    await act(async () => { await current().attach('files'); });
    expect(current().notice).toContain('첨부하지 못했습니다');

    desktop.pickAttachments.mockResolvedValueOnce(ok([{ id: 'a1', name: 'a.png', kind: 'image', bytes: 10 }]));
    await act(async () => { await current().attach('files'); });
    desktop.removeAttachment.mockRejectedValueOnce(new Error('ipc'));
    await act(async () => { await current().removeAttachment('a1'); });
    expect(current().state.draft.attachments).toEqual([]);
  } finally {
    errorSpy.mockRestore();
  }
});

test('handles conversation load null, load rejection, save rejection, and list rejection', async () => {
  const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const { current, command, desktop, ask } = setup();
    await command('open');
    desktop.loadConversation.mockResolvedValueOnce(null);
    await act(async () => { await current().openConversation('missing'); });
    expect(current().notice).toContain('찾지 못했습니다');

    desktop.loadConversation.mockRejectedValueOnce(new Error('disk'));
    await act(async () => { await current().openConversation('broken'); });
    expect(current().notice).toContain('불러오지 못했습니다');

    desktop.saveConversation.mockRejectedValueOnce(new Error('disk'));
    desktop.listConversations.mockRejectedValueOnce(new Error('disk'));
    await ask();
    expect(current().notice).toContain('불러오지 못했습니다');
  } finally {
    errorSpy.mockRestore();
  }
});

test('handles openDxf rejection, invalid-dxf notice, assignRoles failure, and export edge errors', async () => {
  const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const { current, command, desktop, engine, reachSolutions } = setup();
    await command('export');
    expect(current().notice).toContain('열린 패턴이 없어');

    desktop.openDxf.mockRejectedValueOnce(new Error('ipc'));
    await command('open');
    expect(current().notice).toContain('파일을 열지 못했습니다');

    engine.open.mockReturnValueOnce(err({ code: 'invalid-dxf', message: '손상된 DXF' }));
    await command('open');
    expect(current().dialog).toBeNull();
    expect(current().notice).toBe('손상된 DXF');

    await reachSolutions();
    engine.open.mockReturnValueOnce(err({ code: 'invalid-geometry', message: '역할 적용 불가' }));
    act(() => current().assignRoles({ pieceRoles: { p: 'front' }, edgeRoles: {} }));
    expect(current().notice).toBe('역할 적용 불가');

    act(() => current().apply());
    desktop.suggestExportName.mockRejectedValueOnce(new Error('ipc'));
    await command('export');
    expect(current().notice).toContain('내보낼 파일 이름을 만들지 못했습니다');

    await command('export');
    desktop.saveDxf.mockRejectedValueOnce(new Error('ipc'));
    await act(async () => { await current().confirmExport(); });
    expect(current().dialog).toMatchObject({ name: 'export', isSaving: false, error: expect.stringContaining('저장하지 못했습니다') });

    // Dialog closed while saveDxf is in flight -> falls back to notice
    let resolveSave!: (value: Awaited<ReturnType<DesktopApi['saveDxf']>>) => void;
    desktop.saveDxf.mockReturnValueOnce(new Promise((r) => { resolveSave = r; }));
    let saving!: Promise<void>;
    act(() => { saving = current().confirmExport(); });
    act(() => current().closeDialog());
    await act(async () => {
      resolveSave(ok({ fileName: 'polo_v2.dxf', originalFileName: 'polo.dxf' }));
      await saving;
    });
    expect(current().dialog).toBeNull();
    expect(current().notice).toContain('polo_v2.dxf');
  } finally {
    errorSpy.mockRestore();
  }
});

test('ignores non-modifiable symptom choices and recovers when cancelAi rejects', async () => {
  const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const { current, ask, desktop } = setup();
    await ask();
    await act(async () => { await current().chooseSymptom('fabric-check'); });
    expect(desktop.propose).not.toHaveBeenCalled();

    desktop.analyze.mockReturnValueOnce(new Promise(() => {}));
    desktop.cancelAi.mockRejectedValueOnce(new Error('ipc'));
    act(() => current().setDraftText('후속 질문'));
    act(() => { void current().send(); });
    await act(async () => { await current().cancel(); });
    expect(current().state.step.name).toBe('symptoms');
  } finally {
    errorSpy.mockRestore();
  }
});

test('a jacket without neck measurements is shortened, applied and exported', async () => {
  const change = { kind: 'change-length', mm: -30, pieceNames: ['Body_Front', 'Body_Back', 'Body_Panel'] };
  const shorten = { summary: '3cm 줄입니다.', evidence: [], proposals: [{ adjustment: change, title: '기장 줄이기', guide: '안내', description: ['설명'], appliedSummary: '완료', reason: '요청' }] };
  const { current, command, desktop } = setup({
    openDxf: jest.fn(async () => ok({ documentId: 'j', fileName: 'jacket.dxf', text: jacket(), pieceUp: JACKET_UP.pieceUp })),
    propose: jest.fn(async () => ok(shorten)),
  } as never, patternEngine);
  await command('open');
  expect(current().notice).toContain('기장·품 수정');
  act(() => current().setDraftText('기장을 3cm 줄여 주세요'));
  await act(async () => { await current().send(); });
  await act(async () => { await current().chooseSymptom('neck-tension'); });
  expect(desktop.propose.mock.calls[0]![1]).toMatchObject({ measurements: null, lengthPieces: [{ label: 'Body_Front', mm: 770 }, { label: 'Body_Back' }, { label: 'Body_Panel' }] });
  expect(current().state.step).toMatchObject({ name: 'solutions', cards: [{ preview: { pieceLengths: [{ name: 'Body_Front' }, {}, {}] } }] });
  act(() => current().apply());
  await command('export');
  await act(async () => { await current().confirmExport(); });
  const text = desktop.saveDxf.mock.calls[0]![2];
  expect(text).not.toBe(jacket());
  expect(patternEngine.open(text).ok).toBe(true);
});

test('answering the question of an unclear diagnosis asks again with the same context', async () => {
  const clarification = { question: '둘레와 깊이 중 무엇을 줄일까요?', options: ['둘레', '깊이'] };
  const unclear = { ...analysis, symptoms: [{ id: 'armhole', title: '암홀', summary: '', checkPoint: '', canModify: true, clarification }] };
  const { desktop, current, ask } = setup({ analyze: jest.fn(async () => ok(unclear)) as never });
  await ask();
  await act(async () => { await current().chooseSymptom('armhole'); });
  expect(desktop.propose).not.toHaveBeenCalled();
  await act(async () => { await current().answerSymptom('armhole', '깊이'); });
  expect(desktop.analyze).toHaveBeenCalledTimes(2);
  expect(desktop.analyze.mock.calls[1]![1]).toMatchObject({
    question: '둘레와 깊이 중 무엇을 줄일까요?\n→ 깊이', history: [{ question: '카라가 처져요' }],
  });
  await act(async () => { await current().answerSymptom('missing', '깊이'); });
  expect(desktop.analyze).toHaveBeenCalledTimes(2);
});

test('version history saves only metadata, reopens at original, and calculates a saved version only on selection', async () => {
  const saved: VersionRecord[] = [];
  const { current, reachSolutions, command, desktop, engine } = setup({
    loadVersionHistory: jest.fn(async () => [...saved]),
    appendVersion: jest.fn(async (_documentId, _scope, record) => { saved.push(record); }),
  });
  await reachSolutions();
  act(() => current().apply());
  await act(async () => undefined);
  expect(saved).toHaveLength(1);
  expect(saved[0]).toEqual({ id: expect.any(String), parentId: 'original', createdAt: expect.any(String), title: '목너비 축소', adjustment: { kind: 'narrow-neck', mm: 5 }, calculationVersion: 3 });
  engine.preview.mockClear();
  await command('open');
  expect(current().state.document?.session.source).toBe('original');
  expect(current().state.versionHistory?.entries).toHaveLength(1);
  expect(engine.preview).not.toHaveBeenCalled();
  await act(async () => { await current().goVersion(saved[0]!.id); });
  expect(current().state.document?.session.source).toBe('narrow-neck');
  expect(engine.preview).toHaveBeenCalledTimes(1);
  expect(desktop.appendVersion).toHaveBeenCalledTimes(1);
  await act(async () => { await current().goVersion('original'); });
  expect(current().state.document?.session.source).toBe('original');
  expect(current().state.versionHistory?.entries).toHaveLength(1);
  await act(async () => { await current().goVersion('original'); });
  expect(current().state.document?.session.source).toBe('original'); // the current version leads nowhere else
});

test('unreplayable versions remain in the history and never change the current drawing', async () => {
  const records = [{ id: 'bad', parentId: 'original', title: '위험한 수정', createdAt: '2026-12-28T01:00:00Z', adjustment: { kind: 'raise-front-neck', mm: 999 } as const },
    { id: 'child', parentId: 'bad', title: '이어서 수정', createdAt: '2026-12-28T01:01:00Z', adjustment: { kind: 'narrow-neck', mm: 5 } as const }];
  const { current, command, engine } = setup({ loadVersionHistory: jest.fn(async () => records) });
  await command('open');
  expect(engine.preview).not.toHaveBeenCalled();
  await act(async () => { await current().goVersion('child'); });
  expect(current().state.document?.session.source).toBe('original');
  expect(current().state.versionHistory?.entries.map(v => v.unavailable)).toEqual([true, true]);
  expect(current().notice).toContain('다시 만들 수 없습니다');
});


test('AI receives only the edits on the visible branch, including a lazily replayed version', async () => {
  const records: VersionRecord[] = [
    { id: 'v1', parentId: 'original', title: '첫 수정', createdAt: '2026-12-28T01:00:00Z', adjustment: { kind: 'narrow-neck', mm: 5 } },
    { id: 'v2', parentId: 'v1', title: '둘째 수정', createdAt: '2026-12-28T01:01:00Z', adjustment: { kind: 'raise-front-neck', mm: 7 } },
  ];
  const { current, command, desktop } = setup({ loadVersionHistory: jest.fn(async () => records) });
  await command('open');
  await act(async () => { await current().goVersion('v2'); });
  act(() => current().setDraftText('수정한 도면이 어떤가요?'));
  await act(async () => { await current().send(); });
  const applied = () => desktop.analyze.mock.calls.at(-1)![1].history?.flatMap(turn => turn.appliedAdjustment ?? []) ?? [];
  expect(applied()).toEqual(records.map(r => r.adjustment));
  await act(async () => { await current().goVersion('v1'); });
  act(() => current().setDraftText('앞 수정만 적용했어요'));
  await act(async () => { await current().send(); });
  expect(applied()).toEqual([records[0]!.adjustment]);
  await act(async () => { await current().goVersion('original'); });
  act(() => current().setDraftText('원본으로 돌아왔어요'));
  await act(async () => { await current().send(); });
  expect(applied()).toEqual([]);
});

test('a delayed version list cannot replace another opened file or selected size', async () => {
  let complete!: (records: readonly VersionRecord[]) => void;
  const load = jest.fn().mockReturnValueOnce(new Promise<readonly VersionRecord[]>(resolve => { complete = resolve; })).mockResolvedValue([]);
  const { current, command, desktop } = setup({ loadVersionHistory: load });
  await command('open');
  expect(load).toHaveBeenCalledWith('d', { size: '50', units: 'mm' });
  desktop.openDxf.mockResolvedValueOnce(ok({ documentId: 'other', fileName: 'different.dxf', text: 'other' }));
  await command('open');
  await act(async () => { complete([{ id: 'old', parentId: 'original', title: '첫 파일', createdAt: '2026-12-28T01:00:00Z', adjustment: { kind: 'match-collar' } }]); });
  expect(current().state.document?.id).toBe('other');
  expect(current().state.versionHistory?.entries).toEqual([]);
});

test('dropped files join the ones that were attached before', async () => {
  const { current, desktop } = setup();
  await act(async () => { await current().attach('files'); });
  const files = [new File(['x'], 'b.pdf')];
  await act(async () => { await current().attachDropped(files); });
  expect(desktop.attachDropped).toHaveBeenCalledWith(files);
  expect(current().state.draft.attachments.map(({ name }) => name)).toEqual(['a.png', 'b.pdf']);
});

test('the text of an answer appears while the request is running', async () => {
  let write: Parameters<DesktopApi['onAiDraft']>[0] = () => undefined;
  let finish: () => void = () => undefined;
  const analyze = jest.fn(() => new Promise((resolve) => { finish = () => resolve(ok(analysis)); }));
  const { current, command } = setup({ analyze: analyze as never, onAiDraft: (listener) => { write = listener; return () => undefined; } });
  await command('open');
  act(() => current().setDraftText('카라가 처져요'));
  let sending!: Promise<void>;
  act(() => { sending = current().send(); });
  const [requestId] = analyze.mock.calls[0] as unknown as [string];
  act(() => write({ requestId, text: '진단' }));
  expect(current().state.step).toMatchObject({ name: 'analyzing', draft: '진단' });
  await act(async () => { finish(); await sending; });
  expect(current().state.step.name).toBe('symptoms');
});
