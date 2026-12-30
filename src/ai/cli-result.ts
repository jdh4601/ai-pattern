import { z } from 'zod';

import type { AiError, ContextUsage } from '../shared/ai';
import { err, ok } from '../shared/result';
import type { Result } from '../shared/result';
import type { ProcessEnd } from './cli-process';
import { MODEL } from './codex-options';
import { aiError } from './errors';
import { readCodexExecUsage } from './usage';

/** The parts of the Codex JSONL stream that decide the outcome. */
export interface CliOutcome {
  text: string | null;
  hasFinalAnswer: boolean;
  completed: boolean;
  failed: boolean;
  errorMessage: string | null;
  usage: ContextUsage | null;
}

export const EMPTY_OUTCOME: CliOutcome = {
  text: null,
  hasFinalAnswer: false,
  completed: false,
  failed: false,
  errorMessage: null,
  usage: null,
};

const parseLine = (line: string): unknown => {
  try {
    return JSON.parse(line);
  } catch {
    return null; // Notices or warnings printed outside JSONL carry no structured event.
  }
};

const agentMessageEvent = z.object({
  type: z.literal('item.completed'),
  item: z.object({
    type: z.literal('agent_message'),
    text: z.string(),
    phase: z.string().optional(),
  }),
});

const turnCompletedEvent = z.object({ type: z.literal('turn.completed') });
const turnFailedEvent = z.object({ type: z.literal('turn.failed'), error: z.object({ message: z.string() }) });
const topLevelErrorEvent = z.object({ type: z.literal('error'), message: z.string() });

/** A final answer replaces other messages, and notes about the progress are ignored. */
export const withAgentMessage = (outcome: CliOutcome, text: string, phase: string | undefined): CliOutcome => {
  if (phase === 'commentary') return outcome;
  const isFinal = phase === 'final_answer';
  if (!isFinal && outcome.hasFinalAnswer) return outcome;
  return { ...outcome, text, hasFinalAnswer: outcome.hasFinalAnswer || isFinal };
};

export const readLine = (outcome: CliOutcome, line: string): CliOutcome => {
  const message = parseLine(line);
  if (!message || typeof message !== 'object') return outcome;

  const agent = agentMessageEvent.safeParse(message);
  if (agent.success) return withAgentMessage(outcome, agent.data.item.text, agent.data.item.phase);
  if (turnCompletedEvent.safeParse(message).success) {
    const usage = readCodexExecUsage(message, MODEL) ?? outcome.usage;
    return { ...outcome, completed: true, usage };
  }

  const failed = turnFailedEvent.safeParse(message);
  if (failed.success) return { ...outcome, failed: true, errorMessage: failed.data.error.message };

  const topError = topLevelErrorEvent.safeParse(message);
  if (topError.success) return { ...outcome, errorMessage: topError.data.message };

  return outcome;
};

/** What can go wrong with any CLI. Each provider has its own words for it. */
export type CliFailure =
  | 'notInstalled' | 'notStarted' | 'outdated' | 'loggedOut' | 'usageLimit' | 'noCredit' | 'unavailable'
  | 'connection' | 'timedOut' | 'exited' | 'tooLarge' | 'tooLong' | 'noStructure';
export type CliErrors = Readonly<Record<CliFailure, AiError>>;

/** The same for every provider, because they are about the request and not about the account. */
export const REQUEST_ERRORS = {
  tooLarge: aiError('attachment-unreadable', '첨부 용량이 너무 큽니다. 파일을 줄여 다시 보내 주세요.'),
  tooLong: aiError('invalid-response', '질문과 첨부의 양이 너무 많습니다. 첨부를 줄여 다시 보내 주세요.'),
  noStructure: aiError('invalid-response', 'AI가 정해진 형식으로 답하지 못했습니다. 다시 보내 주세요.'),
} as const satisfies Partial<CliErrors>;

export const CLI_ERRORS: CliErrors = {
  ...REQUEST_ERRORS,
  notInstalled: aiError(
    'missing-key',
    'Codex CLI를 찾지 못했습니다. Codex를 설치하고 터미널에서 codex login을 실행해 로그인하거나, 설정에서 Claude API 키를 등록해 주세요.',
  ),
  notStarted: aiError('connection-failed', '연결 실패: Codex CLI를 실행하지 못했습니다. 터미널에서 codex가 실행되는지 확인해 주세요.'),
  outdated: aiError(
    'missing-key',
    '설치된 Codex CLI가 이 앱에 필요한 기능을 지원하지 않습니다. Codex CLI를 최신 버전으로 업데이트해 주세요.',
  ),
  loggedOut: aiError(
    'missing-key',
    'Codex CLI에 로그인되어 있지 않습니다. 터미널에서 codex login을 실행해 로그인한 뒤 다시 보내 주세요.',
  ),
  usageLimit: aiError(
    'rate-limited',
    'GPT 사용 한도에 도달했거나 요청이 많아 제한되었습니다. 한도가 초기화된 뒤 다시 보내 주세요.',
  ),
  noCredit: aiError(
    'no-credit',
    '계정의 잔액이나 결제 상태를 확인할 수 없습니다. ChatGPT 또는 OpenAI 계정 상태를 확인해 주세요.',
  ),
  unavailable: aiError(
    'invalid-key',
    '로그인한 계정으로 GPT Sol 6.2(gpt-6.2-sol) 모델을 사용할 수 없습니다. 계정 상태와 구독을 확인해 주세요.',
  ),
  connection: aiError('connection-failed', '연결 실패: GPT에 연결하지 못했거나 응답이 끊어졌습니다. 잠시 후 다시 보내 주세요.'),
  timedOut: aiError('connection-failed', '연결 실패: GPT가 오랫동안 응답하지 않아 중단했습니다. 잠시 후 다시 보내 주세요.'),
  exited: aiError(
    'connection-failed',
    '연결 실패: Codex CLI가 응답하지 않고 종료되었습니다. 터미널에서 codex가 실행되는지 확인해 주세요.',
  ),
};

/** The first match wins, so the order matters. */
const BY_MESSAGE: readonly (readonly [RegExp, CliFailure | 'refused'])[] = [
  [/not logged in|codex login|agy login|please log ?in|unauthorized|unauthenticated|invalid_api_key|authentication|token expired|sign in|"status"\s*:\s*401/i, 'loggedOut'],
  [/insufficient_quota|billing|payment required|"status"\s*:\s*402/i, 'noCredit'],
  [/payload too large|request too large|image.*too large|invalid_image|image format.*not supported|"status"\s*:\s*413/i, 'tooLarge'],
  [/context_length_exceeded|maximum context length|context token limit|prompt is too long|token limit/i, 'tooLong'],
  [/unable to connect|connection|network|timed? ?out|fetch failed|overloaded|ECONN|ENOTFOUND|stream disconnected|transport|"status"\s*:\s*5\d\d/i, 'connection'],
  [/rate limit|usage limit|too many requests|limit reached|resets|resource_exhausted|quota|"status"\s*:\s*429/i, 'usageLimit'],
  [/model_not_found|does not exist|not supported|permission|"status"\s*:\s*(403|404)/i, 'unavailable'],
  [/\brefus(?:ed|al|ing)\b|safety policy|content_policy|policy violation/i, 'refused'],
];
const UNKNOWN_OPTION = /unknown option|unexpected argument|flag provided but not defined/i;

/** Warnings are about the settings of the user and not about this request. */
const withoutWarnings = (stderr: string): string =>
  stderr.split('\n').filter((line) => !/^\s*warning\b/i.test(line)).join('\n');

/** What the service itself said counts for more than what else was printed to stderr. */
export const explainFailure = (message: string | null, stderr: string, errors: CliErrors): AiError | undefined => {
  if (UNKNOWN_OPTION.test(stderr)) return errors.outdated;
  for (const text of [message ?? '', withoutWarnings(stderr)]) {
    const failure = BY_MESSAGE.find(([pattern]) => pattern.test(text))?.[1];
    if (failure) return failure === 'refused' ? aiError('refused') : errors[failure];
  }
  return undefined;
};

/** undefined when the process ran, so that its output decides. */
export const errorForEnd = (end: ProcessEnd, errors: CliErrors): AiError | undefined => {
  switch (end) {
    case 'cancelled': return aiError('cancelled');
    case 'not-found': return errors.notInstalled;
    case 'not-started': return errors.notStarted;
    case 'closed':
    case 'timed-out': return undefined;
  }
};

export const toReply = (outcome: CliOutcome, stderr: string, fallback: AiError): Result<string, AiError> => {
  if (UNKNOWN_OPTION.test(stderr)) return err(CLI_ERRORS.outdated);
  if (outcome.completed && !outcome.failed) {
    return outcome.text !== null && outcome.text.trim() !== '' ? ok(outcome.text) : err(CLI_ERRORS.noStructure);
  }
  return err(explainFailure(outcome.errorMessage, stderr, CLI_ERRORS) ?? (outcome.failed ? aiError('invalid-response') : fallback));
};
