import { promises as fs } from 'node:fs';
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { ConversationRecord } from '../src/shared/desktop';
import { createConversationStore, MAX_CONVERSATION_BYTES } from './conversations';
import { captureLog, makeDirectory } from './testing';

let log: ReturnType<typeof captureLog>;
beforeEach(() => { log = captureLog(); });
afterEach(() => log.mockRestore());

const idOf = (n: number): string => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const record = (n: number, updatedAt: string, state: unknown = { n }): ConversationRecord =>
  ({ id: idOf(n), title: `대화 ${n}`, updatedAt, state });
const setUp = async () => {
  const directory = path.join(await makeDirectory(), 'conversations');
  return { directory, store: createConversationStore(directory) };
};

it('is empty at first', async () => {
  const { store } = await setUp();
  expect(await store.list()).toEqual([]);
  expect(await store.load(idOf(1))).toBeNull();
});

it('saves, loads and lists conversations with the newest first', async () => {
  const { store } = await setUp();
  await store.save(record(1, '2026-12-28T01:00:00.000Z'));
  await store.save(record(2, '2026-12-28T03:00:00.000Z'));
  await store.save(record(3, '2026-12-28T02:00:00.000Z'));
  expect((await store.list()).map(({ title }) => title)).toEqual(['대화 2', '대화 3', '대화 1']);
  expect(await store.load(idOf(1))).toEqual(record(1, '2026-12-28T01:00:00.000Z'));
  expect((await store.list())[0]).not.toHaveProperty('state');
});

it('keeps the last of several saves made at once', async () => {
  const { store, directory } = await setUp();
  await Promise.all(Array.from({ length: 20 }, (_, n) => store.save(record(1, '2026-12-28T01:00:00.000Z', n))));
  expect((await store.load(idOf(1)))?.state).toBe(19);
  expect(await readdir(directory)).toEqual([`${idOf(1)}.json`]);
});

it('still lists the others when files are damaged', async () => {
  const { store, directory } = await setUp();
  await store.save(record(1, '2026-12-28T01:00:00.000Z'));
  await writeFile(path.join(directory, `${idOf(2)}.json`), '{"id": ');
  await writeFile(path.join(directory, `${idOf(3)}.json`), JSON.stringify({ ...record(3, 'yesterday') }));
  await writeFile(path.join(directory, `${idOf(4)}.json`), JSON.stringify(record(1, '2026-12-28T09:00:00.000Z')));
  await writeFile(path.join(directory, 'notes.json'), JSON.stringify(record(5, '2026-12-28T09:00:00.000Z')));
  await mkdir(path.join(directory, `${idOf(6)}.json`));
  expect((await store.list()).map(({ id }) => id)).toEqual([idOf(1)]);
  expect(await store.load(idOf(2))).toBeNull();
});

it('accepts only UUIDs as ids', async () => {
  const { store, directory } = await setUp();
  await store.save(record(1, '2026-12-28T01:00:00.000Z'));
  await writeFile(path.join(directory, '..', 'secret.json'), JSON.stringify(record(1, '2026-12-28T01:00:00.000Z')));
  expect(await store.load('../secret')).toBeNull();
  await expect(store.save({ ...record(1, '2026-12-28T01:00:00.000Z'), id: '../secret' })).rejects.toThrow();
});

it('rejects when saving fails, and can save again afterwards', async () => {
  const { store, directory } = await setUp();
  await writeFile(directory, 'in the way');
  await expect(store.save(record(1, '2026-12-28T01:00:00.000Z'))).rejects.toThrow();
  const other = await setUp();
  await mkdir(path.join(other.directory, `${idOf(1)}.json`), { recursive: true });
  await expect(other.store.save(record(1, '2026-12-28T01:00:00.000Z'))).rejects.toThrow();
  await other.store.save(record(2, '2026-12-28T01:00:00.000Z'));
  expect(await other.store.list()).toHaveLength(1);
});

it('is readable only by the user', async () => {
  const { store, directory } = await setUp();
  await store.save(record(1, '2026-12-28T01:00:00.000Z'));
  expect((await stat(path.join(directory, `${idOf(1)}.json`))).mode & 0o777).toBe(0o600);
});

it('skips oversized conversation files when listing or loading and rejects saving oversized records', async () => {
  const { store, directory } = await setUp();
  await store.save(record(1, '2026-12-28T01:00:00.000Z'));
  const bigFile = path.join(directory, `${idOf(2)}.json`);
  await writeFile(bigFile, JSON.stringify(record(2, '2026-12-28T02:00:00.000Z', 'x'.repeat(MAX_CONVERSATION_BYTES))));

  expect((await store.list()).map(({ id }) => id)).toEqual([idOf(1)]);
  expect(await store.load(idOf(2))).toBeNull();
  await expect(store.save(record(3, '2026-12-28T03:00:00.000Z', 'x'.repeat(MAX_CONVERSATION_BYTES)))).rejects.toThrow();
});

it('bounds concurrent file reads when listing many conversations', async () => {
  const { store } = await setUp();
  const total = 40;
  for (let i = 0; i < total; i += 1) {
    const id = `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`;
    await store.save({ id, title: `대화 ${i}`, updatedAt: `2026-12-28T00:${String(i).padStart(2, '0')}:00.000Z`, state: { i } });
  }
  let active = 0;
  let peak = 0;
  const realReadFile = fs.readFile;
  const spy = jest.spyOn(fs, 'readFile').mockImplementation(async (...args) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 2));
    try {
      return await realReadFile(...args);
    } finally {
      active -= 1;
    }
  });
  try {
    const listed = await store.list();
    expect(listed).toHaveLength(total);
    expect(peak).toBeLessThanOrEqual(16);
  } finally {
    spy.mockRestore();
  }
});

it('sorts timestamps across mixed timezone offsets accurately', async () => {
  const { store } = await setUp();
  await store.save(record(1, '2026-12-28T08:00:00+09:00')); // 2026-12-27T23:00:00Z
  await store.save(record(2, '2026-12-28T01:00:00.000Z')); // 2026-12-28T01:00:00Z (newest)
  await store.save(record(3, '2026-12-28T09:30:00+09:00')); // 2026-12-28T00:30:00Z
  expect((await store.list()).map(({ id }) => id)).toEqual([idOf(2), idOf(3), idOf(1)]);
});
