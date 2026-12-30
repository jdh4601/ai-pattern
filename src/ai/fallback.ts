import type { AiErrorCode, ContextUsage } from '../shared/ai';
import { err } from '../shared/result';
import { aiError } from './errors';
import type { SendRequest } from './request';

const FALLBACK_ON: ReadonlySet<AiErrorCode> = new Set(['rate-limited', 'no-credit', 'missing-key', 'invalid-key']);
/** Failures of the fallback service itself. Any other failure is about the request and stands on its own. */
const FALLBACK_UNAVAILABLE: ReadonlySet<AiErrorCode> = new Set(['rate-limited', 'no-credit', 'connection-failed', 'invalid-key']);

/**
 * Tries the primary sender (GPT Sol 6.2 via Codex CLI) and automatically switches to
 * the fallback sender (Gemini 4 Neon via Antigravity CLI) when primary usage is exhausted,
 * the account cannot use the model, or the primary CLI is unavailable.
 */
export const sendWithFallback = (primary: SendRequest, fallback: SendRequest): SendRequest =>
  async (request, signal) => {
    let primaryUsage: ContextUsage | undefined;
    const first = await primary({ ...request, onUsage: (usage) => { primaryUsage = usage; } }, signal);
    if (first.ok) {
      if (primaryUsage) request.onUsage?.(primaryUsage);
      return first;
    }
    if (signal?.aborted) return err(aiError('cancelled'));
    if (!FALLBACK_ON.has(first.error.code)) return first;
    request.onText?.('');
    const second = await fallback(request, signal);
    // Without the second CLI, the first problem is the one the user can solve.
    if (second.ok || second.error.code === 'missing-key') return second.ok ? second : first;
    if (!FALLBACK_UNAVAILABLE.has(second.error.code)) return second;
    const message = `${first.error.message} 대신 사용할 Gemini도 답하지 못했습니다. ${second.error.message}`;
    return err(aiError(first.error.code, message));
  };
