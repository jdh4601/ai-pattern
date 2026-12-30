import type { AiError } from '../shared/ai';
import { err } from '../shared/result';
import type { Result } from '../shared/result';
import { normalizeSchema, preparePayload } from './cli-payload';
import { DEFAULT_LIMITS, runProcess, withSearchPath, withTempDir } from './cli-process';
import type { ProcessLimits } from './cli-process';
import { CLI_ERRORS, EMPTY_OUTCOME, errorForEnd, readLine, toReply } from './cli-result';
import { DISABLE_TOOLS, EFFORT, MODEL, withoutOtherAccounts } from './codex-options';
import { askCodexServer, SETUP_TIMEOUT_MS } from './codex-server';
import { aiError } from './errors';
import { extractPdf } from './pdf';
import type { PdfExtractor } from './pdf';
import type { ModelRequest, SendRequest } from './request';

export interface CliOptions extends Partial<ProcessLimits> {
  /** Absolute path, or null when the CLI is not installed. */
  executable: string | null;
  /** An empty folder of its own, so that the CLI finds no project files. */
  workingDirectory: string;
  env: NodeJS.ProcessEnv;
  /** Extracts text and page images from attached PDFs. Defaults to macOS PDFKit. */
  readPdf?: PdfExtractor;
  /** How long the streaming way of asking may take to get ready before the other one is used. */
  setupTimeoutMs?: number;
}

const toArguments = (schemaPath: string, images: readonly string[]): string[] => [
  'exec', '-m', MODEL, '-c', `model_reasoning_effort="${EFFORT}"`, '-s', 'read-only',
  '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--no-subagents',
  ...DISABLE_TOOLS,
  ...images.flatMap((image) => ['-i', image]),
  '--output-schema', schemaPath, '--json', '-',
];

const ask = async (
  executable: string, options: CliOptions, request: ModelRequest, tempDir: string, signal: AbortSignal | undefined,
): Promise<Result<string, AiError>> => {
  const { workingDirectory, env, readPdf = extractPdf, setupTimeoutMs = SETUP_TIMEOUT_MS, ...rest } = options;
  const limits = { ...DEFAULT_LIMITS, ...rest };
  const payload = await preparePayload(request, tempDir, readPdf, signal);
  if (!payload.ok) return payload;
  if (request.onText) {
    const { prompt, images } = payload.value;
    const question = { prompt, images, schema: normalizeSchema(request.format.schema) };
    const streamed = await askCodexServer({
      executable, workingDirectory, env, limits, setupTimeoutMs, question, signal,
      onText: request.onText, onUsage: request.onUsage,
    });
    if (streamed) return streamed;
    request.onText('');
  }
  let outcome = EMPTY_OUTCOME;
  const { end, stderr } = await runProcess({
    executable,
    args: toArguments(payload.value.schemaPath, payload.value.images),
    cwd: workingDirectory,
    env: withSearchPath(executable, withoutOtherAccounts(env)),
    input: payload.value.prompt,
    limits,
    signal,
    onLine: (line) => {
      outcome = readLine(outcome, line);
      return outcome.completed || outcome.failed;
    },
  });
  const failure = errorForEnd(end, CLI_ERRORS);
  if (failure) return err(failure);
  const reply = toReply(outcome, stderr, end === 'timed-out' ? CLI_ERRORS.timedOut : CLI_ERRORS.exited);
  if (reply.ok && outcome.usage) request.onUsage?.(outcome.usage);
  return reply;
};

/** Uses the Codex CLI (gpt-6.2-sol) that is installed and logged in on this Mac. */
export const sendWithCli = (options: CliOptions): SendRequest => async (request, signal) => {
  const { executable } = options;
  if (executable === null) return err(CLI_ERRORS.notInstalled);
  if (signal?.aborted) return err(aiError('cancelled'));
  return withTempDir('ai-pattern-codex-', (tempDir) => ask(executable, options, request, tempDir, signal));
};
