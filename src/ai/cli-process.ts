import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

import { searchDirectories } from './cli-path';

const STDERR_LIMIT = 4000;
/** No reply is this long. Without a limit, output that never ends a line would fill the memory. */
const LINE_LIMIT = 16_000_000;

export interface ProcessLimits {
  /** Without any output for this long, the request has failed. */
  idleTimeoutMs: number;
  totalTimeoutMs: number;
  /** How long a process may take to end by itself before it is killed. */
  killGraceMs: number;
}
export const DEFAULT_LIMITS: ProcessLimits = { idleTimeoutMs: 300_000, totalTimeoutMs: 900_000, killGraceMs: 3000 };

export interface ProcessRequest {
  executable: string;
  args: readonly string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  input: string;
  /** Keeps the input open for `write`. Such a process does not end by itself, so it is stopped once the answer is complete. */
  staysOpen?: boolean;
  limits: ProcessLimits;
  signal: AbortSignal | undefined;
  /** Returns true once the answer is complete, after which the process only gets a short time to end. */
  onLine(line: string, write: (text: string) => void): boolean;
}
export type ProcessEnd = 'closed' | 'timed-out' | 'cancelled' | 'not-found' | 'not-started';
export interface ProcessReport { end: ProcessEnd; stderr: string }

/** An app started from Finder gets a short PATH, so the CLI would not find its own helpers. */
export const withSearchPath = (executable: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
  const directories = [path.dirname(executable), ...searchDirectories(env, env.HOME || homedir())];
  return { ...env, PATH: [...new Set(directories)].join(path.delimiter) };
};

/** A CLI may be denied the folder of the user, which would also deny a temporary folder inside it. */
export const temporaryRoot = (temporary: string, home: string): string =>
  `${temporary}/`.startsWith(`${home.replace(/\/+$/, '')}/`) ? '/tmp' : temporary;

/** The folder is removed afterwards. A folder that cannot be removed must not cost the user the answer. */
export const withTempDir = async <T>(prefix: string, work: (directory: string) => Promise<T>): Promise<T> => {
  // The real path, because permission rules of a CLI do not match a path through a symbolic link.
  const directory = await realpath(await mkdtemp(path.join(temporaryRoot(tmpdir(), homedir()), prefix)));
  try {
    return await work(directory);
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
      .catch((error: unknown) => console.error('A temporary folder of the AI request could not be removed', error));
  }
};

const stop = (child: ChildProcessWithoutNullStreams, graceMs: number): void => {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  child.kill('SIGTERM');
  const timer = setTimeout(() => child.kill('SIGKILL'), graceMs);
  child.once('exit', () => clearTimeout(timer));
};

const readLines = (stream: NodeJS.ReadableStream, onLine: (line: string) => void): void => {
  let rest = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk: string) => {
    const lines = (rest + chunk).split('\n');
    const last = lines.pop() ?? '';
    rest = last.length > LINE_LIMIT ? '' : last;
    lines.forEach(onLine);
  });
  stream.on('end', () => { if (rest !== '') onLine(rest); });
};

const failureOf = (error: unknown): ProcessEnd =>
  (error as NodeJS.ErrnoException | null)?.code === 'ENOENT' ? 'not-found' : 'not-started';

const follow = (
  child: ChildProcessWithoutNullStreams, { input, staysOpen = false, limits, signal, onLine }: ProcessRequest,
): Promise<ProcessReport> => new Promise((resolve) => {
  let stderr = '';
  let isComplete = false;
  let isSettled = false;
  const settle = (end: ProcessEnd): void => {
    if (isSettled) return; // `close` also follows after a timeout or a cancellation.
    isSettled = true;
    clearTimeout(idleTimer);
    clearTimeout(totalTimer);
    signal?.removeEventListener('abort', onAbort);
    stop(child, limits.killGraceMs);
    resolve({ end, stderr });
  };
  const onAbort = (): void => settle('cancelled');
  const onTimeout = (): void => settle('timed-out');
  const wait = (ms: number): void => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(onTimeout, ms);
  };

  let idleTimer = setTimeout(onTimeout, limits.idleTimeoutMs);
  const totalTimer = setTimeout(onTimeout, limits.totalTimeoutMs);
  signal?.addEventListener('abort', onAbort, { once: true });

  child.stdout.on('data', () => { if (!isComplete) wait(limits.idleTimeoutMs); });
  readLines(child.stdout, (line) => {
    if (isSettled || !onLine(line, (text) => { child.stdin.write(text); }) || isComplete) return;
    isComplete = true;
    if (staysOpen) { settle('closed'); return; }
    wait(limits.killGraceMs);
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => { stderr = (stderr + chunk).slice(-STDERR_LIMIT); });
  child.on('error', (error) => settle(failureOf(error)));
  child.on('close', () => settle('closed'));
  child.stdin.on('error', () => undefined); // The process may end without reading its input; `close` reports that.
  if (staysOpen) child.stdin.write(input);
  else child.stdin.end(input);
});

/** Never throws for a process that cannot be started. */
export const runProcess = async (request: ProcessRequest): Promise<ProcessReport> => {
  if (request.signal?.aborted) return { end: 'cancelled', stderr: '' };
  try {
    const child = spawn(request.executable, [...request.args], {
      cwd: request.cwd, env: request.env, stdio: ['pipe', 'pipe', 'pipe'],
    });
    return await follow(child, request);
  } catch (error) {
    return { end: failureOf(error), stderr: '' }; // spawn throws for some codes and emits `error` for others.
  }
};
