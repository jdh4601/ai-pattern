import type { AiErrorCode } from '../shared/ai';
import { err, ok } from '../shared/result';
import { createCliAdvisor } from './advisor';
import type { ReadAttachment } from './attachments';
import type { CliOptions } from './cli';
import { createFakeCli, emitting, isRunning, successResult, waitUntil } from './cli-testing';
import type { FakeCli } from './cli-testing';
import { ANALYSIS_FORMAT } from './contract';
import { errorForStopReason } from './errors';
import { ANALYSIS_SYSTEM } from './prompt';
import { adviceReply, analysisReply, context, solutionRequest } from './testing';

const noAttachments: ReadAttachment = async () => err({ message: '없는 첨부입니다.' });
const advisorFor = (cli: FakeCli, options: Partial<CliOptions> = {}, readAttachment = noAttachments) =>
  createCliAdvisor({ executable: cli.executable, workingDirectory: cli.directory, env: {}, ...options, readAttachment });

const analyzeWith = async (body: string, options: Partial<CliOptions> = {}) =>
  advisorFor(await createFakeCli(body), options).analyze(context);

describe('request', () => {
  it('passes the agreed arguments and returns the checked reply', async () => {
    const cli = await createFakeCli(emitting({ type: 'system', subtype: 'init' }, successResult(analysisReply)));
    expect(await advisorFor(cli).analyze(context)).toEqual({ ok: true, value: analysisReply });
    const { argv, cwd } = await cli.lastCall();
    expect(argv).toEqual([
      '-p', '--safe-mode', '--model', 'claude-sonnet-5-6', '--effort', 'medium', '--tools', '', '--strict-mcp-config',
      '--no-session-persistence', '--permission-mode', 'dontAsk', '--system-prompt', ANALYSIS_SYSTEM,
      '--json-schema', JSON.stringify(ANALYSIS_FORMAT.schema),
      '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
    ]);
    expect(cwd).toBe(cli.directory);
  });

  it('sends the question and attachments only through stdin, as one line', async () => {
    const cli = await createFakeCli(emitting(successResult({
      ...analysisReply, evidence: [{ attachmentId: 'photo', note: '확인했습니다.' }],
    })));
    const readPhoto: ReadAttachment = async () =>
      ok({ kind: 'image', name: '사진.png', mediaType: 'image/png', data: new Uint8Array([1, 2, 3]) });
    const result = await advisorFor(cli, {}, readPhoto).analyze({ ...context, attachmentIds: ['photo'] });
    expect(result.ok).toBe(true);

    const { argv, stdin } = await cli.lastCall();
    expect(argv.join(' ')).not.toContain(context.question);
    expect(stdin.trimEnd().split('\n')).toHaveLength(1);
    expect(JSON.parse(stdin)).toMatchObject({
      type: 'user',
      message: { role: 'user', content: [
        { type: 'text', text: expect.stringContaining('사진.png') },
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AQID' } },
        { type: 'text', text: expect.stringContaining(context.question) },
      ] },
    });
  });

  it('lets the CLI find node next to itself and limits its retries', async () => {
    const cli = await createFakeCli(emitting(successResult(analysisReply)));
    await advisorFor(cli, { env: { PATH: '/usr/bin' } }).analyze(context);
    const { env } = await cli.lastCall();
    expect(env.PATH).toBe(`${cli.directory}:/usr/bin`);
    expect(env.CLAUDE_CODE_MAX_RETRIES).toBe('2');
  });

  it('uses only the account that is logged in to the CLI', async () => {
    const cli = await createFakeCli(emitting(successResult(analysisReply)));
    const credentials = {
      ANTHROPIC_API_KEY: 'key', ANTHROPIC_AUTH_TOKEN: 'token', ANTHROPIC_BASE_URL: 'http://other.invalid',
      ANTHROPIC_CUSTOM_HEADERS: 'x-api-key: other', CLAUDE_CODE_OAUTH_TOKEN: 'token', CLAUDE_CODE_USE_BEDROCK: '1',
    };
    const kept = { HOME: '/Users/someone', CLAUDE_CONFIG_DIR: '/Users/someone/.claude', HTTPS_PROXY: 'http://proxy.invalid' };
    await advisorFor(cli, { env: { ...credentials, ...kept, CLAUDE_CODE_MAX_RETRIES: '10' } }).analyze(context);
    const { env } = await cli.lastCall();
    for (const name of Object.keys(credentials)) expect(env).not.toHaveProperty(name);
    expect(env).toMatchObject({ ...kept, CLAUDE_CODE_MAX_RETRIES: '2' });
  });

  it('asks for solutions the same way', async () => {
    const cli = await createFakeCli(emitting(successResult(adviceReply)));
    expect(await advisorFor(cli).propose(solutionRequest)).toEqual({ ok: true, value: adviceReply });
  });

  it('does not start the CLI when an attachment cannot be read', async () => {
    const cli = await createFakeCli(emitting(successResult(analysisReply)));
    const result = await advisorFor(cli).analyze({ ...context, attachmentIds: ['gone'] });
    expect(result).toMatchObject({ error: { code: 'attachment-unreadable' } });
    await expect(cli.lastCall()).rejects.toThrow();
  });
});

describe('process', () => {
  it('reads output that is split in the middle of Korean characters', async () => {
    const line = JSON.stringify(successResult(analysisReply));
    const result = await analyzeWith(`
      const bytes = Buffer.from(${JSON.stringify(line)});
      let at = 0;
      const next = () => {
        if (at >= bytes.length) return;
        process.stdout.write(bytes.subarray(at, at + 7), () => setImmediate(next));
        at += 7;
      };
      next();`);
    expect(result).toEqual({ ok: true, value: analysisReply });
  });

  it('ends the process when the request is cancelled', async () => {
    const cli = await createFakeCli('setInterval(() => undefined, 1000);');
    const controller = new AbortController();
    const pending = advisorFor(cli).analyze(context, controller.signal);
    await waitUntil(() => cli.lastCall().then(() => true, () => false));
    const { pid } = await cli.lastCall();
    controller.abort();
    expect(await pending).toMatchObject({ error: { code: 'cancelled' } });
    await waitUntil(() => !isRunning(pid));
  });

  it('reports a connection failure and force-quits when no output arrives for a long time', async () => {
    const cli = await createFakeCli("process.on('SIGTERM', () => undefined); setInterval(() => undefined, 1000);");
    const result = await advisorFor(cli, { idleTimeoutMs: 1500, killGraceMs: 100 }).analyze(context);
    expect(result).toMatchObject({ error: { code: 'connection-failed', message: expect.stringMatching(/^연결 실패/) } });
    const { pid } = await cli.lastCall();
    await waitUntil(() => !isRunning(pid));
  });

  it('gives up after the total time even while output keeps arriving', async () => {
    const result = await analyzeWith("setInterval(() => emit({ type: 'system' }), 50);", { totalTimeoutMs: 1500 });
    expect(result).toMatchObject({ error: { code: 'connection-failed' } });
  });

  it('uses the reply when the process stays open after printing it', async () => {
    const result = await analyzeWith(
      `${emitting(successResult(analysisReply))} setInterval(() => undefined, 1000);`, { killGraceMs: 100 });
    expect(result.ok).toBe(true);
  });

  it('survives a process that exits without reading its input', async () => {
    const cli = await createFakeCli('', "console.error('unexpected'); process.exit(1);");
    const readLarge: ReadAttachment = async () => ok({ kind: 'text', name: '큰 파일.txt', text: 'x'.repeat(5_000_000) });
    const result = await advisorFor(cli, {}, readLarge).analyze({ ...context, attachmentIds: ['large'] });
    expect(result).toMatchObject({ error: { code: 'connection-failed', message: expect.stringMatching(/^연결 실패/) } });
  });

  it('explains how to install the CLI when it is missing', async () => {
    const cli = await createFakeCli('');
    for (const executable of [null, `${cli.executable}-missing`]) {
      const result = await advisorFor(cli, { executable }).analyze(context);
      expect(result).toMatchObject({ error: { code: 'missing-key', message: expect.stringContaining('설치') } });
    }
  });

  it('asks for an update when the CLI does not know an option', async () => {
    const cli = await createFakeCli('', "console.error(\"error: unknown option '--safe-mode'\"); process.exit(1);");
    expect(await advisorFor(cli).analyze(context))
      .toMatchObject({ error: { code: 'missing-key', message: expect.stringContaining('claude update') } });
  });
});

describe('errors', () => {
  const failed = (result: string, extra: object = {}): object =>
    ({ type: 'result', subtype: 'success', is_error: true, stop_reason: 'stop_sequence', result, ...extra });
  const assistant = (error: string): object => ({ type: 'assistant', error, message: { content: [] } });

  const cases: readonly [string, AiErrorCode, readonly object[]][] = [
    ['not logged in', 'missing-key', [assistant('authentication_failed'), failed('Not logged in · Please run /login')]],
    ['login without a category', 'missing-key', [failed('Not logged in · Please run /login')]],
    ['expired login', 'missing-key', [failed('API Error', { api_error_status: 401 })]],
    ['usage limit', 'rate-limited', [assistant('rate_limit'), failed("You've hit your session limit · resets 3pm")]],
    ['usage limit without a category', 'rate-limited', [failed("You've hit your weekly limit")]],
    ['billing', 'no-credit', [assistant('billing_error'), failed('Credit balance is too low')]],
    ['refusal', 'refused', [failed('API Error: unable to respond', { stop_reason: 'refusal' })]],
    ['network', 'connection-failed', [assistant('unknown'), failed('API Error: Unable to connect to API (ConnectionRefused)')]],
    ['server', 'connection-failed', [assistant('server_error'), failed('API Error: 529 Overloaded', { api_error_status: 529 })]],
    ['unavailable model', 'invalid-key', [assistant('model_not_found'), failed('model may not exist')]],
    ['request too large', 'attachment-unreadable', [assistant('invalid_request'), failed('Request too large', { api_error_status: 413 })]],
    ['bad image', 'attachment-unreadable', [assistant('invalid_request'), failed('Could not process image', { api_error_status: 400 })]],
    ['long prompt', 'invalid-response', [assistant('invalid_request'), failed('Prompt is too long', { api_error_status: 400 })]],
    ['schema retries', 'invalid-response', [{ type: 'result', subtype: 'error_max_structured_output_retries', is_error: true, errors: ['x'] }]],
    ['no structured output', 'invalid-response', [{ ...successResult(undefined), stop_reason: 'end_turn' }]],
    ['wrong structure', 'invalid-response', [successResult({ symptoms: [] })]],
  ];

  it.each(cases)('maps %s to %s', async (_name, code, lines) => {
    const result = await analyzeWith(emitting(...lines));
    expect(result).toMatchObject({ ok: false, error: { code } });
    if (!result.ok && code === 'connection-failed') expect(result.error.message).toMatch(/^연결 실패/);
  });

  it.each<[string, AiErrorCode]>([
    ['max_tokens', 'invalid-response'],
    ['model_context_window_exceeded', 'invalid-response'],
    ['schema_enforcement_failed', 'invalid-response'],
    ['refusal', 'refused'],
  ])('discards structured output when the reply stops with %s', async (stopReason, code) => {
    const reply = { ...successResult(analysisReply), stop_reason: stopReason };
    expect(await analyzeWith(emitting(reply))).toEqual({ ok: false, error: errorForStopReason(stopReason) });
    expect(errorForStopReason(stopReason)?.code).toBe(code);
  });

  it('tells the user to log in from the terminal', async () => {
    expect(await analyzeWith(emitting(failed('Not logged in · Please run /login'))))
      .toMatchObject({ error: { message: expect.stringMatching(/터미널.*claude.*로그인/) } });
  });

  it('ignores lines that are not JSON', async () => {
    expect((await analyzeWith(`console.log('notice'); ${emitting(successResult(analysisReply))}`)).ok).toBe(true);
  });
});
