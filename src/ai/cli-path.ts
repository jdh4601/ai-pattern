import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import path from 'node:path';

/** An app started from Finder gets a short PATH, so the usual install folders are always included. */
export const searchDirectories = (env: NodeJS.ProcessEnv, home: string): readonly string[] => {
  const fromPath = (env.PATH ?? '').split(path.delimiter).filter((entry) => path.isAbsolute(entry));
  return [...new Set([
    ...fromPath,
    path.join(home, '.local/bin'),
    path.join(home, '.npm-global/bin'),
    path.join(home, '.bun/bin'),
    path.join(home, '.volta/bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ])];
};

const isExecutableFile = async (file: string): Promise<boolean> => {
  try {
    await access(file, constants.X_OK);
    return (await stat(file)).isFile();
  } catch {
    return false; // Missing or not permitted: either way this entry cannot be used.
  }
};

export const findExecutable = async (name: string, directories: readonly string[]): Promise<string | null> => {
  const candidates = directories.map((directory) => path.join(directory, name));
  const usable = await Promise.all(candidates.map(isExecutableFile));
  return candidates.find((_, index) => usable[index]) ?? null;
};

export const findCodex = (directories: readonly string[]): Promise<string | null> =>
  findExecutable('codex', directories);

export const findAgy = (directories: readonly string[]): Promise<string | null> =>
  findExecutable('agy', directories);
