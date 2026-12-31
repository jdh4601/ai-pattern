import type { IpcMain, IpcMainInvokeEvent } from 'electron';

import { aiError } from '../src/ai/errors';
import type { FileError } from '../src/shared/desktop';
import { err, ok } from '../src/shared/result';
import type { Result } from '../src/shared/result';
import { FALLBACK_NAME } from './dxf-files';
import { ARGUMENTS, sanitizeAiReply } from './ipc-schemas';
import type { DesktopHandlers } from './ipc-schemas';
import { logFailure } from './log';

export type { DesktopHandlers } from './ipc-schemas';

type Name = keyof DesktopHandlers;
type Reply<N extends Name> = Awaited<ReturnType<DesktopHandlers[N]>>;

const fileFailure = (code: FileError['code'], message: string) => (): Result<never, FileError> => err({ code, message });
const aiFailure = () => err(aiError('invalid-response', '예상하지 못한 문제로 요청을 처리하지 못했습니다. 다시 보내 주세요.'));
const nothing = (): undefined => undefined;

/** What the window gets when a call fails in a way the handler did not foresee. */
const ON_FAILURE: { readonly [N in Name]: () => Reply<N> } = {
  openDxf: fileFailure('unreadable', '파일을 열지 못했습니다. 다시 시도해 주세요.'),
  listTemplates: fileFailure('unreadable', '원형을 불러오지 못했습니다. 다시 시도해 주세요.'),
  openTemplateFolder: fileFailure('unreadable', '원형 폴더를 열지 못했습니다. 다시 시도해 주세요.'),
  suggestExportName: () => FALLBACK_NAME,
  saveDxf: fileFailure('write-failed', '파일을 저장하지 못했습니다. 다시 시도해 주세요.'),
  saveDirections: () => { throw new Error('확인한 방향을 저장하지 못했습니다.'); },
  saveSeams: () => { throw new Error('확인한 봉제선을 저장하지 못했습니다.'); },
  pickAttachments: fileFailure('unreadable', '파일을 첨부하지 못했습니다. 다시 시도해 주세요.'),
  attachDropped: fileFailure('unreadable', '파일을 첨부하지 못했습니다. 다시 시도해 주세요.'),
  removeAttachment: nothing,
  analyze: aiFailure,
  propose: aiFailure,
  cancelAi: nothing,
  hasApiKey: () => false,
  setApiKey: () => err(aiError('missing-key', 'API 키를 저장하지 못했습니다. 다시 시도해 주세요.')),
  clearApiKey: () => err(aiError('missing-key', 'API 키를 삭제하지 못했습니다. 다시 시도해 주세요.')),
  listConversations: () => [],
  loadConversation: () => null,
  // The window shows its own notice when saving is rejected.
  saveConversation: () => { throw new Error('대화 기록을 저장하지 못했습니다.'); },
  loadVersionHistory: () => [],
  appendVersion: () => { throw new Error('수정 이력을 저장하지 못했습니다.'); },
};

const sanitizeReply = <N extends Name>(name: N, reply: Reply<N>): Reply<N> => {
  if ((name === 'analyze' || name === 'propose') && reply && typeof reply === 'object' && 'ok' in reply && reply.ok
    && reply.value !== null && typeof reply.value === 'object') {
    return ok(sanitizeAiReply(reply.value)) as Reply<N>;
  }
  return reply;
};

const call = async <N extends Name>(name: N, handlers: DesktopHandlers, args: unknown[]): Promise<Reply<N>> => {
  try {
    const parsed = ARGUMENTS[name].parse(args);
    // The compiler cannot relate the handler to its own arguments through a generic key.
    const handler = handlers[name] as (...values: unknown[]) => Promise<Reply<N>>;
    return sanitizeReply(name, await handler(...parsed));
  } catch (error) {
    logFailure(name, error);
    return ON_FAILURE[name]();
  }
};

export const registerIpc = (
  ipc: Pick<IpcMain, 'handle'>, handlers: DesktopHandlers, isTrusted: (event: IpcMainInvokeEvent) => boolean,
): void => {
  for (const name of Object.keys(ARGUMENTS) as Name[]) {
    ipc.handle(name, async (event, ...args: unknown[]) => {
      if (!isTrusted(event)) throw new Error('This page may not use the desktop functions.');
      return call(name, handlers, args);
    });
  }
};
