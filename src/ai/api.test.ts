import { createApiClient } from './api';

it('sends the registered key only to Anthropic, whatever the environment says', () => {
  const env = jest.replaceProperty(process, 'env', {
    ...process.env, ANTHROPIC_API_KEY: 'from-env', ANTHROPIC_AUTH_TOKEN: 'token', ANTHROPIC_BASE_URL: 'http://other.invalid',
  });
  const client = createApiClient('registered');
  expect(client).toMatchObject({ apiKey: 'registered', authToken: null, baseURL: 'https://api.anthropic.com' });
  env.restore();
});
