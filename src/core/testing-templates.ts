import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { OpenOptions, PatternPiece, PatternSession, UpDirection } from '../shared/pattern';
import { dot } from './geometry';
import { open } from './open';
import { DIRECTIONS } from './orientation';
import { unwrap } from './sample';

const folder = path.join(__dirname, '../../templates');

export const templateText = (name: string): string => readFileSync(path.join(folder, name), 'latin1');
export const openTemplate = (name: string, options?: OpenOptions): PatternSession => unwrap(open(templateText(name), options));
const shownUp = ({ up }: PatternPiece): UpDirection =>
  (Object.keys(DIRECTIONS) as UpDirection[]).find((name) => up && dot(DIRECTIONS[name], up) > 0.999) ?? 'up';
/** Confirms every direction that the app only suggests, as the user does in one step. */
export function openConfirmed(source: string, options: OpenOptions = {}): PatternSession {
  const { pattern } = unwrap(open(source, options));
  const suggested = pattern.pieces.filter(({ upSource, upHint }) => upSource === 'convention' || upHint).map((piece) => [piece.id, shownUp(piece)] as const);
  return unwrap(open(source, { ...options, pieceUp: { ...Object.fromEntries(suggested), ...options.pieceUp } }));
}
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

/** Swaps the ends of every grainline, so that its arrow points the other way. */
export function grainReversed(text: string): string {
  const lines = text.split(/\r?\n/);
  const isLine = (i: number) => lines[i]?.trim() === '0' && lines[i + 1]?.trim() === 'LINE';
  for (let start = 0; start < lines.length; start += 2) {
    if (!isLine(start)) continue;
    const at = new Map<string, number>();
    for (let i = start + 2; i < lines.length && lines[i]!.trim() !== '0'; i += 2) at.set(lines[i]!.trim(), i + 1); // in range by the loop
    if (lines[at.get('8') ?? -1]?.trim() !== '7') continue;
    for (const [from, to] of [['10', '11'], ['20', '21']] as const) {
      const [a, b] = [at.get(from), at.get(to)];
      if (a !== undefined && b !== undefined) [lines[a], lines[b]] = [lines[b]!, lines[a]!];
    }
  }
  return lines.join('\r\n');
}
