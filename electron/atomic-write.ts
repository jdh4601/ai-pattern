import { randomUUID } from 'node:crypto';
import { open, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';

export interface AtomicWriteOptions<T> {
  mode?: number;
  /** Runs just before the target is replaced. Any answer but null stops the write. */
  refuse?(): Promise<T | null>;
}

const writeAndCheck = async (file: string, data: Buffer, mode: number): Promise<void> => {
  const handle = await open(file, 'wx', mode);
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
  if (!data.equals(await readFile(file))) throw new Error('The written file differs from the data.');
};

/**
 * Writes to a temporary file in the same folder and renames it, so a failure never leaves a partial file.
 * Returns null once the target has been replaced, or the answer of `refuse`.
 */
export const writeFileAtomic = async <T = never>(
  target: string, data: Buffer, { mode = 0o644, refuse }: AtomicWriteOptions<T> = {},
): Promise<T | null> => {
  const temporary = path.join(path.dirname(target), `.ai-pattern-${randomUUID()}.tmp`);
  try {
    await writeAndCheck(temporary, data, mode);
    const refusal = await refuse?.() ?? null;
    if (refusal === null) await rename(temporary, target);
    else await rm(temporary, { force: true });
    return refusal;
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
};
