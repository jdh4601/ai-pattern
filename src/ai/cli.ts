import type { AiError } from '../shared/ai';
import { err } from '../shared/result';
import type { Result } from '../shared/result';
import { preparePayload } from './cli-payload';
import { DEFAULT_LIMITS, runProcess, withSearchPath, withTempDir } from './cli-process';
import type { ProcessLimits } from './cli-process';
import { CLI_ERRORS, EMPTY_OUTCOME, errorForEnd, readLine, toReply } from './cli-result';
import { aiError } from './errors';
import { extractPdf } from './pdf';
import type { PdfExtractor } from './pdf';
import type { ModelRequest, SendRequest } from './request';

const MODEL = 'gpt-6.2-sol';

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

export interface CliOptions extends Partial<ProcessLimits> {
  /** Absolute path, or null when the CLI is not installed. */
  executable: string | null;
  /** An empty folder of its own, so that the CLI finds no project files. */
  workingDirectory: string;
  env: NodeJS.ProcessEnv;
  /** Extracts text and page images from attached PDFs. Defaults to macOS PDFKit. */
  readPdf?: PdfExtractor;
}

const toArguments = (schemaPath: string, images: readonly string[]): string[] => [
  'exec', '-m', MODEL, '-c', 'model_reasoning_effort="high"', '-s', 'read-only',
  '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--no-subagents',
  ...DISABLED_FEATURES.flatMap((feature) => ['--disable', feature]),
  ...images.flatMap((image) => ['-i', image]),
  '--output-schema', schemaPath, '--json', '-',
];

const withoutOtherAccounts = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => Object.fromEntries(
  Object.entries(env).filter(([name]) => KEPT_CODEX_VARS.includes(name) || !OTHER_ACCOUNT.test(name)),
);

const ask = async (
  executable: string, options: CliOptions, request: ModelRequest, tempDir: string, signal: AbortSignal | undefined,
): Promise<Result<string, AiError>> => {
  const { workingDirectory, env, readPdf = extractPdf, ...limits } = options;
  const payload = await preparePayload(request, tempDir, readPdf, signal);
  if (!payload.ok) return payload;
  let outcome = EMPTY_OUTCOME;
  const { end, stderr } = await runProcess({
    executable,
    args: toArguments(payload.value.schemaPath, payload.value.images),
    cwd: workingDirectory,
    env: withSearchPath(executable, withoutOtherAccounts(env)),
    input: payload.value.prompt,
    limits: { ...DEFAULT_LIMITS, ...limits },
    signal,
    onLine: (line) => {
      outcome = readLine(outcome, line);
      return outcome.completed || outcome.failed;
    },
  });
  const failure = errorForEnd(end, CLI_ERRORS);
  if (failure) return err(failure);
  return toReply(outcome, stderr, end === 'timed-out' ? CLI_ERRORS.timedOut : CLI_ERRORS.exited);
};

/** Uses the Codex CLI (gpt-6.2-sol) that is installed and logged in on this Mac. */
export const sendWithCli = (options: CliOptions): SendRequest => async (request, signal) => {
  const { executable } = options;
  if (executable === null) return err(CLI_ERRORS.notInstalled);
  if (signal?.aborted) return err(aiError('cancelled'));
  return withTempDir('ai-pattern-codex-', (tempDir) => ask(executable, options, request, tempDir, signal));
};
