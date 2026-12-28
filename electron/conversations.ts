import { mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import type { ConversationRecord, ConversationSummary } from '../src/shared/desktop';
import { writeFileAtomic } from './atomic-write';
import { errorCode, logFailure } from './log';

export const conversationId = z.uuid();
export const conversationRecord = z.object({
  id: conversationId,
  title: z.string(),
  updatedAt: z.iso.datetime({ offset: true }),
  state: z.unknown(),
});

export interface ConversationStore {
  list(): Promise<readonly ConversationSummary[]>;
  load(id: string): Promise<ConversationRecord | null>;
  /** Rejects when the record cannot be written. */
  save(record: ConversationRecord): Promise<void>;
}

export const createConversationStore = (directory: string): ConversationStore => {
  const fileOf = (id: string): string => path.join(directory, `${id}.json`);
  let lastSave: Promise<void> = Promise.resolve();

  /** null for a damaged file, so that the others can still be listed. */
  const readRecord = async (id: string): Promise<ConversationRecord | null> => {
    try {
      const record = conversationRecord.parse(JSON.parse(await readFile(fileOf(id), 'utf8')));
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
      const records = await Promise.all((await listIds()).map(readRecord));
      return records
        .flatMap((record) => (record ? [{ id: record.id, title: record.title, updatedAt: record.updatedAt }] : []))
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    },
    load: async (id) => (conversationId.safeParse(id).success ? readRecord(id) : null),
    save: async (input) => {
      const record = conversationRecord.parse(input);
      const write = async (): Promise<void> => {
        await mkdir(directory, { recursive: true, mode: 0o700 });
        await writeFileAtomic(fileOf(record.id), Buffer.from(JSON.stringify(record)), { mode: 0o600 });
      };
      // One at a time and in order, whether or not the previous save worked.
      const current = lastSave.then(write, write);
      lastSave = current;
      await current;
    },
  };
};
