import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { open } from './open';

const folder = path.join(__dirname, '../../templates');

test.each(readdirSync(folder))('the bundled template %s opens without asking for a size or units', (name) => {
  const opened = open(readFileSync(path.join(folder, name), 'latin1'));
  expect(opened.ok && opened.value.pattern.pieces.length).toBeGreaterThan(0);
});
