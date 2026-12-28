/** Test helpers that stand in for the Codex CLI. The real CLI is never started. */
import { mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface FakeImageCapture { path: string; base64: string }
export interface FakeCall {
  argv: string[];
  cwd: string;
  stdin: string;
  pid: number;
  env: NodeJS.ProcessEnv;
  schemaPath: string | null;
  schema: Record<string, unknown> | null;
  images: FakeImageCapture[];
}
export interface FakeCli { executable: string; directory: string; lastCall(): Promise<FakeCall> }

/**
 * `body` is JavaScript that runs after stdin has been read. It can use `emit(object)` to print one JSONL line.
 * `beforeInput` runs first and can exit without reading stdin.
 */
export const createFakeCli = async (body: string, beforeInput = ''): Promise<FakeCli> => {
  const directory = await realpath(await mkdtemp(path.join(tmpdir(), 'fake-codex-')));
  const executable = path.join(directory, 'codex');
  const callFile = path.join(directory, 'call.json');
  await writeFile(executable, `#!${process.execPath}
const fs = require('node:fs');
const emit = (value) => fs.writeSync(1, JSON.stringify(value) + '\\n');
${beforeInput}
const stdin = fs.readFileSync(0, 'utf8');
const argv = process.argv.slice(2);
const schemaIndex = argv.indexOf('--output-schema');
const schemaPath = schemaIndex >= 0 ? argv[schemaIndex + 1] : null;
const schema = schemaPath && fs.existsSync(schemaPath) ? JSON.parse(fs.readFileSync(schemaPath, 'utf8')) : null;
const images = [];
for (let i = 0; i < argv.length; i += 1) {
  if (argv[i] === '-i' && argv[i + 1]) {
    const file = argv[i + 1];
    images.push({ path: file, base64: fs.existsSync(file) ? fs.readFileSync(file).toString('base64') : '' });
  }
}
fs.writeFileSync(${JSON.stringify(callFile)}, JSON.stringify({
  argv, cwd: process.cwd(), stdin, pid: process.pid, env: process.env, schemaPath, schema, images,
}));
${body}
`, { mode: 0o755 });
  return { executable, directory, lastCall: async () => JSON.parse(await readFile(callFile, 'utf8')) as FakeCall };
};

export const agentMessage = (text: string, phase: 'commentary' | 'final_answer' = 'final_answer'): object => ({
  type: 'item.completed',
  item: { id: 'item_1', type: 'agent_message', text, phase },
});

export const turnCompleted = (): object => ({
  type: 'turn.completed',
  usage: { input_tokens: 100, output_tokens: 50 },
});

export const turnFailed = (message: string): object => ({
  type: 'turn.failed',
  error: { message },
});

export const successEvents = (reply: unknown): readonly object[] => [
  { type: 'thread.started', thread_id: 'thread-1' },
  { type: 'turn.started' },
  agentMessage(JSON.stringify(reply)),
  turnCompleted(),
];

export const emitting = (...lines: readonly object[]): string =>
  lines.map((line) => `emit(${JSON.stringify(line)});`).join('\n');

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
