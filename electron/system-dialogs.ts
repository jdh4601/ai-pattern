import type { BrowserWindow, Dialog } from 'electron';

import type { Dialogs } from './dialogs';

export interface SystemDialogs extends Dialogs { isOpen(): boolean }

/** Looks up the methods of `dialog` on each call, so that end-to-end tests can replace them. */
export const createSystemDialogs = (dialog: Dialog, getWindow: () => BrowserWindow | null): SystemDialogs => {
  let openCount = 0;
  const track = async <T>(show: () => Promise<T>): Promise<T> => {
    openCount += 1;
    try {
      return await show();
    } finally {
      openCount -= 1;
    }
  };
  return {
    isOpen: () => openCount > 0,
    openFiles: async (options) => {
      const window = getWindow();
      const { canceled, filePaths } = await track(() =>
        (window ? dialog.showOpenDialog(window, options) : dialog.showOpenDialog(options)));
      return canceled ? [] : filePaths;
    },
    saveFile: async (options) => {
      const window = getWindow();
      const { canceled, filePath } = await track(() =>
        (window ? dialog.showSaveDialog(window, options) : dialog.showSaveDialog(options)));
      return canceled || filePath === '' ? null : filePath;
    },
    confirm: async (input) => {
      const window = getWindow();
      const options = { defaultId: 0, cancelId: 1, ...input };
      const { response } = await track(() =>
        (window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options)));
      return response === 0;
    },
  };
};
