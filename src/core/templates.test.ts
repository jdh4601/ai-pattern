import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { open } from './open';

const folder = path.join(__dirname, '../../templates');

/** Written in centimetres although it only says METRIC, so its units must be confirmed (units.test.ts). */
const IN_CENTIMETRES = 'clo2-pattern.dxf';

test.each(readdirSync(folder).filter((name) => name !== IN_CENTIMETRES))('the bundled template %s opens without asking for a size or units', (name) => {
  const opened = open(readFileSync(path.join(folder, name), 'latin1'));
  expect(opened.ok && opened.value.pattern.pieces.length).toBeGreaterThan(0);
});
