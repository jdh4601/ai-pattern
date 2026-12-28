import type { AiErrorCode } from '../shared/ai';
import type { SendRequest } from './request';

const FALLBACK_ON: ReadonlySet<AiErrorCode> = new Set(['rate-limited', 'no-credit', 'missing-key']);

/**
 * Tries the primary sender (GPT Sol 6.2 via Codex CLI) and automatically switches to
 * the fallback sender (Gemini 4 Neon via Antigravity CLI) when primary usage is exhausted
 * or the primary CLI is unavailable.
 */
export const sendWithFallback = (primary: SendRequest, fallback: SendRequest): SendRequest =>
  async (request, signal) => {
    const first = await primary(request, signal);
    if (first.ok || signal?.aborted || !FALLBACK_ON.has(first.error.code)) return first;
    const second = await fallback(request, signal);
    if (!second.ok && second.error.code === 'missing-key') return first;
    return second;
  };
