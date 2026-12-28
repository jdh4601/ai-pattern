import type { BrowserWindow, Dialog } from 'electron';

import { createSystemDialogs } from './system-dialogs';

const window = {} as BrowserWindow;
const createDialog = () => ({
  showOpenDialog: jest.fn(async (..._args: unknown[]) => ({ canceled: false, filePaths: ['/a'] })),
  showSaveDialog: jest.fn(async (..._args: unknown[]) => ({ canceled: false, filePath: '/b' })),
  showMessageBox: jest.fn(async (..._args: unknown[]) => ({ response: 0, checkboxChecked: false })),
});

it('attaches the dialogs to the window and returns the choice', async () => {
  const dialog = createDialog();
  const dialogs = createSystemDialogs(dialog as unknown as Dialog, () => window);
  expect(await dialogs.openFiles({ title: 'x' })).toEqual(['/a']);
  expect(await dialogs.saveFile({})).toBe('/b');
  expect(await dialogs.confirm({ message: 'x', buttons: ['첨부', '취소'] })).toBe(true);
  expect(dialog.showOpenDialog).toHaveBeenCalledWith(window, { title: 'x' });
  expect(dialog.showMessageBox).toHaveBeenCalledWith(window, expect.objectContaining({ defaultId: 0, cancelId: 1 }));
});

it('uses methods that were replaced after it was created', async () => {
  const dialog = createDialog();
  const dialogs = createSystemDialogs(dialog as unknown as Dialog, () => null);
  dialog.showOpenDialog = jest.fn(async () => ({ canceled: false, filePaths: ['/replaced'] }));
  expect(await dialogs.openFiles({})).toEqual(['/replaced']);
  expect(dialog.showOpenDialog).toHaveBeenCalledWith({});
  expect(await dialogs.saveFile({ title: 's' })).toBe('/b');
  expect(dialog.showSaveDialog).toHaveBeenCalledWith({ title: 's' });
  expect(await dialogs.confirm({ message: 'm' })).toBe(true);
  expect(dialog.showMessageBox).toHaveBeenCalledWith(expect.objectContaining({ message: 'm' }));

  dialog.showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: '' });
  expect(await dialogs.saveFile({})).toBeNull();
});

it('reports cancellation', async () => {
  const dialog = createDialog();
  const dialogs = createSystemDialogs(dialog as unknown as Dialog, () => window);
  dialog.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
  dialog.showSaveDialog.mockResolvedValue({ canceled: true, filePath: '' });
  dialog.showMessageBox.mockResolvedValue({ response: 1, checkboxChecked: false });
  expect(await dialogs.openFiles({})).toEqual([]);
  expect(await dialogs.saveFile({})).toBeNull();
  expect(await dialogs.confirm({ message: 'x' })).toBe(false);
});

it('knows whether a dialog is open, also after one fails', async () => {
  const dialog = createDialog();
  const dialogs = createSystemDialogs(dialog as unknown as Dialog, () => window);
  dialog.showSaveDialog.mockRejectedValue(new Error('x'));
  const pending = dialogs.saveFile({});
  expect(dialogs.isOpen()).toBe(true);
  await expect(pending).rejects.toThrow();
  expect(dialogs.isOpen()).toBe(false);
});
