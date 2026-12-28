import Anthropic from '@anthropic-ai/sdk';

import { ANALYSIS_FORMAT } from './contract';
import { createApiClient, sendWithApi, type ApiClient } from './api';
import { errorForStopReason, toAiError } from './errors';

it('sends the registered key only to Anthropic, whatever the environment says', () => {
  const env = jest.replaceProperty(process, 'env', {
    ...process.env, ANTHROPIC_API_KEY: 'from-env', ANTHROPIC_AUTH_TOKEN: 'token', ANTHROPIC_BASE_URL: 'http://other.invalid',
  });
  const client = createApiClient('registered');
  expect(client).toMatchObject({ apiKey: 'registered', authToken: null, baseURL: 'https://api.anthropic.com' });
  env.restore();
});

it('returns empty string when reply has no text block and maps unknown stop_reason to invalid-response', async () => {
  const client = {
    messages: {
      stream: () => ({
        finalMessage: async () => ({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: 'x' }] }),
      }),
    },
  } as unknown as ApiClient;
  const reply = await sendWithApi(client)({ system: 's', content: [], format: ANALYSIS_FORMAT });
  expect(reply).toEqual({ ok: true, value: '' });

  expect(errorForStopReason(null)).toMatchObject({ code: 'invalid-response' });
  expect(errorForStopReason('tool_use')).toMatchObject({ code: 'invalid-response' });
});

it('maps SDK abort and plain AnthropicError while rethrowing non-SDK defects', () => {
  expect(toAiError(new Anthropic.APIUserAbortError())).toMatchObject({ code: 'cancelled' });
  expect(toAiError(new Anthropic.AnthropicError('stream cut'))).toMatchObject({ code: 'connection-failed' });
  expect(() => toAiError(new RangeError('app bug'))).toThrow(RangeError);
});
