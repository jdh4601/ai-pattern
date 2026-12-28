import { chmod, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { findAgy, findCodex, searchDirectories } from './cli-path';

const makeDirectory = () => mkdtemp(path.join(tmpdir(), 'cli-path-'));
const addBinary = async (directory: string, name: string, mode = 0o755): Promise<string> => {
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, name);
  await writeFile(file, '');
  await chmod(file, mode);
  return file;
};
const addCodex = (directory: string, mode = 0o755): Promise<string> => addBinary(directory, 'codex', mode);

it('looks in PATH first, then in the usual install folders', () => {
  expect(searchDirectories({ PATH: '/usr/bin:/bin' }, '/Users/me')).toEqual([
    '/usr/bin', '/bin', '/Users/me/.local/bin', '/Users/me/.npm-global/bin',
    '/Users/me/.bun/bin', '/Users/me/.volta/bin', '/opt/homebrew/bin', '/usr/local/bin',
  ]);
});

it('ignores relative and repeated PATH entries', () => {
  expect(searchDirectories({ PATH: '.::bin:/usr/local/bin' }, '/Users/me')).toEqual([
    '/usr/local/bin', '/Users/me/.local/bin', '/Users/me/.npm-global/bin',
    '/Users/me/.bun/bin', '/Users/me/.volta/bin', '/opt/homebrew/bin',
  ]);
});

it('skips folders and files that cannot be run', async () => {
  const [folder, plain, good] = await Promise.all([makeDirectory(), makeDirectory(), makeDirectory()]);
  await mkdir(path.join(folder, 'codex'));
  await addCodex(plain, 0o644);
  const executable = await addCodex(good);
  expect(await findCodex([folder, plain, '/nonexistent', good])).toBe(executable);
});

it('returns null when nothing is found', async () => {
  expect(await findCodex([await makeDirectory()])).toBeNull();
  expect(await findAgy([await makeDirectory()])).toBeNull();
});

it('finds an executable agy binary for Gemini 4 Neon fallback', async () => {
  const dir = await makeDirectory();
  const executable = await addBinary(dir, 'agy');
  expect(await findAgy([dir])).toBe(executable);
});
