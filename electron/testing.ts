/** Test helpers for the main-process modules. Electron itself is never loaded. */
import { mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { Dialogs } from './dialogs';

export const makeDirectory = async (): Promise<string> =>
  realpath(await mkdtemp(path.join(tmpdir(), 'ai-pattern-test-')));

export interface FakeDialogs extends Dialogs {
  openFiles: jest.MockedFunction<Dialogs['openFiles']>;
  saveFile: jest.MockedFunction<Dialogs['saveFile']>;
  confirm: jest.MockedFunction<Dialogs['confirm']>;
}
/** Every dialog is cancelled unless a test says otherwise. */
export const createFakeDialogs = (): FakeDialogs => ({
  openFiles: jest.fn<ReturnType<Dialogs['openFiles']>, Parameters<Dialogs['openFiles']>>(async () => []),
  saveFile: jest.fn<ReturnType<Dialogs['saveFile']>, Parameters<Dialogs['saveFile']>>(async () => null),
  confirm: jest.fn<ReturnType<Dialogs['confirm']>, Parameters<Dialogs['confirm']>>(async () => false),
});

/** Keeps expected failures out of the test output and returns what was logged. */
export const captureLog = (): jest.SpyInstance<void, unknown[]> =>
  jest.spyOn(console, 'error').mockImplementation(() => undefined);

export const pngBytes = (width: number, height: number, length = 64): Buffer => {
  const data = Buffer.alloc(Math.max(length, 33));
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(data);
  data.writeUInt32BE(13, 8);
  data.write('IHDR', 12, 'latin1');
  data.writeUInt32BE(width, 16);
  data.writeUInt32BE(height, 20);
  return data;
};
