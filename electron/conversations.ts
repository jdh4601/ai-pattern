import { mkdir, readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import type { ConversationRecord, ConversationSummary } from '../src/shared/desktop';
import { writeFileAtomic } from './atomic-write';
import { errorCode, logFailure } from './log';

export const MAX_CONVERSATION_BYTES = 10_000_000;
const MAX_CONCURRENT_READS = 16;

export const conversationId = z.uuid();
export const conversationRecord = z.object({
  id: conversationId,
  title: z.string().max(1000),
  updatedAt: z.iso.datetime({ offset: true }),
  state: z.unknown(),
});

async function mapWithLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export interface ConversationStore {
  list(): Promise<readonly ConversationSummary[]>;
  load(id: string): Promise<ConversationRecord | null>;
  /** Rejects when the record cannot be written. */
  save(record: ConversationRecord): Promise<void>;
}

export const createConversationStore = (directory: string): ConversationStore => {
  const fileOf = (id: string): string => path.join(directory, `${id}.json`);
  let lastSave: Promise<void> = Promise.resolve();

  /** null for a damaged or oversized file, so that the others can still be listed. */
  const readRecord = async (id: string): Promise<ConversationRecord | null> => {
    try {
      const file = fileOf(id);
      const info = await stat(file);
      if (!info.isFile() || info.size > MAX_CONVERSATION_BYTES) return null;
      const record = conversationRecord.parse(JSON.parse(await readFile(file, 'utf8')));
      return record.id === id ? { ...record, state: record.state } : null;
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') logFailure('read conversation', error);
      return null;
    }
  };

  const listIds = async (): Promise<string[]> => {
    try {
      return (await readdir(directory))
        .filter((name) => name.endsWith('.json'))
        .map((name) => name.slice(0, -'.json'.length))
        .filter((id) => conversationId.safeParse(id).success);
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') logFailure('list conversations', error);
      return [];
    }
  };

  return {
    list: async () => {
      const records = await mapWithLimit(await listIds(), MAX_CONCURRENT_READS, readRecord);
      return records
        .flatMap((record) => (record ? [{ id: record.id, title: record.title, updatedAt: record.updatedAt }] : []))
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    },
    load: async (id) => (conversationId.safeParse(id).success ? readRecord(id) : null),
    save: async (input) => {
      const record = conversationRecord.parse(input);
      const data = Buffer.from(JSON.stringify(record));
      if (data.length > MAX_CONVERSATION_BYTES) throw new Error('대화 기록이 너무 커서 저장할 수 없습니다.');
      const write = async (): Promise<void> => {
        await mkdir(directory, { recursive: true, mode: 0o700 });
        await writeFileAtomic(fileOf(record.id), data, { mode: 0o600 });
      };
      // One at a time and in order, whether or not the previous save worked.
      const current = lastSave.then(write, write);
      lastSave = current;
      await current;
    },
  };
};
