import { readFileSync, readdirSync } from 'node:fs';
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

let cachedKnowledge: string | null = null;

/**
 * Every Markdown file in `knowledge/`, in the order of the file names. A new file needs no code.
 * The folder is copied next to `dist-electron/main.cjs` like the rulebook.
 */
export const loadKnowledge = (): string => {
  if (cachedKnowledge !== null) return cachedKnowledge;
  const folder = path.join(__dirname, 'knowledge');
  const names = readdirSync(folder).filter((name) => name.endsWith('.md')).sort();
  cachedKnowledge = names.map((name) => readFileSync(path.join(folder, name), 'utf8').trim()).join('\n\n');
  return cachedKnowledge;
};
