import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import type { OpenOptions, PatternSession } from '../shared/pattern';
import { open } from './open';
import { unwrap } from './sample';

const directory = '/Users/jayden/Developer/ai-pattern/fixtures/private';
export const privateTest = existsSync(directory) ? test : test.skip;
export function fixture(prefix: string) {
  const name = readdirSync(directory).find(file => file.startsWith(prefix) && /\.dxf$/i.test(file));
  if (!name) throw new Error('Missing DXF: ' + prefix);
  return readFileSync(join(directory, name), 'latin1');
}

export const counts = {
  A232: 6, GLX4802: 3, GMH1006: 6, GMH2446: 10, GMX1016: 10, GMX1416: 10,
  MEN_CLASSIC_TEE: 7, ORILEGWB: 2, SS17: 8, 'clo-': 9, 'clo2-': 9,
};

/** Answers what the app asks the user: the units of the one file in centimetres, or else the first size. */
export function openAnswered(source: string, options: OpenOptions = {}): PatternSession {
  const opened = open(source, options);
  if (opened.ok) return opened.value;
  const { code, sizes } = opened.error;
  if (code === 'unknown-units' && !options.units) return openAnswered(source, { ...options, units: 'cm' });
  if (code === 'size-required' && !options.size && sizes?.[0]) return openAnswered(source, { ...options, size: sizes[0] });
  return unwrap(opened);
}
