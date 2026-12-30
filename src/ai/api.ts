import Anthropic from '@anthropic-ai/sdk';

import { err, ok } from '../shared/result';
import { aiError, errorForStopReason, toAiError } from './errors';
import type { SendRequest } from './request';
import { readClaudeUsage } from './usage';

const MODEL = 'claude-opus-5-6';
/** Covers thinking and output that the API discards while enforcing the schema. */
const MAX_TOKENS = 32_000;

export interface ApiClient { messages: Pick<Anthropic['messages'], 'stream'> }

/** Set in full, because the SDK would otherwise read the account and address from the environment. */
export const createApiClient = (apiKey: string): Anthropic =>
  new Anthropic({ apiKey, authToken: null, baseURL: 'https://api.anthropic.com' });

export const sendWithApi = (client: ApiClient): SendRequest => async ({ system, content, format, onText, onUsage }, signal) => {
  try {
    const stream = client.messages.stream({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      system,
      messages: [{ role: 'user', content }],
      output_config: { effort: 'high', format },
    }, { signal });
    if (onText) stream.on('text', (_delta, snapshot) => onText(snapshot));
    const message = await stream.finalMessage();
    const error = errorForStopReason(message.stop_reason);
    if (error) return err(error);
    const usage = readClaudeUsage(message.usage, message.model || MODEL);
    if (usage) onUsage?.(usage);
    return ok(message.content.findLast((block) => block.type === 'text')?.text ?? '');
  } catch (error) {
    return err(signal?.aborted ? aiError('cancelled') : toAiError(error));
  }
};
