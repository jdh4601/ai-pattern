import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

import { ok } from '../shared/result';
import { deniedFolders, sendWithAgyCli } from './agy-cli';
import type { AgyCliOptions } from './agy-cli';
import { agyFailure, agyResult, agySuccess, createFakeAgy } from './agy-testing';
import { temporaryRoot } from './cli-process';
import { isRunning, waitUntil } from './cli-testing';
import { ANALYSIS_FORMAT } from './contract';
import type { ModelRequest } from './request';

const request: ModelRequest = {
  system: '패턴 전문가 규칙',
  format: ANALYSIS_FORMAT,
  content: [{ type: 'text', text: '카라가 처져요' }],
};
const withImage: ModelRequest = {
  ...request,
  content: [
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AQID' } },
    ...request.content,
  ],
};
const reply = { from: 'gemini' };

const setUp = async (body: string, options: Partial<AgyCliOptions> = {}) => {
  const fake = await createFakeAgy(body);
  const send = sendWithAgyCli({ executable: fake.executable, workingDirectory: fake.directory, env: process.env, killGraceMs: 200, ...options });
  return { ...fake, send };
};
const valueOf = (argv: readonly string[], flag: string): string | undefined => argv[argv.indexOf(flag) + 1];
const folders: string[] = [];
const temporary = async (): Promise<string> => {
  const folder = await mkdtemp(path.join(tmpdir(), 'agy-test-'));
  folders.push(folder);
  return folder;
};
afterAll(() => Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true }))));

describe('request', () => {
  it('asks gemini-helium-medium for structured output and returns it as JSON text', async () => {
    const { send, lastCall } = await setUp(agySuccess(reply));
    expect(await send(request)).toEqual(ok(JSON.stringify(reply)));
    const { argv, schema } = await lastCall();
    expect(valueOf(argv, '--model')).toBe('gemini-helium-medium');
    expect(schema).toMatchObject({ type: 'object' });
  });

  it('passes the prompt through stdin, so that other programs cannot read it from the process list', async () => {
    const { send, lastCall } = await setUp(agySuccess(reply));
    await send(request);
    const { argv, stdin } = await lastCall();
    expect(argv.join(' ')).not.toContain('카라가 처져요');
    const lines = stdin.trim().split('\n');
    expect(lines).toHaveLength(1);
    const { event, message } = JSON.parse(lines[0]!) as { event: string; message: { role: string; content: string } };
    expect({ event, role: message.role }).toEqual({ event: 'user', role: 'user' });
    expect(message.content).toContain('패턴 전문가 규칙');
    expect(message.content).toContain('카라가 처져요');
  });

  it('sends a prompt that is longer than the argument limit of macOS', async () => {
    const { send, lastCall } = await setUp(agySuccess(reply));
    const text = '가'.repeat(1_500_000);
    expect((await send({ ...request, content: [{ type: 'text', text }] })).ok).toBe(true);
    expect((await lastCall()).stdin).toContain(text);
  });

  it('leaves out variables that could switch the account or the endpoint', async () => {
    const env = { ...process.env, GEMINI_API_KEY: 'x', GOOGLE_CLOUD_PROJECT: 'x', AGY_LLM_GATEWAY_MODELS: 'x', ANTHROPIC_API_KEY: 'x', LANG: 'ko_KR.UTF-8' };
    const { send, lastCall } = await setUp(agySuccess(reply), { env });
    await send(request);
    const sent = (await lastCall()).env;
    expect(Object.keys(sent).filter((name) => /^(GEMINI|GOOGLE|AGY|ANTHROPIC)_/.test(name))).toEqual([]);
    expect(sent.LANG).toBe('ko_KR.UTF-8');
  });
});

describe('tools of the agent', () => {
  it('are all denied when nothing has to be read from disk', async () => {
    const { send, lastCall } = await setUp(agySuccess(reply));
    await send(request);
    const { argv, settings } = await lastCall();
    expect(settings?.permissions.allow).toEqual([]);
    for (const rule of ['command(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)', 'mcp(*)']) {
      expect(settings?.permissions.deny).toContain(rule);
    }
    expect(argv).not.toContain('--add-dir');
    expect(argv).not.toContain('--dangerously-skip-permissions');
  });

  it('may only read the folder with the attached images', async () => {
    const { send, lastCall } = await setUp(agySuccess(reply));
    await send(withImage);
    const { argv, settings, stdin } = await lastCall();
    const folder = valueOf(argv, '--add-dir')!;
    expect(stdin).toContain(`${folder}/image-1.png`);
    expect(settings?.permissions.allow).toEqual([`read_file(${folder})`]);
    expect(settings?.permissions.deny).toEqual(expect.arrayContaining(['command(*)', 'read_url(*)', 'mcp(*)', `read_file(${homedir()})`]));
    expect(settings?.permissions.deny).not.toContain('read_file(*)');
  });

  it('does not show its settings or schema to the model', async () => {
    const { send, lastCall } = await setUp(agySuccess(reply));
    await send(withImage);
    const { argv } = await lastCall();
    const folder = valueOf(argv, '--add-dir')!;
    for (const option of ['--settings', '--json-schema']) expect(path.dirname(valueOf(argv, option)!)).not.toBe(folder);
  });

  it('keeps the images outside the denied folder of the user', () => {
    expect(temporaryRoot('/Users/me/tmp', '/Users/me')).toBe('/tmp');
    expect(temporaryRoot('/Users/me/tmp', '/Users/me/')).toBe('/tmp');
    expect(temporaryRoot('/var/folders/x/T', '/Users/me')).toBe('/var/folders/x/T');
    expect(temporaryRoot('/Users/me2/tmp', '/Users/me')).toBe('/Users/me2/tmp');
  });

  it('denies the other shared folders of the system', () => {
    expect(deniedFolders('/private/var/folders/x/images', '/Users/me'))
      .toEqual(expect.arrayContaining(['/private/var/tmp', '/private/var/db', '/private/var/log', '/System']));
  });

  it('never denies the folder that holds the images', () => {
    expect(deniedFolders('/private/tmp/images', '/Users/me')).not.toContain('/private/tmp');
    expect(deniedFolders('/private/tmp/images', '/Users/me')).toContain('/Users/me');
    expect(deniedFolders('/private/var/folders/x/images', '/Users/me')).toContain('/private/tmp');
  });
});

describe('reply', () => {
  it('ignores progress events and lines that are not JSON', async () => {
    const { send } = await setUp(`
      emit({ event: 'init', init: {} });
      fs.writeSync(1, 'loading extensions\\nnull\\n[]\\n');
      emit({ event: 'step_update', step: { status: 'ERROR', error: 'tool failed' } });
      ${agySuccess(reply)}
    `);
    expect(await send(request)).toEqual(ok(JSON.stringify(reply)));
  });

  it('falls back to the plain response when there is no structured output', async () => {
    const { send } = await setUp(agyResult({ status: 'SUCCESS', structured_output: null, response: ' {"a":1}\n' }));
    expect(await send(request)).toEqual(ok('{"a":1}'));
  });

  it('is an error when it is empty', async () => {
    const { send } = await setUp(agyResult({ status: 'SUCCESS', response: ' ' }));
    expect(await send(request)).toMatchObject({ error: { code: 'invalid-response' } });
  });

  it('is an error when the output stops in the middle of the JSON', async () => {
    const { send } = await setUp(`fs.writeSync(1, '{"event":"result","result":{"status":"SUCC');`);
    expect(await send(request)).toMatchObject({ error: { code: 'connection-failed' } });
  });

  it('is used even if the process does not end by itself', async () => {
    const { send, lastCall } = await setUp(`${agySuccess(reply)} setInterval(() => {}, 1000);`);
    expect(await send(request)).toEqual(ok(JSON.stringify(reply)));
    const { pid } = await lastCall();
    await waitUntil(() => !isRunning(pid));
  });
});

describe('errors', () => {
  it.each([
    ['Rate limit exceeded (429)', 'rate-limited'],
    ['RESOURCE_EXHAUSTED: quota exceeded for this model', 'rate-limited'],
    ['Please log in to continue', 'missing-key'],
    ['billing account is disabled', 'no-credit'],
    ['network error: ECONNRESET', 'connection-failed'],
    ['prompt is too long', 'invalid-response'],
    ['something new', 'invalid-response'],
  ])('maps "%s" to %s and names Gemini, not GPT or Codex', async (message, code) => {
    const { send } = await setUp(agyFailure(message));
    const result = await send(request);
    expect(result).toMatchObject({ ok: false, error: { code } });
    expect(JSON.stringify(result)).not.toMatch(/GPT|Codex|OpenAI|Claude Console/);
  });

  it('does not take a warning about the settings for the reason', async () => {
    const { send } = await setUp(`
      fs.writeSync(2, 'warning: Invalid "unsandboxed" permission rules found; they are ignored\\n');
      process.exitCode = 1;
    `);
    expect(await send(request)).toMatchObject({ error: { code: 'connection-failed' } });
  });

  it('reads the reason from stderr when there is no result', async () => {
    const { send } = await setUp(`fs.writeSync(2, 'error: usage limit reached'); process.exitCode = 1;`);
    expect(await send(request)).toMatchObject({ error: { code: 'rate-limited' } });
  });

  it('reports a missing CLI without starting anything', async () => {
    const send = sendWithAgyCli({ executable: null, workingDirectory: tmpdir(), env: process.env });
    expect(await send(request)).toMatchObject({ error: { code: 'missing-key' } });
  });

  it('reports a CLI that has been removed as missing', async () => {
    const send = sendWithAgyCli({ executable: '/nonexistent/agy', workingDirectory: tmpdir(), env: process.env });
    expect(await send(request)).toMatchObject({ error: { code: 'missing-key' } });
  });

  it('reports a file that cannot run as a failed start instead of throwing', async () => {
    const folder = await temporary();
    const executable = path.join(folder, 'agy');
    await writeFile(executable, 'not a program', { mode: 0o644 });
    const send = sendWithAgyCli({ executable, workingDirectory: folder, env: process.env });
    expect(await send(request)).toMatchObject({ error: { code: 'connection-failed' } });
  });
});

describe('cancelling and time limits', () => {
  const HANGING = 'setInterval(() => {}, 1000);';

  it('does not start when the request is already cancelled', async () => {
    const { send } = await setUp(agySuccess(reply));
    expect(await send(request, AbortSignal.abort())).toMatchObject({ error: { code: 'cancelled' } });
  });

  it('ends the process and removes the temporary folder when cancelled', async () => {
    const folder = await temporary();
    const previous = process.env.TMPDIR;
    process.env.TMPDIR = folder;
    try {
      const { send, lastCall } = await setUp(HANGING);
      const controller = new AbortController();
      const pending = send(withImage, controller.signal);
      await waitUntil(async () => lastCall().then(() => true, () => false));
      const { pid } = await lastCall();
      controller.abort();
      expect(await pending).toMatchObject({ error: { code: 'cancelled' } });
      await waitUntil(() => !isRunning(pid));
      expect((await readdir(folder)).filter((name) => name.startsWith('ai-pattern-agy-'))).toEqual([]);
    } finally {
      process.env.TMPDIR = previous;
    }
  });

  it.each([['idleTimeoutMs'], ['totalTimeoutMs']] as const)('stops after %s', async (limit) => {
    // The fake has to start and record itself before the limit, which takes seconds on a busy machine.
    const { send, lastCall } = await setUp(HANGING, { [limit]: 3000 });
    expect(await send(request)).toMatchObject({ error: { code: 'connection-failed', message: expect.stringContaining('Gemini') } });
    const { pid } = await lastCall();
    await waitUntil(() => !isRunning(pid));
  }, 20_000);

  it('works from a folder that has just been created', async () => {
    const workingDirectory = path.join(await temporary(), 'cwd');
    await mkdir(workingDirectory);
    const { send } = await setUp(agySuccess(reply), { workingDirectory });
    expect((await send(request)).ok).toBe(true);
  });
});
