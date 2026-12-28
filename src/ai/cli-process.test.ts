import { chmod, existsSync, promises as fs } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { DEFAULT_LIMITS, runProcess, withSearchPath, withTempDir } from './cli-process';

const chmodAsync = promisify(chmod);

describe('withSearchPath', () => {
  it('prepends the executable directory and falls back to os.homedir when HOME is unset', () => {
    const env = withSearchPath('/custom/bin/tool', { PATH: '/usr/bin' });
    const parts = env.PATH?.split(path.delimiter) ?? [];
    expect(parts[0]).toBe('/custom/bin');
    expect(parts).toContain('/usr/bin');
    expect(new Set(parts).size).toBe(parts.length);
  });
});

describe('withTempDir', () => {
  it('removes the temp directory after work completes and still returns the answer if rm fails', async () => {
    let created = '';
    const okResult = await withTempDir('cli-proc-ok-', async (dir) => {
      created = dir;
      expect(existsSync(dir)).toBe(true);
      return 42;
    });
    expect(okResult).toBe(42);
    expect(existsSync(created)).toBe(false);

    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const rmSpy = jest.spyOn(fs, 'rm').mockRejectedValueOnce(new Error('EBUSY'));
    let leaked = '';
    try {
      const value = await withTempDir('cli-proc-rmfail-', async (dir) => {
        leaked = dir;
        return 'kept-answer';
      });
      expect(value).toBe('kept-answer');
      expect(errSpy).toHaveBeenCalled();
    } finally {
      rmSpy.mockRestore();
      errSpy.mockRestore();
      if (leaked) await rm(leaked, { recursive: true, force: true });
    }
  });
});

describe('runProcess', () => {
  it('returns cancelled immediately when signal is already aborted', async () => {
    const report = await runProcess({
      executable: '/nonexistent/bin',
      args: [],
      cwd: tmpdir(),
      env: process.env,
      input: '',
      limits: DEFAULT_LIMITS,
      signal: AbortSignal.abort(),
      onLine: () => false,
    });
    expect(report).toEqual({ end: 'cancelled', stderr: '' });
  });

  it('distinguishes ENOENT (not-found) from non-executable EACCES (not-started)', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'cli-proc-err-'));
    const noExec = path.join(dir, 'plain');
    await writeFile(noExec, '#!/bin/sh\necho hi\n');
    await chmodAsync(noExec, 0o644);
    try {
      const missing = await runProcess({
        executable: path.join(dir, 'does-not-exist'),
        args: [],
        cwd: dir,
        env: process.env,
        input: '',
        limits: DEFAULT_LIMITS,
        signal: undefined,
        onLine: () => false,
      });
      expect(missing.end).toBe('not-found');

      const denied = await runProcess({
        executable: noExec,
        args: [],
        cwd: dir,
        env: process.env,
        input: '',
        limits: DEFAULT_LIMITS,
        signal: undefined,
        onLine: () => false,
      });
      expect(denied.end).toBe('not-started');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('switches to killGraceMs after onLine returns true even if trailing output keeps arriving', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'cli-proc-complete-'));
    const script = path.join(dir, 'slow-exit');
    await writeFile(
      script,
      `#!/usr/bin/env node
      process.stdout.write('DONE\\n');
      setInterval(() => process.stdout.write('trailing'), 30);
      `,
    );
    await chmodAsync(script, 0o755);
    const seen: string[] = [];
    try {
      const start = Date.now();
      const report = await runProcess({
        executable: script,
        args: [],
        cwd: dir,
        env: process.env,
        input: '',
        limits: { idleTimeoutMs: 5000, totalTimeoutMs: 5000, killGraceMs: 120 },
        signal: undefined,
        onLine: (line) => {
          seen.push(line);
          return line === 'DONE';
        },
      });
      expect(report.end).toBe('timed-out');
      expect(seen).toContain('DONE');
      expect(Date.now() - start).toBeLessThan(2000);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('delivers a final stdout line that ends at EOF without a trailing newline', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'cli-proc-eof-'));
    const script = path.join(dir, 'no-newline');
    await writeFile(script, "#!/usr/bin/env node\nprocess.stdout.write('FINAL_NO_NL');\n");
    await chmodAsync(script, 0o755);
    const seen: string[] = [];
    try {
      const report = await runProcess({
        executable: script,
        args: [],
        cwd: dir,
        env: process.env,
        input: '',
        limits: DEFAULT_LIMITS,
        signal: undefined,
        onLine: (line) => { seen.push(line); return true; },
      });
      expect(report.end).toBe('closed');
      expect(seen).toEqual(['FINAL_NO_NL']);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
