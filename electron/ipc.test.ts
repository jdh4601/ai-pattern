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

const setUp = (isTrusted = true) => {
  const handlers = {
    openDxf: jest.fn(async () => ok({ documentId: ID, fileName: 'a.dxf', text: '' })),
    suggestExportName: jest.fn(async () => 'a_v2.dxf'),
    saveDxf: jest.fn(async () => ok({ fileName: 'a_v2.dxf', originalFileName: 'a.dxf' })),
    pickAttachments: jest.fn(async () => ok([])),
    removeAttachment: jest.fn(async () => undefined),
    analyze: jest.fn(async () => ok(analysisReply)),
    propose: jest.fn(async () => ok({ proposals: [], evidence: [] })),
    cancelAi: jest.fn(async () => undefined),
    hasApiKey: jest.fn(async () => true),
    setApiKey: jest.fn(async () => ok(undefined)),
    clearApiKey: jest.fn(async () => ok(undefined)),
    listConversations: jest.fn(async () => []),
    loadConversation: jest.fn(async () => record),
    saveConversation: jest.fn(async () => undefined),
  };
  const channels = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>>();
  registerIpc({ handle: (channel, listener) => { channels.set(channel, listener); } }, handlers as DesktopHandlers, () => isTrusted);
  const invoke = (name: keyof DesktopApi, ...args: unknown[]) => channels.get(name)!({} as IpcMainInvokeEvent, ...args);
  return { handlers, channels, invoke };
};

const VALID: Readonly<Record<keyof DesktopHandlers, readonly unknown[]>> = {
  openDxf: [], suggestExportName: [ID], saveDxf: [ID, 'a.dxf', 'text'], pickAttachments: ['files'], removeAttachment: [ID],
  analyze: ['r1', context], propose: ['r1', solutionRequest], cancelAi: ['r1'], hasApiKey: [], setApiKey: ['key'],
  clearApiKey: [], listConversations: [], loadConversation: [ID], saveConversation: [record],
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
  ['saveDxf', [ID, 'a.dxf']],
  ['pickAttachments', ['/etc']],
  ['analyze', ['r1', { ...context, measurements: { ...context.measurements, neckTotal: Number.NaN } }]],
  ['analyze', ['r1', { ...context, attachmentIds: 'all' }]],
  ['propose', ['r1', { ...solutionRequest, symptomId: 'collar-tip-drops' }]],
  ['setApiKey', [{}]],
  ['suggestExportName', [1]],
  ['loadConversation', ['../secret']],
])('%s does not act on wrong arguments', async (name, args) => {
  const { invoke, handlers } = setUp();
  await invoke(name, ...args);
  expect(handlers[name]).not.toHaveBeenCalled();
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
