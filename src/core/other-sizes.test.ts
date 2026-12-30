import type { OpenOptions, PatternPiece } from '../shared/pattern';
import { patternEngine as engine } from './index';
import { block, dxf, line, poly, unwrap, type Pair } from './sample';
import { pieceEnding, templateText } from './testing-templates';

const at = (file: string, options: OpenOptions) => unwrap(engine.open(templateText(file), options));
const source = ({ upSource, canChangeLength }: PatternPiece) => [upSource, canChangeLength];

test.each(['42', '48', '54', '70'])('a raglan sleeve of size %s is known by the category of the sample size', (size) => {
  for (const ending of ['SS', 'SS1']) {
    const piece = pieceEnding(at('GMX1416S18_AAMA.DXF', { size }), ending);
    expect(piece.kind).toBe('sleeve');
    expect(source(piece)).toEqual(['shape', true]);
  }
});

test('a direction confirmed in one size counts for the same piece in another size', () => {
  const pieceUp = { 'ORILEG WB LL_36': 'right' } as const;
  expect(source(pieceEnding(at('ORILEGWB_AAMA.DXF', { size: '36' }), ' LL'))).toEqual(['guess', undefined]);
  for (const size of ['36', '26', '40', '52']) expect(source(pieceEnding(at('ORILEGWB_AAMA.DXF', { size, pieceUp }), ' LL'))).toEqual(['user', true]);
});

const OUTLINE: readonly Pair[] = [[0, 0], [300, 0], [320, 500], [250, 560], [60, 560], [-20, 500]];
type Turn = (p: Pair) => Pair;
const same: Turn = ([x, y]) => [x, y], turned: Turn = ([x, y]) => [-x, -y], sideways: Turn = ([x, y]) => [-y, x], mirrored: Turn = ([x, y]) => [x, -y];
/** Size L is a little larger, and drawn as `turn` says. Its grainline can point the other way on its own. */
function twoSizes(turn: Turn, outline = OUTLINE, grain: readonly [Pair, Pair] = [[150, 200], [150, 300]]): string {
  const larger = outline.map(([x, y]) => turn([x * 1.04, y * 1.02]));
  return dxf([...block('Part', 'M', [...poly(1, outline), ...line(7, [150, 200], [150, 300])]), ...block('Part', 'L', [...poly(1, larger), ...line(7, turn(grain[0]), turn(grain[1]))])]);
}
const openLarge = (text: string, pieceUp: OpenOptions['pieceUp']) => unwrap(engine.open(text, { size: 'L', ...(pieceUp ? { pieceUp } : {}) })).pattern.pieces[0]!;

test('an answer is used in a size that is drawn the same way', () => {
  expect(openLarge(twoSizes(same), { Part_M: 'down' })).toMatchObject({ up: { x: 0, y: -1 }, upSource: 'user' });
});

test.each([['turned over', turned], ['sideways', sideways], ['mirrored', mirrored]])('an answer is asked again in a size that is drawn %s', (_, turn) => {
  expect(openLarge(twoSizes(turn), { Part_M: 'up' }).upSource).toBe('guess');
});

test('a grainline that points the other way in another size asks again', () => {
  expect(openLarge(twoSizes(same, OUTLINE, [[150, 300], [150, 200]]), { Part_M: 'up' }).upSource).toBe('guess');
});

test('the answer of the size itself counts more than that of another size', () => {
  expect(openLarge(twoSizes(same), { Part_M: 'up', Part_L: 'down' }).up).toEqual({ x: 0, y: -1 });
});

test('two sizes with opposite answers leave a third one open', () => {
  const sizes = ['M', 'L', 'XL'].flatMap((size) => block('Part', size, [...poly(1, OUTLINE), ...line(7, [150, 200], [150, 300])]));
  const piece = unwrap(engine.open(dxf(sizes), { size: 'XL', pieceUp: { Part_M: 'up', Part_L: 'down' } })).pattern.pieces[0]!;
  expect(piece.upSource).toBe('guess');
});
