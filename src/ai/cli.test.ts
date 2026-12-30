import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { AiErrorCode } from '../shared/ai';
import { err, ok } from '../shared/result';
import { createCliAdvisor } from './advisor';
import type { ReadAttachment } from './attachments';
import type { CliOptions } from './cli';
import {
  agentMessage, createFakeCli, emitting, isRunning, successEvents, turnCompleted, turnFailed, waitUntil,
} from './cli-testing';
import type { FakeCli } from './cli-testing';
import { ANALYSIS_SYSTEM } from './prompt';
import { neckAdviceReply, analysisReply, context, solutionRequest } from './testing';

const noAttachments: ReadAttachment = async () => err({ message: '없는 첨부입니다.' });
const advisorFor = (cli: FakeCli, options: Partial<CliOptions> = {}, readAttachment = noAttachments) =>
  createCliAdvisor({ executable: cli.executable, workingDirectory: cli.directory, env: {}, ...options, readAttachment });

const analyzeWith = async (body: string, options: Partial<CliOptions> = {}) =>
  advisorFor(await createFakeCli(body), options).analyze(context);

const execUsage = { model: 'gpt-6.2-sol', usedTokens: 150, contextWindow: null };

describe('request', () => {
  it('runs codex exec with gpt-6.2-sol, disabled tools, strict schema, and cleans up temp files', async () => {
    const cli = await createFakeCli(emitting(...successEvents(analysisReply)));
    expect(await advisorFor(cli).analyze(context)).toEqual({ ok: true, value: { ...analysisReply, usage: execUsage } });

    const { argv, cwd, stdin, schemaPath, schema } = await cli.lastCall();
    expect(argv.slice(0, 12)).toEqual([
      'exec', '-m', 'gpt-6.2-sol', '-c', 'model_reasoning_effort="high"', '-s', 'read-only',
      '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--no-subagents',
    ]);
    for (const feature of ['shell_tool', 'unified_exec', 'view_image', 'code_mode_host', 'multi_agent_v2', 'apps', 'plugins', 'hooks']) {
      expect(argv).toContain(feature);
    }
    expect(argv).toContain('--json');
    expect(argv.at(-1)).toBe('-');
    expect(cwd).toBe(cli.directory);
    expect(argv.join(' ')).not.toContain(context.question);
    expect(stdin).toContain(ANALYSIS_SYSTEM);
    expect(stdin).toContain(context.question);

    // Schema must be inlined for OpenAI strict mode (no $defs/$ref) and cleaned up afterwards.
    expect(schema).not.toBeNull();
    expect(JSON.stringify(schema)).not.toContain('"$ref"');
    expect(JSON.stringify(schema)).not.toContain('"$defs"');
    expect(schemaPath).not.toBeNull();
    expect(existsSync(schemaPath!)).toBe(false);
  });

  it('adds explicit string types to const/enum nodes in the advice schema', async () => {
    const cli = await createFakeCli(emitting(...successEvents(neckAdviceReply)));
    expect(await advisorFor(cli).propose(solutionRequest)).toEqual({ ok: true, value: { ...neckAdviceReply, usage: execUsage } });

    const { schema } = await cli.lastCall();
    const text = JSON.stringify(schema);
    expect(text).not.toContain('"$ref"');
    expect(text).toContain('"const":"raise-front-neck","type":"string"');
  });

  it('sends images via -i and text/DXF attachments through stdin, then removes temp images', async () => {
    const cli = await createFakeCli(emitting(...successEvents({
      ...analysisReply,
      evidence: [
        { attachmentId: 'photo', note: '사진을 확인했습니다.' },
        { attachmentId: 'memo', note: '메모에 앞목을 올려 달라고 적혀 있습니다.' },
      ],
    })));
    const readAttachment: ReadAttachment = async (id) => id === 'photo'
      ? ok({ kind: 'image', name: '사진.png', mediaType: 'image/png', data: new Uint8Array([1, 2, 3]) })
      : ok({ kind: 'text', name: '메모.txt', text: '앞목을 올려 주세요.' });

    const result = await advisorFor(cli, {}, readAttachment).analyze({ ...context, attachmentIds: ['photo', 'memo'] });
    expect(result.ok).toBe(true);

    const { images, stdin } = await cli.lastCall();
    expect(images).toHaveLength(1);
    expect(images[0]?.base64).toBe('AQID');
    expect(existsSync(images[0]!.path)).toBe(false);
    expect(stdin).toContain('사진.png');
    expect(stdin).toContain('앞목을 올려 주세요.');
  });

  it('extracts PDF text and page images via -i, verifies evidence numbers against extracted PDF text, and never drops a PDF silently', async () => {
    const cli = await createFakeCli(emitting(...successEvents({
      ...analysisReply,
      evidence: [{ attachmentId: 'spec', note: '작업지시서에 앞목 7mm 수정이 적혀 있습니다. 카라 길이는 9876mm입니다.' }],
    })));
    const readPdf: CliOptions['readPdf'] = async (_data, outDir, prefix) => {
      const imagePath = path.join(outDir, `${prefix}-page-1.png`);
      await writeFile(imagePath, new Uint8Array([9, 8, 7]));
      return ok({ pages: [{ pageNumber: 1, text: '앞목 7mm 수정 요청', imagePath }] });
    };
    const readAttachment: ReadAttachment = async () =>
      ok({ kind: 'pdf', name: '작업지시서.pdf', data: new Uint8Array([37, 80, 68, 70]) });

    const result = await advisorFor(cli, { readPdf }, readAttachment).analyze({ ...context, attachmentIds: ['spec'] });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.evidence[0]?.note).toBe('작업지시서에 앞목 7mm 수정이 적혀 있습니다.');
    }

    const { images, stdin } = await cli.lastCall();
    expect(images).toHaveLength(1);
    expect(images[0]?.base64).toBe(Buffer.from([9, 8, 7]).toString('base64'));
    expect(stdin).toContain('작업지시서.pdf');
    expect(stdin).toContain('앞목 7mm 수정 요청');
    expect(existsSync(images[0]!.path)).toBe(false);
  });

  it('stops before calling codex when a PDF cannot be extracted', async () => {
    const cli = await createFakeCli(emitting(...successEvents(analysisReply)));
    const readPdf: CliOptions['readPdf'] = async () =>
      err({ code: 'attachment-unreadable', message: 'PDF를 읽지 못했습니다.' });
    const readAttachment: ReadAttachment = async () =>
      ok({ kind: 'pdf', name: '손상.pdf', data: new Uint8Array([37, 80, 68, 70]) });

    const result = await advisorFor(cli, { readPdf }, readAttachment).analyze({ ...context, attachmentIds: ['bad'] });
    expect(result).toMatchObject({ ok: false, error: { code: 'attachment-unreadable', message: expect.stringContaining('PDF') } });
    await expect(cli.lastCall()).rejects.toThrow();
  });

  it('strips OpenAI/Codex account override environment variables while keeping CODEX_HOME and PATH', async () => {
    const cli = await createFakeCli(emitting(...successEvents(analysisReply)));
    const overrides = {
      OPENAI_API_KEY: 'sk-other',
      OPENAI_BASE_URL: 'http://other.invalid',
      OPENAI_ORG_ID: 'org-1',
      OPENAI_ORGANIZATION: 'org-2',
      OPENAI_PROJECT: 'proj-1',
      OPENAI_CUSTOM_HEADER: 'x-other: 1',
      CODEX_API_KEY: 'codex-key',
      CODEX_OSS_BASE_URL: 'http://oss.invalid',
      CODEX_PROVIDER: 'other',
      ANTHROPIC_API_KEY: 'sk-ant',
      ANTHROPIC_AUTH_TOKEN: 'ant-token',
    };
    const kept = { HOME: '/Users/someone', CODEX_HOME: '/Users/someone/.codex' };
    await advisorFor(cli, { env: { ...overrides, ...kept, PATH: '/usr/bin' } }).analyze(context);
    const { env } = await cli.lastCall();
    for (const name of Object.keys(overrides)) expect(env).not.toHaveProperty(name);
    expect(env.PATH?.split(':')).toEqual([
      cli.directory, '/usr/bin', '/Users/someone/.local/bin', '/Users/someone/.npm-global/bin',
      '/Users/someone/.bun/bin', '/Users/someone/.volta/bin', '/opt/homebrew/bin', '/usr/local/bin',
    ]);
    expect(env).toMatchObject(kept);
  });

  it('picks the final_answer message over earlier commentary and ignores code-mode warnings', async () => {
    const result = await analyzeWith(emitting(
      { type: 'item.completed', item: { id: 'item_0', type: 'error', message: 'Code Mode is unavailable', severity: 'warning' } },
      agentMessage('먼저 도면을 살펴보겠습니다.', 'commentary'),
      agentMessage(JSON.stringify(analysisReply), 'final_answer'),
      turnCompleted(),
    ));
    expect(result).toEqual({ ok: true, value: { ...analysisReply, usage: execUsage } });
  });

  it('does not start the CLI when an attachment cannot be read', async () => {
    const cli = await createFakeCli(emitting(...successEvents(analysisReply)));
    const result = await advisorFor(cli).analyze({ ...context, attachmentIds: ['gone'] });
    expect(result).toMatchObject({ error: { code: 'attachment-unreadable' } });
    await expect(cli.lastCall()).rejects.toThrow();
  });
});

describe('process', () => {
  it('reads JSONL output split in the middle of Korean characters', async () => {
    const output = successEvents(analysisReply).map((e) => JSON.stringify(e)).join('\n') + '\n';
    const result = await analyzeWith(`
      const bytes = Buffer.from(${JSON.stringify(output)});
      let at = 0;
      const next = () => {
        if (at >= bytes.length) return;
        process.stdout.write(bytes.subarray(at, at + 7), () => setImmediate(next));
        at += 7;
      };
      next();`);
    expect(result).toEqual({ ok: true, value: { ...analysisReply, usage: execUsage } });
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
    const result = await analyzeWith("setInterval(() => emit({ type: 'turn.started' }), 50);", { totalTimeoutMs: 1500 });
    expect(result).toMatchObject({ error: { code: 'connection-failed' } });
  });

  it('uses the reply when the process stays open after turn.completed', async () => {
    const result = await analyzeWith(
      `${emitting(...successEvents(analysisReply))} setInterval(() => undefined, 1000);`, { killGraceMs: 100 });
    expect(result.ok).toBe(true);
  });

  it('survives a process that exits without reading its input', async () => {
    const cli = await createFakeCli('', "console.error('unexpected'); process.exit(1);");
    const readLarge: ReadAttachment = async () => ok({ kind: 'text', name: '큰 파일.txt', text: 'x'.repeat(5_000_000) });
    const result = await advisorFor(cli, {}, readLarge).analyze({ ...context, attachmentIds: ['large'] });
    expect(result).toMatchObject({ error: { code: 'connection-failed', message: expect.stringMatching(/^연결 실패/) } });
  });

  it('explains how to install Codex CLI when it is missing', async () => {
    const cli = await createFakeCli('');
    for (const executable of [null, `${cli.executable}-missing`]) {
      const result = await advisorFor(cli, { executable }).analyze(context);
      expect(result).toMatchObject({ error: { code: 'missing-key', message: expect.stringContaining('Codex') } });
    }
  });

  it('asks for an update when the CLI does not know an option', async () => {
    const cli = await createFakeCli('', "console.error(\"error: unexpected argument '--output-schema'\"); process.exit(1);");
    expect(await advisorFor(cli).analyze(context))
      .toMatchObject({ error: { code: 'missing-key', message: expect.stringContaining('업데이트') } });
  });
});

describe('errors', () => {
  const cases: readonly [string, AiErrorCode, readonly object[]][] = [
    ['not logged in', 'missing-key', [turnFailed('Not logged in. Please run codex login')]],
    ['401 unauthorized', 'missing-key', [turnFailed('{"status":401,"error":{"message":"Unauthorized"}}')]],
    ['rate limit', 'rate-limited', [turnFailed('You have hit your usage limit (429)')]],
    ['billing', 'no-credit', [turnFailed('{"error":{"code":"insufficient_quota","message":"quota exceeded"}}')]],
    ['unavailable model', 'invalid-key', [turnFailed('{"status":404,"error":{"code":"model_not_found"}}')]],
    ['refusal', 'refused', [turnFailed('Request refused by safety policy')]],
    ['connection refused (not AI refusal)', 'connection-failed', [turnFailed('connect ECONNREFUSED 127.0.0.1')]],
    ['network', 'connection-failed', [turnFailed('Unable to connect to server (ENOTFOUND)')]],
    ['server error', 'connection-failed', [turnFailed('{"status":503,"error":{"message":"Service overloaded"}}')]],
    ['unsupported image format', 'attachment-unreadable', [turnFailed('invalid_image: image format is not supported')]],
    ['request too large', 'attachment-unreadable', [turnFailed('{"status":413,"error":{"message":"Payload too large"}}')]],
    ['context too long', 'invalid-response', [turnFailed('context_length_exceeded: prompt is too long')]],
    ['context token limit reached', 'invalid-response', [turnFailed('context token limit reached')]],
    ['commentary only without final_answer', 'invalid-response', [agentMessage(JSON.stringify(analysisReply), 'commentary'), turnCompleted()]],
    ['no agent message', 'invalid-response', [turnCompleted()]],
    ['wrong structure', 'invalid-response', [...successEvents({ symptoms: [] })]],
  ];

  it.each(cases)('maps %s to %s', async (_name, code, lines) => {
    const result = await analyzeWith(emitting(...lines));
    expect(result).toMatchObject({ ok: false, error: { code } });
    if (!result.ok && code === 'connection-failed') expect(result.error.message).toMatch(/^연결 실패/);
  });

  it('tells the user to log in with codex login from the terminal', async () => {
    expect(await analyzeWith(emitting(turnFailed('Not logged in'))))
      .toMatchObject({ error: { message: expect.stringMatching(/터미널.*codex login.*로그인/) } });
  });

  it('maps stderr login failure when the process exits before JSONL output', async () => {
    const cli = await createFakeCli('', "console.error('Error: not logged in'); process.exit(1);");
    expect(await advisorFor(cli).analyze(context))
      .toMatchObject({ error: { code: 'missing-key', message: expect.stringContaining('codex login') } });
  });

  it('ignores non-JSON lines printed before JSONL events', async () => {
    expect((await analyzeWith(`console.log('WARNING: notice'); ${emitting(...successEvents(analysisReply))}`)).ok).toBe(true);
  });
});
