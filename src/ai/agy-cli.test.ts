import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { sendWithAgyCli } from './agy-cli';
import { ANALYSIS_FORMAT } from './contract';
import type { ModelRequest } from './request';

const request: ModelRequest = {
  system: '패턴 전문가 규칙',
  format: ANALYSIS_FORMAT,
  content: [{ type: 'text', text: '카라가 처져요' }],
};

const makeFakeAgy = async (scriptBody: string): Promise<{ dir: string; executable: string }> => {
  const dir = await mkdtemp(path.join(tmpdir(), 'agy-cli-test-'));
  const executable = path.join(dir, 'agy');
  await writeFile(executable, `#!/usr/bin/env node\n${scriptBody}\n`);
  await chmod(executable, 0o755);
  return { dir, executable };
};

describe('sendWithAgyCli', () => {
  it('returns missing-key when agy executable is null', async () => {
    const send = sendWithAgyCli({ executable: null, workingDirectory: tmpdir(), env: process.env });
    expect(await send(request)).toMatchObject({ ok: false, error: { code: 'missing-key' } });
  });

  it('invokes agy with gemini-4-neon-high and extracts structured_output JSON', async () => {
    const fake = await makeFakeAgy(`
      const fs = require('node:fs');
      const args = process.argv.slice(2);
      const model = args[args.indexOf('--model') + 1];
      const schemaPath = args[args.indexOf('--json-schema') + 1];
      const hasSchema = Boolean(schemaPath && fs.existsSync(schemaPath));
      process.stdout.write(JSON.stringify({
        status: 'SUCCESS',
        structured_output: { model, hasSchema, ok: true },
        response: 'ignored when structured_output exists',
      }));
    `);
    try {
      const send = sendWithAgyCli({ executable: fake.executable, workingDirectory: fake.dir, env: process.env });
      const result = await send(request);
      expect(result.ok).toBe(true);
      expect(result.ok && JSON.parse(result.value)).toEqual({
        model: 'gemini-4-neon-high',
        hasSchema: true,
        ok: true,
      });
    } finally {
      await rm(fake.dir, { recursive: true, force: true });
    }
  });

  it('maps rate limit errors cleanly', async () => {
    const fake = await makeFakeAgy(`
      process.stdout.write(JSON.stringify({ status: 'ERROR', error: 'Rate limit exceeded (429)' }));
      process.exit(1);
    `);
    try {
      const send = sendWithAgyCli({ executable: fake.executable, workingDirectory: fake.dir, env: process.env });
      expect(await send(request)).toMatchObject({ ok: false, error: { code: 'rate-limited' } });
    } finally {
      await rm(fake.dir, { recursive: true, force: true });
    }
  });

  it('respects AbortSignal before spawning', async () => {
    const send = sendWithAgyCli({ executable: '/nonexistent/agy', workingDirectory: tmpdir(), env: process.env });
    expect(await send(request, AbortSignal.abort())).toMatchObject({ ok: false, error: { code: 'cancelled' } });
  });
});
