import { copyFileSync, cpSync, rmSync } from 'node:fs';
import { build } from 'esbuild';

await build({
  entryPoints: { main: 'electron/main.ts', preload: 'electron/preload.ts' },
  outdir: 'dist-electron',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  external: ['electron'],
  logLevel: 'warning',
});

copyFileSync('src/ai/pattern-rules.md', 'dist-electron/pattern-rules.md');
// A file that was renamed or removed must not stay in the app.
rmSync('dist-electron/knowledge', { recursive: true, force: true });
cpSync('src/ai/knowledge', 'dist-electron/knowledge', { recursive: true });
