import { z } from 'zod';

import type { AiError, ContextUsage } from '../shared/ai';
import { err } from '../shared/result';
import type { Result } from '../shared/result';
import { runProcess, withSearchPath } from './cli-process';
import type { ProcessLimits } from './cli-process';
import { CLI_ERRORS, toReply } from './cli-result';
import { FIRST_MESSAGE, NEW_SESSION, readServerLine } from './codex-messages';
import type { CodexQuestion } from './codex-messages';
import { DISABLE_TOOLS, withoutOtherAccounts } from './codex-options';
import { aiError } from './errors';

/** Everything before the question is sent takes about a second. */
export const SETUP_TIMEOUT_MS = 15_000;

export interface ServerRequest {
  executable: string;
  workingDirectory: string;
  env: NodeJS.ProcessEnv;
  limits: ProcessLimits;
  setupTimeoutMs: number;
  question: CodexQuestion;
  signal: AbortSignal | undefined;
  /** Receives the whole reply so far. */
  onText(text: string): void;
  /** Receives reported token usage when the reply succeeds. */
  onUsage?(usage: ContextUsage): void;
}

const toLine = (message: object): string => `${JSON.stringify(message)}\n`;

const serverList = z.array(z.object({ name: z.string().regex(/^[\w-]+$/) }));
const readServerNames = (output: string): readonly string[] | null => {
  try {
    const parsed = serverList.safeParse(JSON.parse(output));
    return parsed.success ? parsed.data.map(({ name }) => name) : null;
  } catch {
    return null; // The caller then asks in the way that ignores the settings of the user.
  }
};

/** The tool servers in the settings of the user. null when one of them could not be switched off by its name. */
const listServers = async ({ executable, workingDirectory, env, limits }: ServerRequest, signal: AbortSignal): Promise<readonly string[] | null> => {
  const lines: string[] = [];
  const { end } = await runProcess({
    executable, args: ['mcp', 'list', '--json', ...DISABLE_TOOLS], cwd: workingDirectory, env, input: '', limits, signal,
    onLine: (line) => { lines.push(line); return false; },
  });
  return end === 'closed' ? readServerNames(lines.join('\n')) : null;
};

/** Unlike `codex exec`, the app server cannot ignore the settings of the user, so what they add is switched off here. */
const toArguments = (servers: readonly string[]): string[] => [
  'app-server', ...DISABLE_TOOLS,
  '-c', 'web_search="disabled"', '-c', 'notify=[]',
  ...servers.flatMap((name) => ['-c', `mcp_servers.${name}.enabled=false`]),
];

const converse = async (request: ServerRequest, signal: AbortSignal, onAsked: () => void): Promise<Result<string, AiError> | null> => {
  const servers = await listServers(request, signal);
  if (servers === null) return null;
  const { executable, workingDirectory, env, limits, question, onText } = request;
  let session = NEW_SESSION;
  const { end, stderr } = await runProcess({
    executable, args: toArguments(servers), cwd: workingDirectory, env, input: toLine(FIRST_MESSAGE), staysOpen: true, limits, signal,
    onLine: (line, write) => {
      const { session: next, send } = readServerLine(session, line, question);
      const { text, hasAsked } = session;
      session = next;
      if (session.isUnusable) return true;
      if (session.hasAsked && !hasAsked) onAsked();
      send.forEach((message) => write(toLine(message)));
      if (session.text !== text) onText(session.text);
      return session.outcome.completed || session.outcome.failed;
    },
  });
  if (end === 'cancelled' || session.isUnusable || !session.hasAsked) return null;
  const reply = toReply(session.outcome, stderr, end === 'timed-out' ? CLI_ERRORS.timedOut : CLI_ERRORS.exited);
  if (reply.ok && session.outcome.usage) request.onUsage?.(session.outcome.usage);
  return reply;
};

/**
 * Asks through `codex app-server`, the only part of the CLI that passes on an answer while it is written.
 * null means that no answer may be taken from it, and the question has to be asked in another way.
 */
export const askCodexServer = async (request: ServerRequest): Promise<Result<string, AiError> | null> => {
  const setup = new AbortController();
  const timer = setTimeout(() => setup.abort(), request.setupTimeoutMs);
  const signal = request.signal ? AbortSignal.any([request.signal, setup.signal]) : setup.signal;
  const env = withSearchPath(request.executable, withoutOtherAccounts(request.env));
  try {
    const reply = await converse({ ...request, env }, signal, () => clearTimeout(timer));
    return request.signal?.aborted ? err(aiError('cancelled')) : reply;
  } finally {
    clearTimeout(timer);
  }
};
