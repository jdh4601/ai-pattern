import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { createFileNotes, withDirections } from './file-notes';
import { createDxfFiles } from './dxf-files';
import type { ConfirmedSeam } from '../src/shared/pattern';
import { captureLog, createFakeDialogs, makeDirectory } from './testing';

const A = 'a'.repeat(64), B = 'b'.repeat(64);
const line = (pieceId: string) => ({ pieceId, start: 1, count: 4, of: 20, copies: 1 });
const SIDE: ConfirmedSeam = { kind: 'side', a: [line('Front_M')], b: [{ ...line('Back_M'), isReversed: true }] };
let log: ReturnType<typeof captureLog>;
beforeEach(() => { log = captureLog(); });
afterEach(() => log.mockRestore());

it('keeps the directions of one file under its hash and adds later answers to them', async () => {
  const directory = await makeDirectory();
  const notes = createFileNotes(directory);
  await Promise.all([notes.addDirections(A, { Front_M: 'down', Panel_M: 'up' }), notes.addDirections(A, { Panel_M: 'left' })]);
  const reopened = createFileNotes(directory);
  expect(await reopened.directions(A)).toEqual({ Front_M: 'down', Panel_M: 'left' });
  expect(await reopened.directions(B)).toEqual({});
  const file = path.join(directory, `${A}.json`);
  expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ version: 1, pieceUp: { Front_M: 'down', Panel_M: 'left' } });
  expect((await stat(file)).mode & 0o777).toBe(0o600);
});

it('hands everything known about a file on to its export, also entries of a later app', async () => {
  const directory = await makeDirectory();
  const notes = createFileNotes(directory);
  await writeFile(path.join(directory, `${A}.json`), JSON.stringify({ version: 1, pieceUp: { Front_M: 'down' }, relations: [{ id: 'r' }] }));
  await notes.addDirections(A, { Panel_M: 'up' });
  await notes.copy(A, B);
  expect(JSON.parse(await readFile(path.join(directory, `${B}.json`), 'utf8')))
    .toEqual({ version: 1, pieceUp: { Front_M: 'down', Panel_M: 'up' }, relations: [{ id: 'r' }] });
  await notes.copy('c'.repeat(64), 'd'.repeat(64));
  expect(await readdir(directory)).toHaveLength(2);
});

it.each(['{broken', '{"version":1,"pieceUp":{"Front_M":"sideways"}}'])('asks again when the notes are damaged, and keeps the damaged file: %s', async (damaged) => {
  const directory = await makeDirectory();
  const notes = createFileNotes(directory);
  await writeFile(path.join(directory, `${A}.json`), damaged);
  expect(await notes.directions(A)).toEqual({});
  await notes.addDirections(A, { Front_M: 'up' });
  expect(await notes.directions(A)).toEqual({ Front_M: 'up' });
  const backup = (await readdir(directory)).find((name) => name.endsWith('.damaged'))!;
  expect(await readFile(path.join(directory, backup), 'utf8')).toBe(damaged);
});

it('neither reads nor overwrites the notes of a newer app', async () => {
  const directory = await makeDirectory();
  const notes = createFileNotes(directory);
  const newer = JSON.stringify({ version: 2, pieceUp: { Front_M: { up: 'down' } } });
  await writeFile(path.join(directory, `${A}.json`), newer);
  expect(await notes.directions(A)).toEqual({});
  await expect(notes.addDirections(A, { Front_M: 'up' })).rejects.toThrow();
  expect(await readFile(path.join(directory, `${A}.json`), 'utf8')).toBe(newer);
});

it('refuses anything but a hash as the key', async () => {
  const notes = createFileNotes(await makeDirectory());
  await expect(notes.addDirections('../x', { Front_M: 'up' })).rejects.toThrow();
});

it('a confirmed direction comes back with the same file and with its export, but not with a file changed elsewhere', async () => {
  const folder = await makeDirectory();
  const file = (name: string) => path.join(folder, name);
  await writeFile(file('a.dxf'), 'ORIGINAL');
  const dialogs = createFakeDialogs();
  const api = withDirections(createDxfFiles(dialogs), createFileNotes(file('notes')));
  const open = async (name: string) => {
    dialogs.openFiles.mockResolvedValueOnce([file(name)]);
    const opened = await api.openDxf();
    if (!opened.ok) throw new Error(opened.error.message);
    return opened.value;
  };
  const first = await open('a.dxf');
  expect(first.pieceUp).toBeUndefined();
  await api.saveDirections(first.documentId, { Front_M: 'down' });
  dialogs.saveFile.mockResolvedValueOnce(file('b.dxf'));
  expect(await api.saveDxf(first.documentId, 'b.dxf', 'CHANGED')).toMatchObject({ ok: true });
  expect((await open('a.dxf')).pieceUp).toEqual({ Front_M: 'down' });
  expect((await open('b.dxf')).pieceUp).toEqual({ Front_M: 'down' });
  await writeFile(file('b.dxf'), 'CHANGED IN ANOTHER CAD');
  expect((await open('b.dxf')).pieceUp).toBeUndefined();
  await expect(api.saveDirections('unknown', { Front_M: 'down' })).rejects.toThrow();
});

it('confirmed seams are stored beside the directions, and the latest list is the whole answer', async () => {
  const directory = await makeDirectory(), notes = createFileNotes(directory);
  await notes.addDirections(A, { Front_M: 'down' });
  await notes.saveSeams(A, [SIDE]);
  expect(await createFileNotes(directory).seams(A)).toEqual([SIDE]);
  expect(await notes.directions(A)).toEqual({ Front_M: 'down' });
  await notes.saveSeams(A, []);
  expect(await notes.seams(A)).toEqual([]);
});

it.each([[{ ...SIDE, kind: 'pocket' }], [{ ...SIDE, b: [] }], [{ ...SIDE, a: [{ ...line('Front_M'), start: -1 }] }]])('refuses to store what is no seam: %j', async (seam) => {
  const notes = createFileNotes(await makeDirectory());
  await expect(notes.saveSeams(A, [seam as ConfirmedSeam])).rejects.toThrow();
  expect(await notes.seams(A)).toEqual([]);
});

it('a confirmed seam comes back with the same file and with its export', async () => {
  const folder = await makeDirectory(), file = (name: string) => path.join(folder, name);
  await writeFile(file('a.dxf'), 'ORIGINAL');
  const dialogs = createFakeDialogs(), api = withDirections(createDxfFiles(dialogs), createFileNotes(file('notes')));
  const open = async (name: string) => {
    dialogs.openFiles.mockResolvedValueOnce([file(name)]);
    const opened = await api.openDxf();
    if (!opened.ok) throw new Error(opened.error.message);
    return opened.value;
  };
  const first = await open('a.dxf');
  expect(first).not.toHaveProperty('seamPairs');
  await api.saveSeams(first.documentId, [SIDE]);
  dialogs.saveFile.mockResolvedValueOnce(file('b.dxf'));
  await api.saveDxf(first.documentId, 'b.dxf', 'CHANGED');
  expect((await open('a.dxf')).seamPairs).toEqual([SIDE]);
  expect((await open('b.dxf')).seamPairs).toEqual([SIDE]);
  await expect(api.saveSeams('unknown', [SIDE])).rejects.toThrow();
});
