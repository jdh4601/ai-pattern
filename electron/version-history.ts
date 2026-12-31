import { createHash, randomUUID } from 'node:crypto';
import { chmod, copyFile, mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

import type { Adjustment } from '../src/shared/pattern';
import { CALCULATION_VERSION, ORIGINAL_VERSION, type VersionRecord, type VersionScope } from '../src/shared/version-history';
import { writeFileAtomic } from './atomic-write';
import { errorCode, logFailure } from './log';

const MAX_BYTES = 2_000_000;
const MAX_VERSIONS = 10_000;
const fingerprintSchema = z.string().regex(/^[0-9a-f]{64}$/);
export const versionScope = z.object({ size: z.string().min(1).max(1000), units: z.enum(['mm', 'cm', 'inch']) }) satisfies z.ZodType<VersionScope>;

/** Use the same adjustment schema as AI requests, including any newly integrated adjustment kinds. */
export const makeVersionRecordSchema = (adjustment: z.ZodType<Adjustment>) => z.object({
  id: z.uuid(), parentId: z.union([z.literal(ORIGINAL_VERSION), z.uuid()]), createdAt: z.iso.datetime({ offset: true }),
  title: z.string().min(1).max(2000), adjustment, calculationVersion: z.union([z.literal(2), z.literal(CALCULATION_VERSION)]).optional(),
}) satisfies z.ZodType<VersionRecord>;

function ordered(records: readonly VersionRecord[]): boolean {
  const seen = new Set([ORIGINAL_VERSION]);
  for (const record of records) {
    if (seen.has(record.id) || !seen.has(record.parentId)) return false;
    seen.add(record.id);
  }
  return true;
}

export function createVersionStore(directory: string, schema: z.ZodType<VersionRecord>) {
  const recordsSchema = z.array(schema).max(MAX_VERSIONS).refine(ordered);
  const fileOf = (fingerprint: string, scope: VersionScope) => {
    const key = createHash('sha256').update(JSON.stringify([fingerprintSchema.parse(fingerprint), versionScope.parse(scope)])).digest('hex');
    return path.join(directory, `${key}.json`);
  };
  let lastSave: Promise<void> = Promise.resolve();

  const read = async (file: string): Promise<VersionRecord[]> => {
    try {
      const info = await stat(file);
      if (!info.isFile() || info.size > MAX_BYTES) throw new Error('Invalid history file size');
      return recordsSchema.parse(JSON.parse(await readFile(file, 'utf8')));
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return [];
      throw error;
    }
  };

  return {
    load: async (fingerprint: string, scope: VersionScope): Promise<readonly VersionRecord[]> => {
      try {
        await lastSave.catch(() => undefined);
        return await read(fileOf(fingerprint, scope));
      } catch (error) {
        logFailure('read version history', error);
        return [];
      }
    },
    append: async (fingerprint: string, scope: VersionScope, input: VersionRecord): Promise<void> => {
      const file = fileOf(fingerprint, scope);
      const record = schema.parse(input);
      const write = async () => {
        let existing: VersionRecord[];
        try {
          existing = await read(file);
        } catch (error) {
          // A new root branch can recover after corruption. Preserve the unreadable data first.
          if (record.parentId !== ORIGINAL_VERSION) throw error;
          const backup = `${file}.${randomUUID()}.damaged`;
          await copyFile(file, backup);
          await chmod(backup, 0o600);
          existing = [];
        }
        const duplicate = existing.find(v => v.id === record.id);
        if (duplicate) {
          if (JSON.stringify(duplicate) !== JSON.stringify(record)) throw new Error('Conflicting version id');
          return;
        }
        const next = recordsSchema.parse([...existing, record]);
        const bytes = Buffer.from(JSON.stringify(next));
        if (bytes.length > MAX_BYTES) throw new Error('수정 이력이 너무 커서 저장할 수 없습니다.');
        await mkdir(directory, { recursive: true, mode: 0o700 });
        await writeFileAtomic(file, bytes, { mode: 0o600 });
      };
      const current = lastSave.then(write, write);
      lastSave = current;
      await current;
    },
  };
}
