import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

import type { AiError } from '../shared/ai';
import { err, ok } from '../shared/result';
import type { Result } from '../shared/result';
import { searchDirectories } from './cli-path';
import { preparePayload } from './cli-payload';
import { mapErrorMessage } from './cli-result';
import { aiError } from './errors';
import { extractPdf } from './pdf';
import type { PdfExtractor } from './pdf';
import type { SendRequest } from './request';

export const AGY_FALLBACK_MODEL = 'gemini-4-neon-high';
const STDERR_LIMIT = 4000;

export interface AgyCliOptions {
  executable: string | null;
  workingDirectory: string;
  env: NodeJS.ProcessEnv;
  model?: string;
  readPdf?: PdfExtractor;
  idleTimeoutMs?: number;
  totalTimeoutMs?: number;
  killGraceMs?: number;
}

const AGY_ERRORS = {
  notInstalled: aiError(
    'missing-key',
    'Antigravity CLI(agy)를 찾지 못했습니다. 터미널에서 agy login으로 로그인하거나 설정에서 API 키를 등록해 주세요.',
  ),
  timedOut: aiError('connection-failed', '연결 실패: Gemini가 오랫동안 응답하지 않아 중단했습니다. 잠시 후 다시 보내 주세요.'),
  exited: aiError('connection-failed', '연결 실패: Gemini CLI가 응답하지 않고 종료되었습니다. 잠시 후 다시 보내 주세요.'),
  noStructure: aiError('invalid-response', 'AI가 정해진 형식으로 답하지 못했습니다. 다시 보내 주세요.'),
} as const satisfies Record<string, AiError>;

const toArguments = (prompt: string, model: string, schemaPath: string, tempDir: string, hasImages: boolean): string[] => [
  '-p', prompt,
  '--model', model,
  '--output-format', 'json',
  '--json-schema', schemaPath,
  '--disable-slash-commands',
  '--no-server',
  '--sandbox',
  ...(hasImages ? ['--add-dir', tempDir] : []),
];

const toEnvironment = (executable: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
  const dirs = [...new Set([path.dirname(executable), ...searchDirectories(env, env.HOME || homedir())])];
  return { ...env, PATH: dirs.join(path.delimiter) };
};

const stop = (child: ChildProcessWithoutNullStreams, graceMs: number): void => {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill('SIGTERM');
  const timer = setTimeout(() => child.kill('SIGKILL'), graceMs);
  child.once('exit', () => clearTimeout(timer));
};

const parseAgyStdout = (stdout: string, stderr: string): Result<string, AiError> => {
  const trimmed = stdout.trim();
  const lines = trimmed.split('\n').map((line) => line.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try {
      const parsed = JSON.parse(lines[i]!) as {
        status?: string;
        structured_output?: unknown;
        response?: string;
        error?: string;
      };
      if (parsed.status === 'SUCCESS') {
        if (parsed.structured_output !== undefined && parsed.structured_output !== null) {
          return ok(JSON.stringify(parsed.structured_output));
        }
        if (typeof parsed.response === 'string' && parsed.response.trim() !== '') {
          return ok(parsed.response.trim());
        }
        return err(AGY_ERRORS.noStructure);
      }
      if (parsed.status === 'ERROR' || parsed.error) {
        const detail = `${parsed.error ?? ''}\n${stderr}`;
        return err(mapErrorMessage(detail) ?? aiError('invalid-response'));
      }
    } catch {
      // Ignore non-JSON log lines printed before the final JSON payload.
    }
  }
  return err(mapErrorMessage(`${trimmed}\n${stderr}`) ?? AGY_ERRORS.exited);
};

type Limits = Required<Pick<AgyCliOptions, 'idleTimeoutMs' | 'totalTimeoutMs' | 'killGraceMs'>>;

const runAgy = (
  child: ChildProcessWithoutNullStreams, limits: Limits, signal: AbortSignal | undefined,
): Promise<Result<string, AiError>> => new Promise((resolve) => {
  let stdout = '';
  let stderr = '';
  const settle = (reply: Result<string, AiError>): void => {
    clearTimeout(idleTimer);
    clearTimeout(totalTimer);
    signal?.removeEventListener('abort', onAbort);
    stop(child, limits.killGraceMs);
    resolve(reply);
  };
  const onAbort = (): void => settle(err(aiError('cancelled')));
  const onTimeout = (): void => settle(err(AGY_ERRORS.timedOut));

  let idleTimer = setTimeout(onTimeout, limits.idleTimeoutMs);
  const totalTimer = setTimeout(onTimeout, limits.totalTimeoutMs);
  signal?.addEventListener('abort', onAbort, { once: true });

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    stdout += chunk;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(onTimeout, limits.idleTimeoutMs);
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => { stderr = (stderr + chunk).slice(-STDERR_LIMIT); });
  child.on('error', () => settle(err(AGY_ERRORS.notInstalled)));
  child.on('close', () => settle(parseAgyStdout(stdout, stderr)));
  child.stdin.end();
});

/** Fallback CLI using Gemini 4 Neon via Antigravity CLI (`agy`) when GPT usage is exhausted. */
export const sendWithAgyCli = (options: AgyCliOptions): SendRequest => async (request, signal) => {
  const {
    executable, workingDirectory, env, model = AGY_FALLBACK_MODEL, readPdf = extractPdf,
    idleTimeoutMs = 300_000, totalTimeoutMs = 900_000, killGraceMs = 3000,
  } = options;
  if (executable === null) return err(AGY_ERRORS.notInstalled);
  if (signal?.aborted) return err(aiError('cancelled'));

  const tempDir = await mkdtemp(path.join(tmpdir(), 'ai-pattern-agy-'));
  try {
    const payload = await preparePayload(request, tempDir, readPdf, signal, true);
    if (!payload.ok) return payload;
    if (signal?.aborted) return err(aiError('cancelled'));
    const hasImages = payload.value.images.length > 0;
    const args = toArguments(payload.value.prompt, model, payload.value.schemaPath, tempDir, hasImages);
    const child = spawn(executable, args, {
      cwd: workingDirectory,
      env: toEnvironment(executable, env),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return await runAgy(child, { idleTimeoutMs, totalTimeoutMs, killGraceMs }, signal);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
};
