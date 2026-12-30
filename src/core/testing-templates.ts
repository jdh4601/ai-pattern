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
