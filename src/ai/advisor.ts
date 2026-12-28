import type Anthropic from '@anthropic-ai/sdk';

import type { AiError, PatternAdvisor } from '../shared/ai';
import { err, ok } from '../shared/result';
import type { Result } from '../shared/result';
import { readAttachments } from './attachments';
import type { ReadAttachment } from './attachments';
import { ADVICE_FORMAT, ANALYSIS_FORMAT, parseAdvice, parseAnalysis } from './contract';
import { aiError, errorForStopReason, toAiError } from './errors';
import { ANALYSIS_SYSTEM, SOLUTION_SYSTEM, describeQuestion, describeSolutionRequest } from './prompt';

const MODEL = 'claude-opus-5-6';
/** Covers thinking and output that the API discards while enforcing the schema. */
const MAX_TOKENS = 32_000;

export interface AdvisorClient { messages: Pick<Anthropic['messages'], 'stream'> }

export interface AdvisorOptions { client: AdvisorClient; readAttachment: ReadAttachment }

interface Task<T> {
  system: string;
  prompt: string;
  format: Anthropic.JSONOutputFormat;
  attachmentIds: readonly string[];
  parse(text: string, attachmentIds: readonly string[]): Result<T, string>;
}

const requestText = async (
  client: AdvisorClient, body: Anthropic.MessageStreamParams, signal: AbortSignal | undefined,
): Promise<Result<string, AiError>> => {
  try {
    const message = await client.messages.stream(body, { signal }).finalMessage();
    const error = errorForStopReason(message.stop_reason);
    if (error) return err(error);
    return ok(message.content.findLast((block) => block.type === 'text')?.text ?? '');
  } catch (error) {
    return err(signal?.aborted ? aiError('cancelled') : toAiError(error));
  }
};

const run = async <T>(
  { client, readAttachment }: AdvisorOptions, task: Task<T>, signal: AbortSignal | undefined,
): Promise<Result<T, AiError>> => {
  if (signal?.aborted) return err(aiError('cancelled'));
  const attachments = await readAttachments(task.attachmentIds, readAttachment);
  if (signal?.aborted) return err(aiError('cancelled'));
  if (!attachments.ok) return attachments;

  const reply = await requestText(client, {
    model: MODEL,
    max_tokens: MAX_TOKENS,
    system: task.system,
    messages: [{ role: 'user', content: [...attachments.value, { type: 'text', text: task.prompt }] }],
    output_config: { effort: 'medium', format: task.format },
  }, signal);
  if (!reply.ok) return reply;

  const parsed = task.parse(reply.value, task.attachmentIds);
  return parsed.ok
    ? parsed
    : err(aiError('invalid-response', `AI 응답의 형식이 맞지 않습니다. 다시 보내 주세요. (${parsed.error})`));
};

export const createAdvisor = (options: AdvisorOptions): PatternAdvisor => ({
  analyze: (context, signal) => run(options, {
    system: ANALYSIS_SYSTEM,
    prompt: describeQuestion(context),
    format: ANALYSIS_FORMAT,
    attachmentIds: context.attachmentIds,
    parse: parseAnalysis,
  }, signal),
  propose: (request, signal) => run(options, {
    system: SOLUTION_SYSTEM,
    prompt: describeSolutionRequest(request),
    format: ADVICE_FORMAT,
    attachmentIds: request.attachmentIds,
    parse: parseAdvice,
  }, signal),
});
