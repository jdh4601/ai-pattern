import { chmod, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { findClaude, searchDirectories } from './cli-path';

const makeDirectory = () => mkdtemp(path.join(tmpdir(), 'cli-path-'));
const addClaude = async (directory: string, mode = 0o755): Promise<string> => {
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, 'claude');
  await writeFile(file, '');
  await chmod(file, mode);
  return file;
};

it('looks in PATH first, then in the usual install folders', () => {
  expect(searchDirectories({ PATH: '/usr/bin:/bin' }, '/Users/me'))
    .toEqual(['/usr/bin', '/bin', '/Users/me/.local/bin', '/opt/homebrew/bin', '/usr/local/bin']);
});

it('ignores relative and repeated PATH entries', () => {
  expect(searchDirectories({ PATH: '.::bin:/usr/local/bin' }, '/Users/me'))
    .toEqual(['/usr/local/bin', '/Users/me/.local/bin', '/opt/homebrew/bin']);
});

it('skips folders and files that cannot be run', async () => {
  const [folder, plain, good] = await Promise.all([makeDirectory(), makeDirectory(), makeDirectory()]);
  await mkdir(path.join(folder, 'claude'));
  await addClaude(plain, 0o644);
  const executable = await addClaude(good);
  expect(await findClaude([folder, plain, '/nonexistent', good])).toBe(executable);
});

it('returns null when nothing is found', async () => {
  expect(await findClaude([await makeDirectory()])).toBeNull();
});
