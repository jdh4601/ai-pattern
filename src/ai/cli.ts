import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

import type Anthropic from '@anthropic-ai/sdk';

import type { AiError } from '../shared/ai';
import { err, ok } from '../shared/result';
import type { Result } from '../shared/result';
import { searchDirectories } from './cli-path';
import { CLI_ERRORS, EMPTY_OUTCOME, readLine, toReply } from './cli-result';
import { aiError } from './errors';
import { extractPdf } from './pdf';
import type { PdfExtractor } from './pdf';
import type { ModelRequest, SendRequest } from './request';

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

const IMAGE_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp',
};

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

/** OpenAI strict JSON Schema forbids sibling keywords next to `$ref` and requires `type` on `const`/`enum`. */
const normalizeSchema = (schema: Record<string, unknown>): Record<string, unknown> => {
  const defs = (schema.$defs ?? {}) as Record<string, unknown>;
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (!node || typeof node !== 'object') return node;
    const obj = node as Record<string, unknown>;
    if (typeof obj.$ref === 'string' && obj.$ref.startsWith('#/$defs/')) {
      const target = walk(defs[obj.$ref.slice('#/$defs/'.length)]) as Record<string, unknown>;
      const { $ref: _ref, ...rest } = obj;
      return { ...target, ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, walk(v)])) };
    }
    const { $defs: _defs, ...rest } = obj;
    const out = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, walk(v)]));
    if (!('type' in out) && typeof out.const === 'string') out.type = 'string';
    if (!('type' in out) && Array.isArray(out.enum) && out.enum.every((item) => typeof item === 'string')) {
      out.type = 'string';
    }
    return out;
  };
  return walk(schema) as Record<string, unknown>;
};

interface PreparedPayload { prompt: string; schemaPath: string; images: string[] }

const ATTACHMENT_ID_PATTERN = /^첨부 자료 id=("(?:[^"\\]|\\.)*")/;

const attachmentIdFrom = (parts: readonly string[]): string | null => {
  const match = ATTACHMENT_ID_PATTERN.exec(parts.at(-1) ?? '');
  if (!match?.[1]) return null;
  try {
    return JSON.parse(match[1]) as string;
  } catch {
    return null;
  }
};

const appendBlock = async (
  block: Anthropic.ContentBlockParam, tempDir: string, parts: string[], images: string[],
  readPdf: PdfExtractor, onExtractedText: ModelRequest['onExtractedText'], signal: AbortSignal | undefined,
): Promise<Result<void, AiError>> => {
  if (block.type === 'text') {
    parts.push(block.text);
    return ok(undefined);
  }
  if (block.type === 'image' && block.source.type === 'base64') {
    const ext = IMAGE_EXTENSIONS[block.source.media_type] ?? 'png';
    const file = path.join(tempDir, `image-${images.length + 1}.${ext}`);
    await writeFile(file, Buffer.from(block.source.data, 'base64'));
    images.push(file);
    parts.push(`[첨부 이미지 #${images.length}]`);
    return ok(undefined);
  }
  if (block.type === 'document' && block.source.type === 'text') {
    parts.push(block.source.data);
    return ok(undefined);
  }
  if (block.type === 'document' && block.source.type === 'base64' && block.source.media_type === 'application/pdf') {
    const attachmentId = attachmentIdFrom(parts);
    const extracted = await readPdf(Buffer.from(block.source.data, 'base64'), tempDir, `pdf-${images.length + 1}`, signal);
    if (!extracted.ok) return extracted;
    const pageTexts: string[] = [];
    for (const page of extracted.value.pages) {
      images.push(page.imagePath);
      const text = page.text.trim();
      if (text) pageTexts.push(text);
      parts.push(`[PDF ${page.pageNumber}쪽 — 첨부 이미지 #${images.length}]${text ? `\n${text}` : ''}`);
    }
    if (attachmentId && pageTexts.length > 0) onExtractedText?.(attachmentId, pageTexts.join('\n'));
    return ok(undefined);
  }
  return err(aiError('attachment-unreadable', '지원하지 않는 첨부 형식입니다.'));
};

const preparePayload = async (
  request: ModelRequest, tempDir: string, readPdf: PdfExtractor, signal: AbortSignal | undefined,
): Promise<Result<PreparedPayload, AiError>> => {
  const schemaPath = path.join(tempDir, 'schema.json');
  await writeFile(schemaPath, JSON.stringify(normalizeSchema(request.format.schema)));
  const parts: string[] = [`[시스템 지시]\n${request.system}\n\n[사용자 요청]`];
  const images: string[] = [];
  for (const block of request.content) {
    const step = await appendBlock(block, tempDir, parts, images, readPdf, request.onExtractedText, signal);
    if (!step.ok) return step;
  }
  return ok({ prompt: `${parts.join('\n\n')}\n`, schemaPath, images });
};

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
