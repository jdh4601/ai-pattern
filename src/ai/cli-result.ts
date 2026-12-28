import { z } from 'zod';

import type { AiError } from '../shared/ai';
import { err, ok } from '../shared/result';
import type { Result } from '../shared/result';
import { aiError, errorForStopReason } from './errors';

const resultSchema = z.object({
  type: z.literal('result'),
  subtype: z.string(),
  is_error: z.boolean(),
  stop_reason: z.string().nullish(),
  result: z.string().optional(),
  errors: z.array(z.string()).optional(),
  api_error_status: z.number().nullish(),
  structured_output: z.unknown().optional(),
});
export type CliResult = z.infer<typeof resultSchema>;

/** The parts of the output stream that decide the outcome. */
export interface CliOutcome { result: CliResult | null; category: string | null }
export const EMPTY_OUTCOME: CliOutcome = { result: null, category: null };

const parseLine = (line: string): unknown => {
  try {
    return JSON.parse(line);
  } catch {
    return null; // A notice printed among the JSON lines carries no result.
  }
};

const assistantErrorSchema = z.object({ type: z.literal('assistant'), error: z.string() });

export const readLine = (outcome: CliOutcome, line: string): CliOutcome => {
  const message = parseLine(line);
  const result = resultSchema.safeParse(message);
  if (result.success) return { ...outcome, result: result.data };
  const assistant = assistantErrorSchema.safeParse(message);
  return assistant.success ? { ...outcome, category: assistant.data.error } : outcome;
};

export const CLI_ERRORS = {
  notInstalled: aiError('missing-key', 'Claude CLI를 찾지 못했습니다. Claude Code를 설치하고 터미널에서 claude를 실행해 로그인하거나, 설정에서 API 키를 등록해 주세요.'),
  outdated: aiError('missing-key', '설치된 Claude CLI가 이 앱에 필요한 기능을 지원하지 않습니다. 터미널에서 claude update를 실행해 주세요.'),
  loggedOut: aiError('missing-key', 'Claude CLI에 로그인되어 있지 않습니다. 터미널에서 claude를 실행해 로그인한 뒤 다시 보내 주세요.'),
  usageLimit: aiError('rate-limited', 'Claude 사용 한도에 도달했거나 요청이 많아 제한되었습니다. 한도가 초기화된 뒤 다시 보내 주세요.'),
  noCredit: aiError('no-credit', 'Claude 계정의 잔액이 부족합니다. 결제 정보를 확인해 주세요.'),
  unavailable: aiError('invalid-key', '로그인한 Claude 계정으로 이 모델을 사용할 수 없습니다. 계정 상태와 구독을 확인해 주세요.'),
  timedOut: aiError('connection-failed', '연결 실패: Claude가 오랫동안 응답하지 않아 중단했습니다. 잠시 후 다시 보내 주세요.'),
  exited: aiError('connection-failed', '연결 실패: Claude CLI가 응답하지 않고 종료되었습니다. 터미널에서 claude가 실행되는지 확인해 주세요.'),
  tooLarge: aiError('attachment-unreadable', '첨부 용량이 너무 큽니다. 파일을 줄여 다시 보내 주세요.'),
  tooLong: aiError('invalid-response', '질문과 첨부의 양이 너무 많습니다. 첨부를 줄여 다시 보내 주세요.'),
  noStructure: aiError('invalid-response', 'AI가 정해진 형식으로 답하지 못했습니다. 다시 보내 주세요.'),
} as const satisfies Record<string, AiError>;

const BY_CATEGORY: Readonly<Record<string, AiError>> = {
  authentication_failed: CLI_ERRORS.loggedOut,
  oauth_org_not_allowed: CLI_ERRORS.unavailable,
  account_on_hold: CLI_ERRORS.unavailable,
  model_not_found: CLI_ERRORS.unavailable,
  billing_error: CLI_ERRORS.noCredit,
  rate_limit: CLI_ERRORS.usageLimit,
  overloaded: aiError('connection-failed'),
  server_error: aiError('connection-failed'),
  max_output_tokens: aiError('invalid-response', 'AI 응답이 길어 중간에 끊겼습니다. 다시 보내 주세요.'),
};

/** The CLI does not always give a category or a status, so its English message is the last resort. */
const BY_MESSAGE: readonly (readonly [RegExp, AiError])[] = [
  [/not logged in|run \/login|invalid api key/i, CLI_ERRORS.loggedOut],
  [/hit your .*limit|usage limit|rate limit/i, CLI_ERRORS.usageLimit],
  [/credit balance/i, CLI_ERRORS.noCredit],
  [/prompt is too long/i, CLI_ERRORS.tooLong],
  [/request too large/i, CLI_ERRORS.tooLarge],
  [/\b(image|pdf|document)\b/i, aiError('attachment-unreadable')],
  [/unable to connect|connection|network|timed? ?out|fetch failed|overloaded|ECONN|ENOTFOUND/i, aiError('connection-failed')],
];

const fromStatus = (status: number | null | undefined): AiError | undefined => {
  if (status === null || status === undefined) return undefined;
  if (status === 401) return CLI_ERRORS.loggedOut;
  if (status === 402) return CLI_ERRORS.noCredit;
  if (status === 403 || status === 404) return CLI_ERRORS.unavailable;
  if (status === 413) return CLI_ERRORS.tooLarge;
  if (status === 429) return CLI_ERRORS.usageLimit;
  return status >= 500 ? aiError('connection-failed') : undefined;
};

const toError = (result: CliResult, category: string | null): AiError => {
  if (result.subtype === 'error_max_structured_output_retries') return CLI_ERRORS.noStructure;
  const message = [result.result ?? '', ...(result.errors ?? [])].join('\n');
  return (category === null ? undefined : BY_CATEGORY[category])
    ?? fromStatus(result.api_error_status)
    ?? BY_MESSAGE.find(([pattern]) => pattern.test(message))?.[1]
    ?? aiError('invalid-response');
};

/** The reply is incomplete or refused, even if structured output came with it. */
const UNUSABLE_STOPS: readonly string[] = ['refusal', 'max_tokens', 'model_context_window_exceeded', 'schema_enforcement_failed'];

/** Returns the structured output as JSON text, so that it goes through the same checks as an API reply. */
export const toReply = (result: CliResult, category: string | null): Result<string, AiError> => {
  const stopReason = result.stop_reason ?? null;
  const stopError = errorForStopReason(stopReason);
  if (stopReason !== null && UNUSABLE_STOPS.includes(stopReason) && stopError) return err(stopError);
  if (result.is_error || result.subtype !== 'success') return err(toError(result, category));
  if (result.structured_output !== undefined) return ok(JSON.stringify(result.structured_output));
  return err((stopReason === 'tool_use' ? null : stopError) ?? CLI_ERRORS.noStructure);
};
