/** M1 round 5: later length changes tell how far the cuff is from the opened drawing, and very short sleeves stay usable. */
import { patternEngine as engine } from '../core';
import { unwrap } from '../core/sample';
import type { PatternPiece, PatternSession, Point } from '../shared/pattern';
import { capGaps, dist, GMX, opened, outlineOf, POLO, sizesOf, underarms, widthIn } from './m1f-r5-helpers';
import { cuffOf } from './m1-r4-length';

const cuffLine = (text: string, piece: PatternPiece, cuff: readonly number[]) => {
  const all = outlineOf(text, piece.id), up = piece.up!, across = (p: Point) => p.x * up.y - p.y * up.x;
  return cuff.map(i => all[i]!).sort((p, q) => across(p) - across(q)).reduce((sum, p, i, list) => (i ? sum + dist(list[i - 1]!, p) : 0), 0);
};
const sleevesOf = (s: PatternSession) => s.pattern.pieces.filter(p => p.kind === 'sleeve');

test.each([POLO, GMX, 'GMX1416S18_AAMA.DXF'])('%s 이어 바꾼 뒤 처음 연 도면과의 부리선 차이가 좌표와 같다', (file) => {
  const problems: string[] = [];
  let told = 0, silent = 0;
  for (const size of [sizesOf(file)[0]!, '50', sizesOf(file).at(-1)!]) {
    const { source, session } = opened(file, size);
    for (const piece of sleevesOf(session)) {
      const cuff = cuffOf(piece, outlineOf(source, piece.id));
      const run = (from: PatternSession, mm: number) => engine.preview(from, { kind: 'change-length', mm, pieceNames: [piece.name] });
      for (const [one, two] of [[-30, 20], [-10, -20], [30, -10], [-20, 20], [-3, -30], [-30, 3], [-10, -10]] as const) {
        const first = run(session, one);
        if (!first.ok) continue;
        const second = run(first.value.after, two);
        if (!second.ok) continue;
        const out = unwrap(engine.exportDxf(second.value.after)), tag = `${size} ${piece.name} ${one}→${two}`;
        const since = cuffLine(out, piece, cuff) - cuffLine(source, piece, cuff);
        const text = second.value.warnings.filter(w => w.includes(`‘${piece.name}’ 기장은`)).join();
        const said = /처음 연 도면의 부리선보다 ([\d.]+)mm (넓|좁)/.exec(text);
        if (said) {
          told += 1;
          if (Math.abs(Number(said[1]) - Math.abs(since)) > 0.2 || (said[2] === '넓') !== since > 0) problems.push(`${tag} 안내 ${said[2]} ${said[1]} 좌표 ${since.toFixed(2)}`);
        } else {
          silent += 1;
          if (Math.abs(since) > 0.2) problems.push(`${tag} 안내 없음 ${since.toFixed(2)} ${text.slice(0, 40)}`);
        }
      }
    }
  }
  process.stderr.write(`SINCE ${file.slice(0, 7)} 안내 ${told} 차이 없음 ${silent}\n`);
  expect(problems.slice(0, 8)).toEqual([]);
}, 300_000);

test.each(['56', '70'])('GMX1016 %s에서 30mm 줄인 소매를 다시 수정하고 몸판 품에서 소매산을 맞춘다', (size) => {
  const problems: string[] = [];
  let again = 0, fitted = 0;
  const { session } = opened(GMX, size);
  const names = sleevesOf(session).map(p => p.name), bodies = session.pattern.pieces.filter(p => p.kind === 'front' || p.kind === 'back').map(p => p.name);
  const short = engine.preview(session, { kind: 'change-length', mm: -30, pieceNames: names });
  if (!short.ok) throw new Error(short.error.message);
  const before = short.value.after, source = unwrap(engine.exportDxf(before));
  for (const name of names) {
    for (const mm of [-5, 5, 10, 20]) {
      const result = engine.preview(before, { kind: 'change-length', mm, pieceNames: [name] });
      if (result.ok) again += 1; else problems.push(`${name} ${mm} ${result.error.message}`);
    }
  }
  for (const mm of [3, 5, 10, -3, -5, -10]) {
    const result = engine.preview(before, { kind: 'change-width', part: 'body', basis: 'piece', mm, pieces: bodies.map(pieceName => ({ pieceName, copies: 1 as const })) });
    if (!result.ok) { problems.push(`품 ${mm} ${result.error.message}`); continue; }
    const out = unwrap(engine.exportDxf(result.value.after));
    if (result.value.warnings.some(w => w.includes('소매산을 맞추지'))) problems.push(`품 ${mm} 소매산을 맞추지 않음`);
    for (const { sleeve, gap } of capGaps(source, out, before, names)) {
      fitted += 1;
      if (Math.abs(gap) > 2.005) problems.push(`품 ${mm} ${sleeve} 소매산-암홀 ${gap.toFixed(2)}`);
    }
    for (const name of names) {
      const under = underarms(source, before, name);
      if (under && Math.abs(widthIn(out, under) - widthIn(source, under)) > 0.1) problems.push(`품 ${mm} ${name} 소매통 바뀜`);
    }
  }
  process.stderr.write(`SHORT ${size} 다시 수정 ${again} 소매산 비교 ${fitted}\n`);
  expect(fitted).toBeGreaterThan(0);
  expect(problems.slice(0, 8)).toEqual([]);
}, 300_000);
