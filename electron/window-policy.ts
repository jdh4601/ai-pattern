import type { IpcMainEvent, IpcMainInvokeEvent, Session, WebContents } from 'electron';

import type { AppPage } from './app-page';

/** The window shows one page. Links, redirects and files dropped on the window must not replace it. */
export const keepOnPage = (contents: WebContents, page: AppPage): void => {
  const stopUnlessApp = (event: { preventDefault(): void; url: string }): void => {
    if (!page.isAppUrl(event.url)) event.preventDefault();
  };
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', stopUnlessApp);
  contents.on('will-frame-navigate', stopUnlessApp);
  contents.on('will-redirect', stopUnlessApp);
  contents.on('will-attach-webview', (event) => event.preventDefault());
};

export const denyPermissions = (session: Session): void => {
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
  session.setDevicePermissionHandler(() => false);
};

/** Whether a message came from the app's own page and not from a frame inside it or from another page. */
export const isAppFrame = (
  { sender, senderFrame }: Pick<IpcMainEvent | IpcMainInvokeEvent, 'sender' | 'senderFrame'>, contents: WebContents | undefined, page: AppPage,
): boolean => sender === contents && senderFrame !== null && senderFrame.parent === null && page.isAppUrl(senderFrame.url);
