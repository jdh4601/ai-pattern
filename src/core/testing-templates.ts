import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { OpenOptions, PatternPiece, PatternSession } from '../shared/pattern';
import { open } from './open';
import { unwrap } from './sample';

const folder = path.join(__dirname, '../../templates');

export const templateText = (name: string): string => readFileSync(path.join(folder, name), 'latin1');
export const openTemplate = (name: string, options?: OpenOptions): PatternSession => unwrap(open(templateText(name), options));
/** Finds the only piece whose name has this ending. */
export function pieceEnding({ pattern }: PatternSession, ending: string): PatternPiece {
  const found = pattern.pieces.filter(({ name }) => name.endsWith(ending));
  if (found.length !== 1) throw new Error(`${found.length} pieces end with ${ending}`);
  return found[0]!; // the length was checked
}

/** Turns every coordinate a quarter turn counterclockwise, `turns` times. */
export function rotated(text: string, turns: number): string {
  const lines = text.split(/\r?\n/);
  const flip = (value: string) => value.trim().startsWith('-') ? value.replace('-', '') : `-${value.trim()}`;
  for (let turn = 0; turn < turns; turn += 1) {
    for (let i = 0; i + 3 < lines.length; i += 2) {
      const [code, next] = [lines[i]!.trim(), lines[i + 2]!.trim()]; // the loop bound keeps both in range
      if (!(code === '10' && next === '20') && !(code === '11' && next === '21')) continue;
      [lines[i + 1], lines[i + 3]] = [flip(lines[i + 3]!), lines[i + 1]!];
      i += 2;
    }
  }
  return lines.join('\r\n');
}
