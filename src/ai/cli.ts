import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

import type { AiError } from '../shared/ai';
import { err } from '../shared/result';
import type { Result } from '../shared/result';
import { searchDirectories } from './cli-path';
import { preparePayload } from './cli-payload';
import { CLI_ERRORS, EMPTY_OUTCOME, readLine, toReply } from './cli-result';
import { aiError } from './errors';
import { extractPdf } from './pdf';
import type { PdfExtractor } from './pdf';
import type { SendRequest } from './request';

const MODEL = 'gpt-6.2-sol';
const STDERR_LIMIT = 4000;

/** Disables Codex agent tools so untrusted attachment text cannot read local files or run shell commands. */
const DISABLED_FEATURES: readonly string[] = [
  'shell_tool', 'unified_exec', 'unified_exec_tty', 'view_image',
  'multi_agent', 'multi_agent_v2', 'apps', 'plugins', 'hooks',
  'browser_use', 'computer_use', 'image_generation', 'code_mode_host',
  'sleep_tool', 'goals', 'pets',
];

/**
 * Environment variables that can redirect the account, provider or endpoint away from the logged-in Codex CLI.
 * `CODEX_HOME` stays because it specifies where the login is kept.
 */
const OTHER_ACCOUNT = /^(?:OPENAI|CODEX|ANTHROPIC|CLAUDE_CODE)_/;
const KEPT_CODEX_VARS: readonly string[] = ['CODEX_HOME'];

export interface CliOptions {
  /** Absolute path, or null when the CLI is not installed. */
  executable: string | null;
  /** An empty folder of its own, so that the CLI finds no project files. */
  workingDirectory: string;
  env: NodeJS.ProcessEnv;
  /** Extracts text and page images from attached PDFs. Defaults to macOS PDFKit. */
  readPdf?: PdfExtractor;
  /** Without any output for this long, the request has failed. */
  idleTimeoutMs?: number;
  totalTimeoutMs?: number;
  /** How long a process may take to end by itself before it is killed. */
  killGraceMs?: number;
}

const toArguments = (schemaPath: string, images: readonly string[]): string[] => [
  'exec', '-m', MODEL, '-c', 'model_reasoning_effort="high"', '-s', 'read-only',
  '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--no-subagents',
  ...DISABLED_FEATURES.flatMap((feature) => ['--disable', feature]),
  ...images.flatMap((image) => ['-i', image]),
  '--output-schema', schemaPath, '--json', '-',
];

const toEnvironment = (executable: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
  const dirs = [...new Set([path.dirname(executable), ...searchDirectories(env, env.HOME || homedir())])];
  return {
    ...Object.fromEntries(
      Object.entries(env).filter(([name]) => KEPT_CODEX_VARS.includes(name) || !OTHER_ACCOUNT.test(name)),
    ),
    PATH: dirs.join(path.delimiter),
  };
};

const stop = (child: ChildProcessWithoutNullStreams, graceMs: number): void => {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill('SIGTERM');
  const timer = setTimeout(() => child.kill('SIGKILL'), graceMs);
  child.once('exit', () => clearTimeout(timer));
};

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
    resolve(reply);
  };
  const onAbort = (): void => settle(err(aiError('cancelled')));
  const onTimeout = (): void => settle(toReply(outcome, stderr, CLI_ERRORS.timedOut));

  let idleTimer = setTimeout(onTimeout, limits.idleTimeoutMs);
  const totalTimer = setTimeout(onTimeout, limits.totalTimeoutMs);
  signal?.addEventListener('abort', onAbort, { once: true });

  child.stdout.on('data', () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(onTimeout, limits.idleTimeoutMs);
  });
  readLines(child.stdout, (line) => {
    outcome = readLine(outcome, line);
    if (!outcome.completed && !outcome.failed) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(onTimeout, limits.killGraceMs);
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => { stderr = (stderr + chunk).slice(-STDERR_LIMIT); });
  child.on('error', () => settle(err(CLI_ERRORS.notInstalled)));
  child.on('close', () => settle(toReply(outcome, stderr, CLI_ERRORS.exited)));
  child.stdin.on('error', () => undefined);
  child.stdin.end(input);
});

/** Uses the Codex CLI (gpt-6.2-sol) that is installed and logged in on this Mac. */
export const sendWithCli = (options: CliOptions): SendRequest => async (request, signal) => {
  const {
    executable, workingDirectory, env, readPdf = extractPdf,
    idleTimeoutMs = 300_000, totalTimeoutMs = 900_000, killGraceMs = 3000,
  } = options;
  if (executable === null) return err(CLI_ERRORS.notInstalled);
  if (signal?.aborted) return err(aiError('cancelled'));

  const tempDir = await mkdtemp(path.join(tmpdir(), 'ai-pattern-codex-'));
  try {
    const payload = await preparePayload(request, tempDir, readPdf, signal);
    if (!payload.ok) return payload;
    if (signal?.aborted) return err(aiError('cancelled'));
    const child = spawn(executable, toArguments(payload.value.schemaPath, payload.value.images), {
      cwd: workingDirectory,
      env: toEnvironment(executable, env),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return await converse(child, payload.value.prompt, { idleTimeoutMs, totalTimeoutMs, killGraceMs }, signal);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
};
