import { promises as fs } from 'node:fs';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { createApiKeyStore } from './api-key';
import type { Encryption } from './api-key';
import { captureLog, makeDirectory } from './testing';

let log: ReturnType<typeof captureLog>;
beforeEach(() => { log = captureLog(); });
afterEach(() => log.mockRestore());

const KEY = `sk-ant-api03-${'a'.repeat(40)}`;
const reversing: Encryption = {
  isAvailable: async () => true,
  encrypt: async (text) => Buffer.from([...text].reverse().join('')),
  decrypt: async (data) => [...data.toString()].reverse().join(''),
};
const setUp = async (encryption: Partial<Encryption> = {}) => {
  const directory = path.join(await makeDirectory(), 'userData');
  return { directory, store: createApiKeyStore({ directory, encryption: { ...reversing, ...encryption } }) };
};

it('has no key at first', async () => {
  const { store } = await setUp();
  expect(await store.has()).toBe(false);
  expect(await store.read()).toEqual({ ok: true, value: null });
});

it('stores the key encrypted and readable only by the user', async () => {
  const { store, directory } = await setUp();
  expect(await store.save(` ${KEY}\n`)).toEqual({ ok: true, value: undefined });
  expect(await store.has()).toBe(true);
  expect(await store.read()).toEqual({ ok: true, value: KEY });
  const [name, ...others] = await readdir(directory);
  expect(others).toEqual([]);
  const file = path.join(directory, name!);
  expect((await stat(file)).mode & 0o777).toBe(0o600);
  expect(await readFile(file, 'utf8')).not.toContain('sk-ant');
});

it.each(['', 'hello', 'sk-ant-', `${KEY} ${KEY}`, 'sk-proj-aaaaaaaaaaaaaaaaaaaaaaaa'])('rejects "%s" by its form', async (key) => {
  const { store } = await setUp();
  const result = await store.save(key);
  expect(result).toMatchObject({ error: { code: 'invalid-key' } });
  expect(await store.has()).toBe(false);
});

it('does not store the key when encryption is unavailable or fails', async () => {
  const unavailable = await setUp({ isAvailable: async () => false });
  expect(await unavailable.store.save(KEY)).toMatchObject({ error: { message: expect.stringContaining('저장하지 않았습니다') } });
  expect(await unavailable.store.has()).toBe(false);

  const failing = await setUp({ encrypt: async () => { throw new Error(KEY); } });
  const result = await failing.store.save(KEY);
  expect(result.ok).toBe(false);
  expect(JSON.stringify(result)).not.toContain(KEY);
  expect(JSON.stringify(log.mock.calls)).not.toContain(KEY);
});

it('reports a stored key that can no longer be decrypted', async () => {
  const { store, directory } = await setUp({ decrypt: async () => { throw new Error('keychain'); } });
  await mkdir(directory, { recursive: true });
  await store.save(KEY);
  expect(await store.read()).toMatchObject({ error: { code: 'missing-key', message: expect.stringContaining('다시 등록') } });
});

it('clears the key, also when there is none', async () => {
  const { store, directory } = await setUp();
  await store.save(KEY);
  await writeFile(path.join(directory, 'other.txt'), 'keep');
  await store.clear();
  await store.clear();
  expect(await store.has()).toBe(false);
  expect(await readdir(directory)).toEqual(['other.txt']);
});

it('enforces the exact 20-character suffix boundary and reports clear failures', async () => {
  const { store } = await setUp();
  expect((await store.save(`sk-ant-${'a'.repeat(19)}`)).ok).toBe(false);
  expect((await store.save(`sk-ant-${'a'.repeat(19)}!`)).ok).toBe(false);
  expect((await store.save(`sk-ant-${'a'.repeat(20)}`)).ok).toBe(true);

  const rmSpy = jest.spyOn(fs, 'rm').mockRejectedValueOnce(new Error('EACCES'));
  try {
    expect(await store.clear()).toMatchObject({ ok: false, error: { code: 'missing-key', message: expect.stringContaining('삭제하지 못했습니다') } });
  } finally {
    rmSpy.mockRestore();
  }
});
