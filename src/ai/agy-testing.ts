/** Test helper that stands in for the Antigravity CLI. The real CLI is never started. */
import { mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface AgySettings { permissions: { allow: string[]; deny: string[] } }
export interface AgyCall {
  argv: string[];
  stdin: string;
  pid: number;
  env: NodeJS.ProcessEnv;
  settings: AgySettings | null;
  schema: unknown;
}
export interface FakeAgy { executable: string; directory: string; lastCall(): Promise<AgyCall> }

/** `body` is JavaScript that runs after stdin has been read. It can use `emit(object)` to print one JSON line. */
export const createFakeAgy = async (body: string): Promise<FakeAgy> => {
  const directory = await realpath(await mkdtemp(path.join(tmpdir(), 'fake-agy-')));
  const executable = path.join(directory, 'agy');
  const callFile = path.join(directory, 'call.json');
  await writeFile(executable, `#!${process.execPath}
const fs = require('node:fs');
const emit = (value) => fs.writeSync(1, JSON.stringify(value) + '\\n');
const stdin = fs.readFileSync(0, 'utf8');
const argv = process.argv.slice(2);
const readJson = (flag) => argv.includes(flag) ? JSON.parse(fs.readFileSync(argv[argv.indexOf(flag) + 1], 'utf8')) : null;
fs.writeFileSync(${JSON.stringify(callFile)}, JSON.stringify({
  argv, stdin, pid: process.pid, env: process.env, settings: readJson('--settings'), schema: readJson('--json-schema'),
}));
${body}
`, { mode: 0o755 });
  return { executable, directory, lastCall: async () => JSON.parse(await readFile(callFile, 'utf8')) as AgyCall };
};

export const agyResult = (result: object): string => `emit(${JSON.stringify({ event: 'result', result })});`;
export const agySuccess = (reply: unknown): string => agyResult({ status: 'SUCCESS', structured_output: reply, response: '' });
export const agyFailure = (error: string): string => `${agyResult({ status: 'ERROR', response: '', error })} process.exitCode = 1;`;
