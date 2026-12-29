/** Test helper that stands in for a Codex CLI with an app server. The real CLI is never started. */
import { mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface FakeServerOptions {
  /** Names in the settings of the user. */
  servers?: readonly string[];
  /** What is still running after the app has switched the servers off. */
  left?: readonly { name: string; tools: object }[];
  sandbox?: string;
  /** Messages that follow the question. */
  events?: readonly object[];
  /** Answers no request at all. */
  isSilent?: boolean;
  /** JavaScript that runs for `codex exec`. */
  exec?: string;
}
export interface ServerCall { argv: string[]; pid: number; received: { method: string; params: Record<string, unknown> }[] }

export const createFakeServer = async (options: FakeServerOptions) => {
  const directory = await realpath(await mkdtemp(path.join(tmpdir(), 'fake-codex-server-')));
  const executable = path.join(directory, 'codex');
  const callFile = path.join(directory, 'call.jsonl');
  await writeFile(callFile, '');
  await writeFile(executable, `#!${process.execPath}
const fs = require('node:fs');
const o = ${JSON.stringify(options)};
const argv = process.argv.slice(2);
const emit = (value) => fs.writeSync(1, JSON.stringify(value) + '\\n');
const received = [];
const save = () => fs.appendFileSync(${JSON.stringify(callFile)}, JSON.stringify({ argv, pid: process.pid, received }) + '\\n');
if (argv[0] === 'mcp') { console.log(JSON.stringify((o.servers ?? []).map((name) => ({ name, enabled: true })), null, 2)); save(); }
else if (argv[0] === 'exec') { fs.readFileSync(0); save(); ${options.exec ?? ''} }
else require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line);
  received.push(message);
  if (o.isSilent) { save(); return; }
  if (message.method === 'initialize') emit({ id: message.id, result: {} });
  if (message.method === 'thread/start') emit({ id: message.id, result: {
    thread: { id: 't' }, approvalPolicy: 'never', modelProvider: 'openai', sandbox: { type: o.sandbox ?? 'readOnly' } } });
  if (message.method === 'mcpServerStatus/list') { emit({ id: message.id, result: { data: o.left ?? [] } }); save(); }
  if (message.method === 'turn/start') { emit({ id: message.id, result: {} }); save(); (o.events ?? []).forEach(emit); }
});
`, { mode: 0o755 });
  const calls = async (): Promise<ServerCall[]> =>
    (await readFile(callFile, 'utf8')).trim().split('\n').filter(Boolean).map((line) => JSON.parse(line) as ServerCall);
  return { executable, directory, calls };
};

export const answering = (text: string, size = 7): readonly object[] => {
  const pieces = Array.from({ length: Math.ceil(text.length / size) }, (_, i) => text.slice(i * size, (i + 1) * size));
  return [
    { method: 'item/started', params: { item: { type: 'agentMessage', id: 'm', phase: 'final_answer' } } },
    ...pieces.map((delta) => ({ method: 'item/agentMessage/delta', params: { itemId: 'm', delta } })),
    { method: 'item/completed', params: { item: { type: 'agentMessage', id: 'm', phase: 'final_answer', text } } },
    { method: 'turn/completed', params: { turn: { status: 'completed', error: null } } },
  ];
};
