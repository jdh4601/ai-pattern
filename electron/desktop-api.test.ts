import { EventEmitter } from 'node:events';

import type { MenuCommand } from '../src/shared/desktop';
import { AI_DRAFT, EDIT_TEXT, MENU_COMMAND } from './channels';
import { createDesktopApi } from './desktop-api';
import { ARGUMENTS } from './ipc-schemas';

const setUp = (isTyping = false) => {
  const events = new EventEmitter();
  const ipc = {
    invoke: jest.fn(async () => 'reply'),
    send: jest.fn(),
    on: (channel: string, listener: (...args: unknown[]) => void) => { events.on(channel, listener); },
    removeListener: (channel: string, listener: (...args: unknown[]) => void) => { events.removeListener(channel, listener); },
  };
  const api = createDesktopApi(ipc as unknown as Parameters<typeof createDesktopApi>[0], () => isTyping, ({ name }) => (name ? `/files/${name}` : ''));
  const press = (command: MenuCommand) => events.emit(MENU_COMMAND, { sender: 'secret' }, command);
  return { api, ipc, press, events };
};

it('offers exactly the functions that the main process handles, and the events', () => {
  expect(Object.keys(setUp().api).sort()).toEqual([...Object.keys(ARGUMENTS), 'onMenuCommand', 'onAiDraft'].sort());
});

it('passes arguments to the main process and returns its reply', async () => {
  const { api, ipc } = setUp();
  expect(await api.saveDxf('d', 'a.dxf', 'text')).toBe('reply');
  expect(ipc.invoke).toHaveBeenCalledWith('saveDxf', 'd', 'a.dxf', 'text');
});

it('hands over the paths of dropped files, which the page does not know', async () => {
  const { api, ipc } = setUp();
  await api.attachDropped([new File([], 'a.png'), new File([], 'b.pdf')]);
  expect(ipc.invoke).toHaveBeenCalledWith('attachDropped', ['/files/a.png', '/files/b.pdf']);
});

it('takes only real files from the page, never paths that the page made up', async () => {
  const { api, ipc } = setUp();
  const forged = { length: 1, map: () => ['/etc/hosts'] } as unknown as readonly File[];
  await expect(api.attachDropped(forged)).rejects.toThrow();
  await expect(api.attachDropped([new File([], '')])).rejects.toThrow(); // made by the page, so it has no path
  expect(ipc.invoke).not.toHaveBeenCalled();
});

it('tells the window about menu commands until it stops listening', () => {
  const { api, press, events } = setUp();
  const listener = jest.fn();
  const stop = api.onMenuCommand(listener);
  press('undo');
  stop();
  press('redo');
  expect(listener.mock.calls).toEqual([['undo']]);
  expect(events.listenerCount(MENU_COMMAND)).toBe(0);
});

it('undoes typing instead of the pattern while the user is typing', () => {
  const { api, ipc, press } = setUp(true);
  const listener = jest.fn();
  api.onMenuCommand(listener);
  for (const command of ['undo', 'redo', 'open'] as const) press(command);
  expect(ipc.send.mock.calls).toEqual([[EDIT_TEXT, 'undo'], [EDIT_TEXT, 'redo']]);
  expect(listener.mock.calls).toEqual([['open']]);
});

it('passes on the text of an answer that is being written until the window stops listening', () => {
  const { api, events } = setUp();
  const listener = jest.fn();
  const stop = api.onAiDraft(listener);
  events.emit(AI_DRAFT, { sender: 'secret' }, { requestId: 'r', text: '글' });
  stop();
  events.emit(AI_DRAFT, { sender: 'secret' }, { requestId: 'r', text: '글자' });
  expect(listener.mock.calls).toEqual([[{ requestId: 'r', text: '글' }]]);
});
