import { EventEmitter } from 'node:events';

import type { Session, WebContents } from 'electron';

import { createAppPage } from './app-page';
import { denyPermissions, isAppFrame, keepOnPage } from './window-policy';

const page = createAppPage('/app/dist/index.html', undefined);

const setUp = () => {
  let openHandler: ((details: { url: string }) => { action: string }) | undefined;
  const contents = Object.assign(new EventEmitter(), {
    setWindowOpenHandler: (handler: typeof openHandler) => { openHandler = handler; },
  });
  keepOnPage(contents as unknown as WebContents, page);
  const isPrevented = (event: string, url: string): boolean => {
    const preventDefault = jest.fn();
    contents.emit(event, { preventDefault, url });
    return preventDefault.mock.calls.length > 0;
  };
  return { isPrevented, openWindow: (url: string) => openHandler?.({ url }) };
};

it('never opens another window', () => {
  const { openWindow } = setUp();
  expect(openWindow('https://example.com')).toEqual({ action: 'deny' });
  expect(openWindow(page.url)).toEqual({ action: 'deny' });
});

it.each(['will-navigate', 'will-frame-navigate', 'will-redirect'])('stops %s to anything but the app', (event) => {
  const { isPrevented } = setUp();
  expect(isPrevented(event, 'https://example.com')).toBe(true);
  expect(isPrevented(event, 'file:///Users/me/dropped.png')).toBe(true);
  expect(isPrevented(event, page.url)).toBe(false);
});

it('does not allow webviews', () => {
  expect(setUp().isPrevented('will-attach-webview', '')).toBe(true);
});

it('denies every web permission', () => {
  const session = {
    setPermissionRequestHandler: jest.fn(), setPermissionCheckHandler: jest.fn(), setDevicePermissionHandler: jest.fn(),
  };
  denyPermissions(session as unknown as Session);
  const answer = jest.fn();
  session.setPermissionRequestHandler.mock.calls[0]![0](null, 'media', answer);
  expect(answer).toHaveBeenCalledWith(false);
  expect(session.setPermissionCheckHandler.mock.calls[0]![0]()).toBe(false);
  expect(session.setDevicePermissionHandler.mock.calls[0]![0]()).toBe(false);
});

it('trusts only the main frame of the app window while it shows the app', () => {
  const contents = {} as WebContents;
  const frame = { parent: null, url: page.url };
  const isTrusted = (sender: unknown, senderFrame: unknown): boolean =>
    isAppFrame({ sender, senderFrame } as Parameters<typeof isAppFrame>[0], contents, page);
  expect(isTrusted(contents, frame)).toBe(true);
  expect(isTrusted({}, frame)).toBe(false);
  expect(isTrusted(contents, null)).toBe(false);
  expect(isTrusted(contents, { ...frame, parent: frame })).toBe(false);
  expect(isTrusted(contents, { ...frame, url: 'https://example.com' })).toBe(false);
});
