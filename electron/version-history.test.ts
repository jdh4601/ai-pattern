import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createVersionStore } from './version-history';
import { versionRecord } from './ipc-schemas';
import { captureLog, createFakeDialogs, makeDirectory } from './testing';
import { createDxfFiles } from './dxf-files';
import type { VersionRecord } from '../src/shared/version-history';

const HASH = createHash('sha256').update('original').digest('hex');
const scope = { size: 'M', units: 'mm' } as const;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const record = (n: number, parentId = 'original'): VersionRecord => ({ id: id(n), parentId,
  createdAt: '2026-12-28T01:00:00.000Z', title: `기장 ${n}`, adjustment: { kind: 'change-length', mm: -10, pieceNames: ['몸판'] } });

let log: ReturnType<typeof captureLog>;
beforeEach(() => { log = captureLog(); });
afterEach(() => log.mockRestore());

it('stores only validated version metadata and keeps both branches in append order', async () => {
  const directory = await makeDirectory();
  const store = createVersionStore(directory, versionRecord);
  await Promise.all([store.append(HASH, scope, record(1)), store.append(HASH, scope, record(2, id(1))), store.append(HASH, scope, record(3, id(1)))]);
  const reopened = createVersionStore(directory, versionRecord);
  expect(await reopened.load(HASH, scope)).toEqual([record(1), record(2, id(1)), record(3, id(1))]);
  const [name] = await readdir(directory);
  const file = path.join(directory, name!);
  expect((await stat(file)).mode & 0o777).toBe(0o600);
  const saved = JSON.parse(await readFile(file, 'utf8'));
  expect(saved).toEqual([record(1), record(2, id(1)), record(3, id(1))]);
  expect(await reopened.load(HASH, { size: 'L', units: 'mm' })).toEqual([]);
  expect(await reopened.load(HASH, { size: 'M', units: 'inch' })).toEqual([]);
  expect(await reopened.load(HASH, { size: 'M', units: 'cm' })).toEqual([]);
  expect(await reopened.load('b'.repeat(64), scope)).toEqual([]);
});

it('ignores corrupt data when opening and rejects duplicate conflicts or missing parents without erasing history', async () => {
  const directory = await makeDirectory();
  const store = createVersionStore(directory, versionRecord);
  await store.append(HASH, scope, record(1));
  await expect(store.append(HASH, scope, record(2, id(99)))).rejects.toThrow();
  await store.append(HASH, scope, record(1));
  await expect(store.append(HASH, scope, { ...record(1), title: '다름' })).rejects.toThrow();
  expect(await store.load(HASH, scope)).toEqual([record(1)]);
  const file = path.join(directory, (await readdir(directory))[0]!);
  await writeFile(file, '{broken');
  expect(await store.load(HASH, scope)).toEqual([]);
  await store.append(HASH, scope, record(3));
  expect(await store.load(HASH, scope)).toEqual([record(3)]);
  const backup = (await readdir(directory)).find(name => name.endsWith('.damaged'));
  expect(backup).toBeDefined();
  expect(await readFile(path.join(directory, backup!), 'utf8')).toBe('{broken');
});

it('uses the exact original bytes for identity even across different file names', async () => {
  const directory = await makeDirectory();
  const bytes = Buffer.from([0, 128, 255, 65]);
  const a = path.join(directory, 'a.dxf'), b = path.join(directory, 'b.dxf');
  await writeFile(a, bytes); await writeFile(b, bytes);
  const dialog = createFakeDialogs();
  const files = createDxfFiles(dialog);
  dialog.openFiles.mockResolvedValueOnce([a]).mockResolvedValueOnce([b]);
  const first = await files.openDxf(), second = await files.openDxf();
  if (!first.ok || !second.ok) throw new Error('open');
  const hash = createHash('sha256').update(bytes).digest('hex');
  expect(files.originalFingerprint(first.value.documentId)).toBe(hash);
  expect(files.originalFingerprint(second.value.documentId)).toBe(hash);
  expect(files.originalFingerprint('unknown')).toBeUndefined();
});
