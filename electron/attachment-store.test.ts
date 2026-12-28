import { mkdir, rename, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { createAttachmentStore } from './attachment-store';
import { captureLog, createFakeDialogs, makeDirectory, pngBytes } from './testing';

let log: ReturnType<typeof captureLog>;
beforeEach(() => { log = captureLog(); });
afterEach(() => log.mockRestore());

const setUp = async (files: Readonly<Record<string, Buffer | string>> = {}) => {
  const directory = await makeDirectory();
  await Promise.all(Object.entries(files).map(([name, data]) => writeFile(path.join(directory, name), data)));
  const dialogs = createFakeDialogs();
  const createThumbnail = jest.fn(async (): Promise<string | undefined> => 'data:image/png;base64,AA==');
  const store = createAttachmentStore({ dialogs, createThumbnail });
  const pick = (...names: string[]) => {
    dialogs.openFiles.mockResolvedValue(names.map((name) => path.join(directory, name)));
    return store.pick('files');
  };
  const pickFolder = () => {
    dialogs.openFiles.mockResolvedValue([directory]);
    return store.pick('folder');
  };
  return { directory, dialogs, createThumbnail, store, pick, pickFolder };
};
const PDF = '%PDF-1.7';

describe('files', () => {
  it('returns what the window needs, without a path', async () => {
    const { pick, directory, dialogs } = await setUp({ 'photo.png': pngBytes(10, 10), 'memo.txt': '메모' });
    const picked = await pick('photo.png', 'memo.txt');
    expect(picked).toEqual({ ok: true, value: [
      { id: expect.any(String), name: 'photo.png', kind: 'image', bytes: 64, thumbnail: 'data:image/png;base64,AA==' },
      { id: expect.any(String), name: 'memo.txt', kind: 'text', bytes: 6 },
    ] });
    expect(JSON.stringify(picked)).not.toContain(directory);
    expect(dialogs.confirm).not.toHaveBeenCalled();
  });

  it('attaches an image even when no thumbnail can be made', async () => {
    const { pick, createThumbnail } = await setUp({ 'photo.png': pngBytes(10, 10) });
    createThumbnail.mockRejectedValue(new Error('no preview'));
    const picked = await pick('photo.png');
    expect(picked).toMatchObject({ ok: true, value: [{ name: 'photo.png' }] });
    expect(picked).not.toHaveProperty('value.0.thumbnail');
  });

  it('reports cancellation', async () => {
    const { store } = await setUp();
    expect(await store.pick('files')).toMatchObject({ error: { code: 'cancelled' } });
  });

  it('gives the reason when no file can be used', async () => {
    const { pick } = await setUp({ 'big.png': pngBytes(10, 10, 8_000_000) });
    expect(await pick('big.png')).toMatchObject({
      error: { code: 'unsupported', message: expect.stringMatching(/big\.png.*7\.5MB/) },
    });
  });

  it('asks before attaching only part of the selection', async () => {
    const { pick, dialogs } = await setUp({ 'big.png': pngBytes(10, 10, 8_000_000), 'memo.txt': '메모' });
    expect(await pick('big.png', 'memo.txt')).toMatchObject({ error: { code: 'cancelled' } });
    expect(dialogs.confirm.mock.calls[0]![0].detail).toMatch(/memo\.txt[^]*big\.png.*7\.5MB/);
    dialogs.confirm.mockResolvedValue(true);
    expect(await pick('big.png', 'memo.txt')).toMatchObject({ ok: true, value: [{ name: 'memo.txt' }] });
  });

  it('checks that the files fit in one request together, when picking and when sending', async () => {
    const big = Buffer.concat([Buffer.from(PDF), Buffer.alloc(50_000_000)]);
    const { pick, dialogs, store } = await setUp({ 'a.pdf': big, 'b.pdf': big });
    dialogs.confirm.mockResolvedValue(true);
    expect(await pick('a.pdf', 'b.pdf')).toMatchObject({ ok: true, value: [{ name: 'a.pdf' }] });
    expect(dialogs.confirm.mock.calls[0]![0].detail).toMatch(/b\.pdf.*90MB/);

    const picked = [await pick('a.pdf'), await pick('b.pdf')];
    const ids = picked.flatMap((result) => (result.ok ? result.value.map(({ id }) => id) : []));
    expect(store.checkTotal(ids.slice(0, 1)).ok).toBe(true);
    expect(store.checkTotal(ids)).toMatchObject({ error: { message: expect.stringContaining('90MB') } });
  });
});

describe('folder', () => {
  it('lists supported files and attaches them after confirmation', async () => {
    const { pickFolder, dialogs, directory } = await setUp({
      'b.txt': '메모', 'a.pdf': PDF, '.hidden.txt': '숨김', 'movie.mov': 'x',
    });
    await mkdir(path.join(directory, 'folder.pdf'));
    await symlink(path.join(directory, 'b.txt'), path.join(directory, 'link.txt'));
    dialogs.confirm.mockResolvedValue(true);
    expect(await pickFolder()).toMatchObject({ ok: true, value: [{ name: 'a.pdf' }, { name: 'b.txt' }] });
    const { detail } = dialogs.confirm.mock.calls[0]![0];
    expect(detail).toMatch(/a\.pdf\n.*b\.txt/);
    for (const name of ['hidden', 'link', 'folder', 'movie']) expect(detail).not.toContain(name);
  });

  it('attaches nothing without confirmation', async () => {
    const { pickFolder } = await setUp({ 'a.pdf': PDF });
    expect(await pickFolder()).toMatchObject({ error: { code: 'cancelled' } });
  });

  it('says so when the folder has nothing to attach', async () => {
    const { pickFolder } = await setUp({ 'movie.mov': 'x' });
    expect(await pickFolder()).toMatchObject({ error: { code: 'unsupported' } });
  });
});

describe('reading for the AI', () => {
  const idOf = (picked: Awaited<ReturnType<Awaited<ReturnType<typeof setUp>>['pick']>>): string => {
    if (!picked.ok) throw new Error(picked.error.code);
    return picked.value[0]!.id;
  };

  it('reads the file again each time, so the id works for later requests', async () => {
    const { pick, store } = await setUp({ 'memo.txt': '메모' });
    const id = idOf(await pick('memo.txt'));
    for (let request = 0; request < 2; request += 1) {
      expect(await store.read(id)).toEqual({ ok: true, value: { kind: 'text', name: 'memo.txt', text: '메모' } });
    }
  });

  const ATTACHED_AT = new Date('2026-01-01T00:00:00Z');
  it.each<[string, (file: string) => Promise<void>]>([
    ['has a different size', async (file) => {
      await writeFile(file, '다른 메모');
      await utimes(file, ATTACHED_AT, ATTACHED_AT);
    }],
    ['was modified later', (file) => utimes(file, ATTACHED_AT, new Date(ATTACHED_AT.getTime() + 1))],
    ['was replaced by another file', async (file) => {
      await writeFile(`${file}.new`, '메무');
      await utimes(`${file}.new`, ATTACHED_AT, ATTACHED_AT);
      await rename(`${file}.new`, file);
    }],
    ['is now empty', (file) => writeFile(file, '')],
  ])('does not send a file that %s', async (_name, change) => {
    const { pick, store, directory } = await setUp({ 'memo.txt': '메모' });
    const file = path.join(directory, 'memo.txt');
    await utimes(file, ATTACHED_AT, ATTACHED_AT);
    const id = idOf(await pick('memo.txt'));
    expect((await store.read(id)).ok).toBe(true);
    await change(file);
    expect(await store.read(id)).toEqual({
      ok: false, error: { message: 'memo.txt: 첨부한 뒤 파일이 바뀌었습니다. 다시 첨부해 주세요.' },
    });
  });

  it('names a file that has disappeared, without its path', async () => {
    const { pick, store, directory } = await setUp({ 'memo.txt': '메모' });
    const id = idOf(await pick('memo.txt'));
    await rm(path.join(directory, 'memo.txt'));
    const result = await store.read(id);
    expect(result).toMatchObject({ error: { message: expect.stringContaining('memo.txt') } });
    expect(JSON.stringify(result)).not.toContain(directory);
  });

  it('forgets a removed draft attachment but keeps one that was already sent', async () => {
    const { pick, store } = await setUp({ 'memo.txt': '메모' });
    const draft = idOf(await pick('memo.txt'));
    store.remove(draft);
    expect((await store.read(draft)).ok).toBe(false);
    const sent = idOf(await pick('memo.txt'));
    await store.read(sent);
    store.remove(sent);
    expect((await store.read(sent)).ok).toBe(true);
  });

  it('does not mark an attachment as sent when reading fails, so removing it still works', async () => {
    const { pick, store, directory } = await setUp({ 'memo.txt': '메모' });
    const id = idOf(await pick('memo.txt'));
    await rm(path.join(directory, 'memo.txt'));
    expect((await store.read(id)).ok).toBe(false);

    // Restoring the file after removal must not resurrect the entry because remove() deleted it.
    store.remove(id);
    await writeFile(path.join(directory, 'memo.txt'), '메모');
    expect(await store.read(id)).toEqual({
      ok: false, error: { message: '첨부한 파일을 찾지 못했습니다. 다시 첨부해 주세요.' },
    });
  });

  it('normalizes NFD names to NFC, truncates folder listings over 20 files, and handles unreadable folders', async () => {
    const nfd = '앞목.txt'.normalize('NFD');
    const files: Record<string, string> = { [nfd]: '메모' };
    for (let i = 1; i <= 24; i += 1) files[`file-${i}.txt`] = `memo ${i}`;
    const { pickFolder, dialogs, store } = await setUp(files);
    dialogs.confirm.mockResolvedValue(true);
    const picked = await pickFolder();
    expect(picked.ok).toBe(true);
    if (picked.ok) {
      expect(picked.value.some(({ name }) => name === '앞목.txt'.normalize('NFC'))).toBe(true);
    }
    expect(dialogs.confirm.mock.calls[0]![0].detail).toContain('외 5개');

    dialogs.openFiles.mockResolvedValue(['/nonexistent-folder-xyz-123']);
    expect(await store.pick('folder')).toMatchObject({ ok: false, error: { code: 'unreadable' } });
  });

  it('checks exact 90MB combined total boundary while ignoring unknown ids and DXF bytes', async () => {
    const { pick, store, dialogs } = await setUp({
      'a.pdf': Buffer.concat([Buffer.from(PDF), Buffer.alloc(45_000_000 - PDF.length)]),
      'b.pdf': Buffer.concat([Buffer.from(PDF), Buffer.alloc(45_000_000 - PDF.length)]),
      'extra.txt': 'x',
    });
    dialogs.confirm.mockResolvedValue(true);
    const a = idOf(await pick('a.pdf'));
    const b = idOf(await pick('b.pdf'));
    const extra = idOf(await pick('extra.txt'));
    expect(store.checkTotal([a, b, 'unknown-id']).ok).toBe(true);
    expect(store.checkTotal([a, b, extra]).ok).toBe(false);
  });
});

describe('dropped files', () => {
  it('are attached at once, without a dialog', async () => {
    const { store, directory, dialogs } = await setUp({ 'photo.png': pngBytes(10, 10), 'order.pdf': PDF });
    const dropped = await store.drop(['photo.png', 'order.pdf'].map((name) => path.join(directory, name)));
    expect(dropped).toMatchObject({ ok: true, value: [{ name: 'photo.png', kind: 'image' }, { name: 'order.pdf', kind: 'pdf' }] });
    expect(dialogs.confirm).not.toHaveBeenCalled();
  });

  it('ask first when a folder brings in files that were not dropped one by one', async () => {
    const { store, directory, dialogs } = await setUp({ 'photo.png': pngBytes(10, 10), 'memo.txt': '메모' });
    dialogs.confirm.mockResolvedValue(true);
    expect(await store.drop([directory])).toMatchObject({ ok: true, value: [{ name: 'memo.txt' }, { name: 'photo.png' }] });
    expect(dialogs.confirm).toHaveBeenCalledTimes(1);
  });

  it('are refused with a reason when nothing can be used', async () => {
    const { store, directory } = await setUp({ 'sheet.xlsx': 'x' });
    expect(await store.drop([path.join(directory, 'sheet.xlsx')])).toMatchObject({ error: { code: 'unsupported', message: expect.stringContaining('sheet.xlsx') } });
    expect(await store.drop([path.join(directory, 'gone.png')])).toMatchObject({ error: { code: 'unsupported', message: expect.stringContaining('gone.png') } });
  });

  it('give the reason of an empty folder', async () => {
    const { store, directory } = await setUp();
    expect(await store.drop([directory])).toMatchObject({ error: { code: 'unsupported', message: expect.stringContaining('폴더') } });
  });
});
