import { readFileSync } from 'node:fs';
import path from 'node:path';

let cachedRules: string | null = null;

/**
 * Loads the mandatory pattern-making domain and geometric integrity rulebook.
 * In development/tests it sits next to this module in `src/ai/pattern-rules.md`;
 * in packaged builds `scripts/build-electron.mjs` copies it next to `dist-electron/main.cjs`.
 */
export const loadPatternRules = (): string => {
  if (cachedRules !== null) return cachedRules;
  const filePath = path.join(__dirname, 'pattern-rules.md');
  const content = readFileSync(filePath, 'utf8').trim();
  if (content === '') {
    throw new Error(`Pattern rulebook at ${filePath} is empty.`);
  }
  cachedRules = content;
  return cachedRules;
};
