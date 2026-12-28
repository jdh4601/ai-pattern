import { err, ok } from '../shared/result';
import { ANALYSIS_FORMAT } from './contract';
import { aiError } from './errors';
import { sendWithFallback } from './fallback';
import type { ModelRequest, SendRequest } from './request';

const request: ModelRequest = {
  system: 'system',
  format: ANALYSIS_FORMAT,
  content: [{ type: 'text', text: 'hello' }],
};

describe('sendWithFallback', () => {
  it('returns the primary reply when primary succeeds', async () => {
    const primary: SendRequest = jest.fn(async () => ok('{"from":"gpt"}'));
    const fallback: SendRequest = jest.fn(async () => ok('{"from":"gemini"}'));
    expect(await sendWithFallback(primary, fallback)(request)).toEqual(ok('{"from":"gpt"}'));
    expect(fallback).not.toHaveBeenCalled();
  });

  it.each(['rate-limited', 'no-credit', 'missing-key'] as const)(
    'falls back to Gemini when primary fails with %s',
    async (code) => {
      const primary: SendRequest = jest.fn(async () => err(aiError(code, 'gpt exhausted')));
      const fallback: SendRequest = jest.fn(async () => ok('{"from":"gemini"}'));
      expect(await sendWithFallback(primary, fallback)(request)).toEqual(ok('{"from":"gemini"}'));
      expect(fallback).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['cancelled', 'connection-failed', 'refused', 'attachment-unreadable', 'invalid-response'] as const)(
    'does not fall back when primary fails with %s',
    async (code) => {
      const primaryError = aiError(code, 'primary error');
      const primary: SendRequest = jest.fn(async () => err(primaryError));
      const fallback: SendRequest = jest.fn(async () => ok('{"from":"gemini"}'));
      expect(await sendWithFallback(primary, fallback)(request)).toEqual(err(primaryError));
      expect(fallback).not.toHaveBeenCalled();
    },
  );

  it('keeps the primary error when fallback CLI is missing', async () => {
    const rateLimit = aiError('rate-limited', 'GPT usage limit');
    const primary: SendRequest = jest.fn(async () => err(rateLimit));
    const fallback: SendRequest = jest.fn(async () => err(aiError('missing-key', 'agy not found')));
    expect(await sendWithFallback(primary, fallback)(request)).toEqual(err(rateLimit));
  });
});
