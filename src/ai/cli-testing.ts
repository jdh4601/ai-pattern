/** Test helpers that stand in for the Claude CLI. The real CLI is never started. */
import { mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface FakeCall { argv: string[]; cwd: string; stdin: string; pid: number; env: NodeJS.ProcessEnv }
export interface FakeCli { executable: string; directory: string; lastCall(): Promise<FakeCall> }

/**
 * `body` is JavaScript that runs after stdin has been read. It can use `emit(object)` to print one output line.
 * `beforeInput` runs first and can exit without reading stdin.
 */
export const createFakeCli = async (body: string, beforeInput = ''): Promise<FakeCli> => {
  const directory = await realpath(await mkdtemp(path.join(tmpdir(), 'fake-claude-')));
  const executable = path.join(directory, 'claude');
  const callFile = path.join(directory, 'call.json');
  await writeFile(executable, `#!${process.execPath}
const fs = require('node:fs');
const emit = (value) => fs.writeSync(1, JSON.stringify(value) + '\\n');
${beforeInput}
const stdin = fs.readFileSync(0, 'utf8');
fs.writeFileSync(${JSON.stringify(callFile)}, JSON.stringify({
  argv: process.argv.slice(2), cwd: process.cwd(), stdin, pid: process.pid, env: process.env,
}));
${body}
`, { mode: 0o755 });
  return { executable, directory, lastCall: async () => JSON.parse(await readFile(callFile, 'utf8')) as FakeCall };
};

export const successResult = (structuredOutput: unknown): object => ({
  type: 'result', subtype: 'success', is_error: false, stop_reason: 'tool_use', result: '', structured_output: structuredOutput,
});
export const emitting = (...lines: readonly object[]): string => lines.map((line) => `emit(${JSON.stringify(line)});`).join('\n');

export const isRunning = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false; // ESRCH: the process has ended.
  }
};

export const waitUntil = async (condition: () => boolean | Promise<boolean>): Promise<void> => {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (await condition()) return;
    await new Promise((resolve) => { setTimeout(resolve, 20); });
  }
  throw new Error('condition was not met in time');
};
