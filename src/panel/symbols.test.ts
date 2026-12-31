import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SOURCES = /\.(ts|tsx|css|md)$/;

const filesIn = (folder: string): readonly string[] => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
  const path = join(folder, entry.name);
  if (entry.isDirectory()) return filesIn(path);
  return SOURCES.test(entry.name) && !entry.name.includes('.test.') ? [path] : [];
});

// U+2715 is drawn with a fallback font, which also breaks the Korean on the same line into letters.
test('no screen copy uses U+2715', () => {
  const root = join(__dirname, '..', '..');
  const found = ['src', 'electron'].flatMap((folder) => filesIn(join(root, folder)))
    .filter((path) => readFileSync(path, 'utf8').includes('\u2715'));
  expect(found).toEqual([]);
});
