import { randomUUID } from 'node:crypto';
import { open, rename, rm } from 'node:fs/promises';
import path from 'node:path';

/** Writes to a temporary file in the same folder and renames it, so a failure never leaves a partial file. */
export const writeFileAtomic = async (target: string, data: Buffer, mode = 0o644): Promise<void> => {
  const temporary = path.join(path.dirname(target), `.ai-pattern-${randomUUID()}.tmp`);
  try {
    const file = await open(temporary, 'wx', mode);
    try {
      await file.writeFile(data);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, target);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
};
