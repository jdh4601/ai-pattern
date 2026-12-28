import type { AiError } from '../shared/ai';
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

  it.each(['rate-limited', 'no-credit', 'missing-key', 'invalid-key'] as const)(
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

  const failing = (error: AiError): SendRequest => jest.fn(async () => err(error));
  const rateLimit = aiError('rate-limited', 'GPT 한도입니다.');

  it('keeps the primary error when fallback CLI is missing', async () => {
    const fallback = failing(aiError('missing-key', 'agy not found'));
    expect(await sendWithFallback(failing(rateLimit), fallback)(request)).toEqual(err(rateLimit));
  });

  it.each(['rate-limited', 'no-credit', 'connection-failed', 'invalid-key'] as const)(
    'explains both failures when the fallback cannot answer because of %s', async (code) => {
      const fallback = failing(aiError(code, 'Gemini 문제입니다.'));
      const result = await sendWithFallback(failing(rateLimit), fallback)(request);
      expect(result).toMatchObject({ ok: false, error: { code: 'rate-limited' } });
      expect(!result.ok && result.error.message).toMatch(/GPT 한도입니다\..*Gemini 문제입니다\./);
    });

  it.each(['cancelled', 'refused', 'attachment-unreadable', 'invalid-response'] as const)(
    'reports only the fallback error %s, because it is about this request', async (code) => {
      const second = aiError(code, 'second');
      expect(await sendWithFallback(failing(rateLimit), failing(second))(request)).toEqual(err(second));
    });

  it('does not start the fallback after the request was cancelled', async () => {
    const controller = new AbortController();
    const primary: SendRequest = async () => { controller.abort(); return err(rateLimit); };
    const fallback = failing(rateLimit);
    expect(await sendWithFallback(primary, fallback)(request, controller.signal)).toMatchObject({ error: { code: 'cancelled' } });
    expect(fallback).not.toHaveBeenCalled();
  });
});
