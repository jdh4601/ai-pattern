import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test';

export interface RunningApp { app: ElectronApplication; page: Page; folder: string; logPath: string; agyLogPath: string }

/**
 * Use a fresh profile unless a test restarts the app with its own folder. Always use fake CLIs.
 * Gemini is asked first when it is there, so it is left out unless a test is about it.
 */
export async function startApp(previousFolder?: string, hasGemini = false): Promise<RunningApp> {
  const folder = previousFolder ?? await mkdtemp(join(tmpdir(), 'ai-pattern-e2e-'));
  const logPath = join(folder, 'codex.jsonl');
  const agyLogPath = join(folder, 'agy.jsonl');
  const { ANTHROPIC_API_KEY: _key, OPENAI_API_KEY: _openai, ...env } = process.env as Record<string, string>;
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${join(folder, 'profile')}`],
    env: {
      ...env,
      AI_PATTERN_CODEX_PATH: resolve('e2e/support/fake-codex.mjs'),
      FAKE_CODEX_LOG: logPath,
      AI_PATTERN_AGY_PATH: hasGemini ? resolve('e2e/support/fake-agy.mjs') : '',
      FAKE_AGY_LOG: agyLogPath,
    },
  });
  const page = await app.firstWindow();
  // Menu commands reach the page only after it has rendered.
  await page.getByRole('img', { name: '패턴 도면' }).waitFor();
  return { app, page, folder, logPath, agyLogPath };
}

/** The native dialogs cannot be clicked from a test, so their answers are replaced. */
export const answerOpenDialog = (app: ElectronApplication, path: string): Promise<void> =>
  app.evaluate(({ dialog }, filePath) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [filePath] });
  }, path);

export const answerSaveDialog = (app: ElectronApplication, path: string): Promise<void> =>
  app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath });
  }, path);

export const clickMenu = (app: ElectronApplication, label: string): Promise<void> =>
  app.evaluate(({ Menu, BrowserWindow }, text) => {
    const items = Menu.getApplicationMenu()?.items.flatMap((item) => item.submenu?.items ?? []) ?? [];
    const item = items.find((candidate) => candidate.label.startsWith(text));
    if (!item) throw new Error(`No menu item starts with ${text}`);
    item.click(undefined, BrowserWindow.getAllWindows()[0], undefined);
  }, label);
