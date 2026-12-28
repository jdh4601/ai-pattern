import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';

import type { AiError } from '../shared/ai';
import { err } from '../shared/result';
import type { Result } from '../shared/result';
import { CLI_ERRORS, EMPTY_OUTCOME, readLine, toReply } from './cli-result';
import { aiError } from './errors';
import type { ModelRequest, SendRequest } from './request';

const MODEL = 'claude-sonnet-5-6';
const STDERR_LIMIT = 4000;

export interface CliOptions {
  /** Absolute path, or null when the CLI is not installed. */
  executable: string | null;
  /** An empty folder of its own, so that the CLI finds no project files. */
  workingDirectory: string;
  env: NodeJS.ProcessEnv;
  /** Without any output for this long, the request has failed. */
  idleTimeoutMs?: number;
  totalTimeoutMs?: number;
  /** How long a process may take to end by itself before it is killed. */
  killGraceMs?: number;
}

const toArguments = ({ system, format }: ModelRequest): string[] => [
  '-p', '--safe-mode', '--model', MODEL, '--effort', 'medium', '--tools', '', '--strict-mcp-config',
  '--no-session-persistence', '--permission-mode', 'dontAsk', '--system-prompt', system,
  '--json-schema', JSON.stringify(format.schema),
  '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
];

const toInput = ({ content }: ModelRequest): string =>
  `${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`;

/**
 * These can choose another account, provider or address than the login that the settings mention.
 * CLAUDE_CONFIG_DIR stays, because it says where that login is kept.
 */
const OTHER_ACCOUNT = /^(?:ANTHROPIC|CLAUDE_CODE)_/;

const toEnvironment = (executable: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(Object.entries(env).filter(([name]) => !OTHER_ACCOUNT.test(name))),
  // The CLI retries ten times by default, which hides a lost connection for minutes. The SDK also retries twice.
  CLAUDE_CODE_MAX_RETRIES: '2',
  // An npm install of the CLI starts with `env node`, and node sits in the same folder.
  PATH: [path.dirname(executable), env.PATH].filter(Boolean).join(path.delimiter),
});

const stop = (child: ChildProcessWithoutNullStreams, graceMs: number): void => {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill('SIGTERM');
  const timer = setTimeout(() => child.kill('SIGKILL'), graceMs);
  child.once('exit', () => clearTimeout(timer));
};

/** Calls `onLine` for each complete line. A character split between two chunks is put back together. */
const readLines = (stream: NodeJS.ReadableStream, onLine: (line: string) => void): void => {
  let rest = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk: string) => {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop() ?? '';
    lines.forEach(onLine);
  });
  stream.on('end', () => { if (rest !== '') onLine(rest); });
};

type Limits = Required<Pick<CliOptions, 'idleTimeoutMs' | 'totalTimeoutMs' | 'killGraceMs'>>;

const converse = (
  child: ChildProcessWithoutNullStreams, input: string, limits: Limits, signal: AbortSignal | undefined,
): Promise<Result<string, AiError>> => new Promise((resolve) => {
  let outcome = EMPTY_OUTCOME;
  let stderr = '';
  const settle = (reply: Result<string, AiError>): void => {
    clearTimeout(idleTimer);
    clearTimeout(totalTimer);
    signal?.removeEventListener('abort', onAbort);
    stop(child, limits.killGraceMs);
    resolve(reply); // Later calls have no effect.
  };
  const settleWith = (fallback: AiError): void =>
    settle(outcome.result ? toReply(outcome.result, outcome.category) : err(fallback));
  const onAbort = (): void => settle(err(aiError('cancelled')));
  const onTimeout = (): void => settleWith(CLI_ERRORS.timedOut);

  let idleTimer = setTimeout(onTimeout, limits.idleTimeoutMs);
  const totalTimer = setTimeout(onTimeout, limits.totalTimeoutMs);
  signal?.addEventListener('abort', onAbort, { once: true });

  child.stdout.on('data', () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(onTimeout, limits.idleTimeoutMs);
  });
  readLines(child.stdout, (line) => {
    outcome = readLine(outcome, line);
    if (!outcome.result) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(onTimeout, limits.killGraceMs);
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => { stderr = (stderr + chunk).slice(-STDERR_LIMIT); });
  child.on('error', () => settle(err(CLI_ERRORS.notInstalled)));
  child.on('close', () => settleWith(/unknown option/i.test(stderr) ? CLI_ERRORS.outdated : CLI_ERRORS.exited));
  // The process ended before reading everything (EPIPE). `close` reports why.
  child.stdin.on('error', () => undefined);
  child.stdin.end(input);
});

/** Uses the Claude CLI that is installed and logged in on this Mac. */
export const sendWithCli = (options: CliOptions): SendRequest => async (request, signal) => {
  const { executable, workingDirectory, env, idleTimeoutMs = 180_000, totalTimeoutMs = 600_000, killGraceMs = 3000 } = options;
  if (executable === null) return err(CLI_ERRORS.notInstalled);
  if (signal?.aborted) return err(aiError('cancelled'));
  const child = spawn(executable, toArguments(request), {
    cwd: workingDirectory,
    env: toEnvironment(executable, env),
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  return converse(child, toInput(request), { idleTimeoutMs, totalTimeoutMs, killGraceMs }, signal);
};
