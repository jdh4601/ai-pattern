import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createFileNotes } from '../../electron/file-notes';
import { patternEngine as engine } from '../core';
import { block, dxf, line, poly, unwrap, type Pair } from '../core/sample';
import { grainReversed, rotated, templateText } from '../core/testing-templates';
import type { OpenOptions, PatternPiece, UpDirection } from '../shared/pattern';
import { splitBlock } from './m0-dxf';

const nameOf = ({ x, y }: { x: number; y: number }): UpDirection =>
  (Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'up' : 'down');

function sizesOf(text: string, base: OpenOptions) {
  const opened = engine.open(text, base);
  return opened.ok ? opened.value.pattern.sizes : opened.error.sizes!;
}

const FILES = [
  'A232F4ORU001.dxf', 'GLX4802S19_AAMA.DXF', 'GMH1006F18_AAMA.DXF', 'GMX1016S18_AAMA.DXF', 'GMX1416S18_AAMA.DXF',
  'MEN_CLASSIC_TEE.DXF', 'ORILEGWB_AAMA.DXF', 'SS17_M_POLO_REG_ASTM.DXF', 'clo-pattern.dxf', 'clo2-pattern.dxf',
];

// One size is drawn upside down with its grain arrow unchanged. The answer for another size must not be carried over.
test.each(FILES)('%s — 거꾸로 그린 사이즈에 다른 사이즈의 답을 잘못 이어 쓰지 않는다', file => {
  const source = templateText(file);
  const base: OpenOptions = file.startsWith('clo2') ? { units: 'cm' } : {};
  const sizes = sizesOf(source, base);
  if (sizes.length < 2) return;
  const [first, last] = [sizes[0]!, sizes.at(-1)!];
  const answered = unwrap(engine.open(source, { ...base, size: first })).pattern.pieces;
  const other = unwrap(engine.open(source, { ...base, size: last })).pattern.pieces;
  const wrong: string[] = [];
  for (const piece of answered) {
    const twin = other.find(p => p.name === piece.name);
    if (!twin?.up) continue;
    const original = splitBlock(source, twin.id).text;
    const turned = source.replace(original, grainReversed(rotated(original, 2)));
    const pieceUp = { [piece.id]: nameOf(piece.up!) };
    const seen = unwrap(engine.open(turned, { ...base, size: last, pieceUp })).pattern.pieces.find(p => p.id === twin.id);
    // In the turned block the real top points the other way.
    if (seen?.upSource === 'user' && seen.up!.x * twin.up.x + seen.up!.y * twin.up.y > 0) wrong.push(twin.name);
  }
  expect(wrong).toEqual([]);
});

const HIP: readonly Pair[] = [[50, 700], [350, 700], [400, 500], [360, 220], [390, 45], [314, 15], [200, 0], [86, 15], [10, 45], [40, 220], [0, 500]];
const skirt = (name: string, size = 'M') => block(name, size, [...poly(1, HIP), ...line(7, [200, 500], [200, 300])]);
/** Whether the waist at the top of this drawing would be taken for the hem. */
const cutsWaist = (piece: PatternPiece) => !piece.blocked && piece.canChangeLength === true && piece.up!.y < 0;

test.each(['11', 'Front', 'Back', 'Pocket', 'Skirt_Front'])('엉덩이가 가장 넓은 머메이드 %s — 묻지 않고 허리를 자르지 않는다', name => {
  const [piece] = unwrap(engine.open(dxf(skirt(name)))).pattern.pieces;
  expect(cutsWaist(piece!)).toBe(false);
});

// A file with one trouser piece gives every unnamed piece the kind "lower".
test.each(['11', 'Pocket'])('바지 조각이 같은 파일에 있어도 %s 머메이드의 허리를 자르지 않는다', name => {
  const trousers = block('Pants', 'M', [...poly(1, [[0, 0], [200, 0], [220, 900], [0, 900]]), ...line(7, [100, 300], [100, 600])]);
  const piece = unwrap(engine.open(dxf([...trousers, ...skirt(name)]))).pattern.pieces.find(p => p.name === name)!;
  expect(cutsWaist(piece)).toBe(false);
});

test('예전 형식으로 저장한 답은 그대로 적용되고, 같은 모양의 다른 사이즈에 이어진다', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'qa-old-notes-'));
  try {
    const fingerprint = 'a'.repeat(64);
    await writeFile(join(folder, `${fingerprint}.json`), JSON.stringify({ version: 1, pieceUp: { '11_M': 'up' }, later: true }));
    const pieceUp = await createFileNotes(folder).directions(fingerprint);
    const source = dxf([...skirt('11', 'M'), ...skirt('11', 'L')]);
    for (const size of ['M', 'L']) {
      const [piece] = unwrap(engine.open(source, { size, pieceUp })).pattern.pieces;
      expect([piece!.upSource, piece!.up!.y]).toEqual(['user', 1]);
    }
    // An answer given for a size itself wins over the one of another size.
    const [large] = unwrap(engine.open(source, { size: 'L', pieceUp: { ...pieceUp, '11_L': 'down' } })).pattern.pieces;
    expect(large!.up!.y).toBe(-1);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('답이 사이즈끼리 다르면 셋째 사이즈에는 이어 쓰지 않고 다시 묻는다', () => {
  const source = dxf([...skirt('11', 'M'), ...skirt('11', 'L'), ...skirt('11', 'XL')]);
  const [piece] = unwrap(engine.open(source, { size: 'XL', pieceUp: { '11_M': 'up', '11_L': 'down' } })).pattern.pieces;
  expect(piece!.blocked?.kind).toBe('direction');
});
