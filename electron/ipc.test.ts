import type { IpcMainInvokeEvent } from 'electron';

import { analysisReply, context, solutionRequest } from '../src/ai/testing';
import type { DesktopApi } from '../src/shared/desktop';
import { ok } from '../src/shared/result';
import { registerIpc } from './ipc';
import type { DesktopHandlers } from './ipc';
import { captureLog } from './testing';

let log: ReturnType<typeof captureLog>;
beforeEach(() => { log = captureLog(); });
afterEach(() => log.mockRestore());

const ID = '11111111-1111-4111-8111-111111111111';
const record = { id: ID, title: '대화', updatedAt: '2026-12-28T01:00:00.000Z', state: { step: 1 } };
const scope = { size: 'M', units: 'mm' };
const version = { id: ID, parentId: 'original', createdAt: record.updatedAt, title: '수정', adjustment: { kind: 'match-collar' } };

const setUp = (isTrusted = true) => {
  const handlers = {
    openDxf: jest.fn(async () => ok({ documentId: ID, fileName: 'a.dxf', text: '' })),
    listTemplates: jest.fn(async () => ok([])),
    openTemplateFolder: jest.fn(async () => ok(undefined)),
    suggestExportName: jest.fn(async () => 'a_v2.dxf'),
    saveDxf: jest.fn(async () => ok({ fileName: 'a_v2.dxf', originalFileName: 'a.dxf' })),
    saveDirections: jest.fn(async () => undefined),
    saveSeams: jest.fn(async () => undefined),
    pickAttachments: jest.fn(async () => ok([])),
    attachDropped: jest.fn(async () => ok([])),
    removeAttachment: jest.fn(async () => undefined),
    analyze: jest.fn(async () => ok(analysisReply)),
    propose: jest.fn(async () => ok({ summary: '', proposals: [], evidence: [] })),
    cancelAi: jest.fn(async () => undefined),
    hasApiKey: jest.fn(async () => true),
    setApiKey: jest.fn(async () => ok(undefined)),
    clearApiKey: jest.fn(async () => ok(undefined)),
    listConversations: jest.fn(async () => []),
    loadConversation: jest.fn(async () => record),
    saveConversation: jest.fn(async () => undefined),
    loadVersionHistory: jest.fn(async () => []),
    appendVersion: jest.fn(async () => undefined),
  };
  const channels = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>>();
  registerIpc({ handle: (channel, listener) => { channels.set(channel, listener); } }, handlers as DesktopHandlers, () => isTrusted);
  const invoke = (name: keyof DesktopApi, ...args: unknown[]) => channels.get(name)!({} as IpcMainInvokeEvent, ...args);
  return { handlers, channels, invoke };
};

const SEAM = { kind: 'side', a: [{ pieceId: 'Front_M', start: 1, count: 4, of: 20, copies: 1 }], b: [{ pieceId: 'Back_M', start: 0, count: 3, of: 18, copies: 1, isReversed: true }] };
const VALID: Readonly<Record<keyof DesktopHandlers, readonly unknown[]>> = {
  openDxf: [], listTemplates: [], openTemplateFolder: [], suggestExportName: [ID], saveDxf: [ID, 'a.dxf', 'text'], saveDirections: [ID, { Front_M: 'down' }], saveSeams: [ID, [SEAM]], pickAttachments: ['files'], attachDropped: [['/files/a.png']], removeAttachment: [ID],
  analyze: ['r1', context], propose: ['r1', solutionRequest], cancelAi: ['r1'], hasApiKey: [], setApiKey: ['key'],
  clearApiKey: [], listConversations: [], loadConversation: [ID], saveConversation: [record],
  loadVersionHistory: [ID, scope], appendVersion: [ID, scope, version],
};
const names = Object.keys(VALID) as (keyof DesktopHandlers)[];

it.each(names)('%s passes valid arguments on', async (name) => {
  const { invoke, handlers } = setUp();
  await invoke(name, ...VALID[name]);
  expect(handlers[name]).toHaveBeenCalledWith(...VALID[name]);
});

it.each(names)('%s refuses callers other than the app window', async (name) => {
  const { invoke, handlers } = setUp(false);
  await expect(invoke(name, ...VALID[name])).rejects.toThrow();
  expect(handlers[name]).not.toHaveBeenCalled();
});

it.each<[keyof DesktopHandlers, readonly unknown[]]>([
  ['openDxf', ['/etc/passwd']],
  ['listTemplates', ['/etc']],
  ['openTemplateFolder', ['/etc']],
  ['saveDxf', [ID, 'a.dxf']],
  ['saveDxf', [ID, 'a'.repeat(1001), 'text']],
  ['saveDxf', [ID, 'a.dxf', 'x'.repeat(60_000_001)]],
  ['pickAttachments', ['/etc']],
  ['attachDropped', [[]]],
  ['attachDropped', ['/files/a.png']],
  ['attachDropped', [['files/a.png']]],
  ['analyze', ['r1', { ...context, measurements: { ...context.measurements, neckTotal: Number.NaN } }]],
  ['analyze', ['r1', { ...context, measurements: { ...context.measurements, neckTotal: Number.POSITIVE_INFINITY } }]],
  ['analyze', ['r1', { ...context, measurements: { ...context.measurements, neckTotal: Number.NEGATIVE_INFINITY } }]],
  ['analyze', ['r1', { ...context, selection: [{ label: '앞목', mm: Number.POSITIVE_INFINITY }] }]],
  ['analyze', ['r1', { ...context, measurements: undefined }]],
  ['analyze', ['r1', { ...context, measurements: null, lines: [{ label: '앞판 1번 선', mm: Number.NaN }] }]],
  ['analyze', ['r1', { ...context, history: [{ question: 'q', heading: 'h', intro: 'i', appliedAdjustment: { kind: 'change-length', mm: 0, pieceNames: ['앞판'] } }] }]],
  ['analyze', ['r1', { ...context, history: [{ question: 'q', heading: 'h', intro: 'i', appliedAdjustment: { kind: 'change-length', mm: 20, pieceNames: [] } }] }]],
  ['analyze', ['r1', { ...context, attachmentIds: 'all' }]],
  ['analyze', ['r1', { ...context, attachmentIds: [''] }]],
  ['analyze', ['r1', { ...context, attachmentIds: ['a'.repeat(201)] }]],
  ['analyze', ['r1', { ...context, question: 'q'.repeat(100_001) }]],
  ['analyze', ['r1', { ...context, history: [{ question: 'q', heading: 'h', intro: 'i', appliedAdjustment: { kind: 'raise-front-neck', mm: 0 } }] }]],
  ['analyze', ['r1', { ...context, history: [{ question: 'q', heading: 'h', intro: 'i', appliedAdjustment: { kind: 'narrow-neck', mm: Number.POSITIVE_INFINITY } }] }]],
  ['analyze', ['r1', { ...context, history: Array.from({ length: 51 }, () => ({ question: 'q', heading: 'h', intro: 'i' })) }]],
  ['propose', ['r1', { ...solutionRequest, symptomId: '' }]],
  ['propose', ['r1', { ...solutionRequest, analysis: { ...solutionRequest.analysis, symptoms: [{ ...solutionRequest.analysis.symptoms[0]!, id: '' }] } }]],
  ['setApiKey', [{}]],
  ['setApiKey', ['k'.repeat(1001)]],
  ['suggestExportName', [1]],
  ['suggestExportName', ['']],
  ['suggestExportName', ['a'.repeat(201)]],
  ['hasApiKey', ['extra']],
  ['cancelAi', ['r1', 'extra']],
  ['loadConversation', ['../secret']],
  ['loadVersionHistory', [ID, { size: 'M', units: 'feet' }]],
])('%s does not act on wrong arguments', async (name, args) => {
  const { invoke, handlers } = setUp();
  await invoke(name, ...args);
  expect(handlers[name]).not.toHaveBeenCalled();
});

it('accepts boundary-valid IPC payloads including history with appliedAdjustment and long piece names', async () => {
  const { invoke, handlers } = setUp();
  const maxId = 'a'.repeat(200);
  await invoke('suggestExportName', maxId);
  expect(handlers.suggestExportName).toHaveBeenCalledWith(maxId);

  const richContext = {
    ...context,
    pieceNames: ['조각'.repeat(200)],
    history: [{
      question: '이전 질문',
      heading: '진단',
      intro: '요약',
      appliedTitle: '앞목 올리기',
      appliedAdjustment: { kind: 'raise-front-neck' as const, mm: 5 },
    }, {
      question: '두번째 질문',
      heading: '진단2',
      intro: '요약2',
      appliedAdjustment: { kind: 'match-collar' as const },
    }],
  };
  await invoke('analyze', maxId, richContext);
  expect(handlers.analyze).toHaveBeenCalledWith(maxId, richContext);

  await invoke('saveDxf', maxId, 'a'.repeat(1000), '0\nEOF');
  expect(handlers.saveDxf).toHaveBeenCalledTimes(1);

  await invoke('saveConversation', { ...record, updatedAt: '2026-12-28T10:00:00+09:00' });
  expect(handlers.saveConversation).toHaveBeenCalledTimes(1);
});

it('rejects saveConversation with offset-less timestamp or oversized title', async () => {
  const { invoke, handlers } = setUp();
  await expect(invoke('saveConversation', { ...record, updatedAt: '2026-12-28T01:00:00' })).rejects.toThrow();
  await expect(invoke('saveConversation', { ...record, title: 't'.repeat(1001) })).rejects.toThrow();
  expect(handlers.saveConversation).not.toHaveBeenCalled();
});

it('turns unexpected errors into values the window can show', async () => {
  const { invoke, handlers } = setUp();
  for (const name of names) handlers[name].mockRejectedValue(new Error('/Users/me/secret sk-ant-key') as never);
  const failed = (code: string) => ({ ok: false, error: { code, message: expect.stringMatching(/[가-힣]/) } });
  const call = (name: keyof DesktopHandlers) => invoke(name, ...VALID[name]);
  expect(await call('openDxf')).toEqual(failed('unreadable'));
  expect(await call('saveDxf')).toEqual(failed('write-failed'));
  expect(await call('pickAttachments')).toEqual(failed('unreadable'));
  expect(await call('analyze')).toEqual(failed('invalid-response'));
  expect(await call('propose')).toEqual(failed('invalid-response'));
  expect(await call('setApiKey')).toEqual(failed('missing-key'));
  expect(await call('suggestExportName')).toBe('패턴_v2.dxf');
  expect(await call('hasApiKey')).toBe(false);
  expect(await call('listConversations')).toEqual([]);
  expect(await call('loadConversation')).toBeNull();
  await expect(call('removeAttachment')).resolves.toBeUndefined();
  await expect(call('cancelAi')).resolves.toBeUndefined();
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/secret|sk-ant/);
});

it('rejects without details when a conversation or the key change is not saved', async () => {
  const { invoke, handlers } = setUp();
  handlers.saveConversation.mockRejectedValue(new Error('/Users/me/secret'));
  handlers.clearApiKey.mockRejectedValue(new Error('/Users/me/secret'));
  await expect(invoke('saveConversation', record)).rejects.toThrow(/^대화 기록을 저장하지 못했습니다\.$/);
  await expect(invoke('clearApiKey')).resolves.toMatchObject({ ok: false, error: { message: expect.stringContaining('삭제하지 못했습니다') } });
  await expect(invoke('saveConversation', { ...record, id: '../x' })).rejects.toThrow(/^대화 기록/);
});

it('analyze passes the lines of a pattern without measurements on', async () => {
  const { invoke, handlers } = setUp();
  const unmeasured = { ...context, measurements: null, lines: [{ label: '앞판 1번 선 (위쪽, 가로 곡선)', mm: 254 }] };
  await invoke('analyze', 'r1', unmeasured);
  expect(handlers.analyze).toHaveBeenCalledWith('r1', unmeasured);
});

it('propose accepts a pattern whose length alone can be changed', async () => {
  const { invoke, handlers } = setUp();
  const request = { ...solutionRequest, measurements: null, lines: [], lengthPieces: [{ label: '앞판', mm: 767 }],
    armhole: [{ label: '암홀 전체 둘레', mm: 484 }], bodyWidthPieces: [{ label: '앞판', mm: 277 }], sleeveWidthPieces: [{ label: '소매', mm: 253 }],
    history: [{ question: 'q', heading: 'h', intro: 'i', appliedAdjustment: { kind: 'change-length', mm: -20, pieceNames: ['앞판'] } }] };
  await invoke('propose', 'r1', request);
  expect(handlers.propose).toHaveBeenCalledWith('r1', request);
});


it.each([[ID, { Front_M: 'sideways' }], [ID, { ['a'.repeat(1001)]: 'up' }], [ID]])('a direction with wrong arguments is refused: %j', async (...args) => {
  const { invoke, handlers } = setUp();
  await expect(invoke('saveDirections', ...args)).rejects.toThrow('확인한 방향을 저장하지 못했습니다.');
  expect(handlers.saveDirections).not.toHaveBeenCalled();
});

it.each([[ID, { kind: 'side' }], [ID, [{ ...SEAM, kind: 'pocket' }]], [ID, [{ ...SEAM, a: [] }]], [ID]])('seams with wrong arguments are refused: %j', async (...args) => {
  const { invoke, handlers } = setUp();
  await expect(invoke('saveSeams', ...args)).rejects.toThrow('확인한 봉제선을 저장하지 못했습니다.');
  expect(handlers.saveSeams).not.toHaveBeenCalled();
});

it('tells the window when a direction could not be remembered', async () => {
  const { invoke, handlers } = setUp();
  handlers.saveDirections.mockRejectedValueOnce(new Error('/Users/x/secret'));
  await expect(invoke('saveDirections', ID, { Front_M: 'down' })).rejects.toThrow('확인한 방향을 저장하지 못했습니다.');
});

it('version persistence rejects bad kinds and ids, and strips drawing data from metadata', async () => {
  const { invoke, handlers } = setUp();
  await expect(invoke('appendVersion', ID, scope, { ...version, id: '../secret' })).rejects.toThrow('수정 이력을 저장하지 못했습니다.');
  await expect(invoke('appendVersion', ID, scope, { ...version, adjustment: { kind: 'unknown' } })).rejects.toThrow('수정 이력을 저장하지 못했습니다.');
  expect(handlers.appendVersion).not.toHaveBeenCalled();
  await invoke('appendVersion', ID, scope, { ...version, source: 'ignored', adjustment: { ...version.adjustment, points: [1, 2] } });
  expect(handlers.appendVersion).toHaveBeenCalledWith(ID, scope, version);
});

it('validates context usage returned to the renderer and strips invalid usage without breaking the reply', async () => {
  const { invoke, handlers } = setUp();
  handlers.analyze.mockResolvedValueOnce(ok({
    ...analysisReply,
    usage: { model: 'gpt-6.2-sol', usedTokens: 12_920, contextWindow: 258_400, secret: 'drop-me' } as never,
  }));
  expect(await invoke('analyze', 'r1', context)).toEqual(ok({
    ...analysisReply,
    usage: { model: 'gpt-6.2-sol', usedTokens: 12_920, contextWindow: 258_400 },
  }));

  handlers.analyze.mockResolvedValueOnce(ok({
    ...analysisReply,
    usage: { model: 'gpt-6.2-sol', usedTokens: -1, contextWindow: 0 } as never,
  }));
  expect(await invoke('analyze', 'r2', context)).toEqual(ok(analysisReply));

  handlers.propose.mockResolvedValueOnce(ok({
    summary: '요약',
    proposals: [],
    evidence: [],
    usage: { model: '', usedTokens: Number.NaN, contextWindow: null } as never,
  }));
  expect(await invoke('propose', 'r3', solutionRequest)).toEqual(ok({
    summary: '요약', proposals: [], evidence: [],
  }));
});
