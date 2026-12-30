import type { PatternPiece, PatternSession, Point } from '../shared/pattern';
import { parseDxf } from './dxf/document';
import { dot } from './geometry';
import { patternEngine as engine } from './index';
import { block, dxf, line, poly, unwrap, type Pair } from './sample';
import { openTemplate, pieceEnding, rotated, templateText } from './testing-templates';

const EDITABLE = [
  ['GLX4802S19_AAMA.DXF', 'SLO'], ['GMX1016S18_AAMA.DXF', 'FR'], ['GMX1416S18_AAMA.DXF', 'BK'], ['MEN_CLASSIC_TEE.DXF', 'TEEFR'],
  ['ORILEGWB_AAMA.DXF', 'LL'], ['SS17_M_POLO_REG_ASTM.DXF', 'SL1'],
] as const;
const shorten = (session: PatternSession, piece: PatternPiece, mm = -20) =>
  engine.preview(session, { kind: 'change-length', mm, pieceNames: [piece.name] });
const isUp = (up: Point | undefined, expected: Point) => up !== undefined && dot(up, expected) > 0.999;

/** The pattern maker confirmed that these pieces point up (rounds/plan-maker.md). The others look alike both ways. */
const PROVEN: readonly (readonly [string, readonly string[]])[] = [
  ['GLX4802S19_AAMA.DXF', ['SLS', 'SLO', 'SLL']],
  ['GMH1006F18_AAMA.DXF', ['FBK', 'FFR', 'FSL', 'FLS']],
  ['GMX1016S18_AAMA.DXF', ['FR', 'BK', 'SS', 'SS1']],
  ['GMX1416S18_AAMA.DXF', ['FR', 'BK', 'SS', 'SS1']],
  ['MEN_CLASSIC_TEE.DXF', ['TEEFR', 'TEEBK', 'SL1', 'SL FR', 'SL BK']],
  ['ORILEGWB_AAMA.DXF', ['LL']],
  ['SS17_M_POLO_REG_ASTM.DXF', ['FR', 'BK', 'SL1']],
];
test.each(PROVEN)('%s: the shapes prove that %j point to the right, and the rest must be confirmed', (file, endings) => {
  const { pieces } = openTemplate(file).pattern;
  for (const piece of pieces.filter(({ kind }) => kind !== 'collar')) {
    const isProven = endings.some((ending) => piece.name.endsWith(ending));
    expect([piece.name, isUp(piece.up, { x: 1, y: 0 }), piece.upSource, piece.canChangeLength])
      .toEqual([piece.name, true, isProven ? expect.stringMatching(/^(neck|shape)$/) : 'guess', isProven && !piece.blocked ? true : undefined]);
  }
});

test.each([['clo-pattern.dxf', ['11', '7', '36', '37', '38', '39']], ['A232F4ORU001.dxf', ['SL_selffabric_3', 'SL_selffabric_1', 'FR_selffabric_1', 'BK_selffabric_1']]] as const)(
  '%s: the upright pieces are still up', (file, endings) => {
    const session = openTemplate(file);
    for (const ending of endings) expect(session.pattern.pieces.find(({ name }) => name.endsWith(ending))).toMatchObject({ up: { x: 0, y: 1 }, upSource: expect.stringMatching(/^(neck|shape)$/) });
  });

test.each(EDITABLE)('%s: shortening %s moves the hem and keeps the upper part', (file, ending) => {
  const before = openTemplate(file);
  const piece = pieceEnding(before, ending);
  const { after } = unwrap(shorten(before, piece));
  const next = pieceEnding(after, ending);
  const xs = piece.outline.map(({ x }) => x);
  const [low, high] = [Math.min(...xs), Math.max(...xs)];
  piece.outline.forEach((p, i) => {
    if (p.x >= low + 0.5 * (high - low)) expect(next.outline[i]).toEqual(p);
    if (p.x <= low + 0.1) expect(next.outline[i]!.x - p.x).toBeCloseTo(20, 2);
  });
  expect(next.grainline).toEqual(piece.grainline);
  expect(engine.exportDxf(after).ok).toBe(true);
});

test('only the changed piece of a sideways drawing is written', () => {
  const before = openTemplate('SS17_M_POLO_REG_ASTM.DXF');
  const piece = pieceEnding(before, 'SL1');
  const { after } = unwrap(shorten(before, piece));
  const [old, next] = [unwrap(parseDxf(before.source)), unwrap(parseDxf(after.source))];
  const changed = old.blocks.filter((b, i) => JSON.stringify(b) !== JSON.stringify(next.blocks[i])).map(({ id }) => id);
  expect(changed).toEqual([piece.id]);
});

test.each([1, 2, 3])('the hem is found again after %d quarter turns', (turns) => {
  const ups: Point[] = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
  for (const [file, ending] of EDITABLE) {
    const session = unwrap(engine.open(rotated(templateText(file), turns)));
    const piece = pieceEnding(session, ending);
    expect([file, isUp(piece.up, ups[turns]!)]).toEqual([file, true]);
    expect(shorten(session, piece).ok).toBe(true);
  }
});

const HALF: readonly Pair[] = [[0, 0], [0, 400], [300, 400], [500, 380], [480, 300], [520, 150], [540, 0]];
const drawing = (grain: readonly [Pair, Pair], outline = HALF, name = 'Demo FR') =>
  unwrap(engine.open(dxf(block(name, 'M', [...poly(1, outline), ...line(7, ...grain)]))));

test('an arrow against the shape of the piece is not trusted', () => {
  const session = drawing([[300, 100], [100, 100]]);
  const piece = session.pattern.pieces[0]!;
  expect(piece.upSource).toBe('guess');
  expect(shorten(session, piece)).toMatchObject({ error: { code: 'invalid-adjustment' } });
});

test('a sideways rectangle on its own needs the user to say which end is up', () => {
  const box: Pair[] = [[0, 0], [400, 0], [400, 60], [0, 60]];
  const session = drawing([[100, 30], [300, 30]], box, 'Loop');
  expect(session.pattern.pieces[0]!.upSource).toBe('guess');
  const told = unwrap(engine.open(session.source, { pieceUp: { Loop_M: 'left' } }));
  expect(told.pattern.pieces[0]).toMatchObject({ up: { x: -1, y: 0 }, upSource: 'user' });
  const { after } = unwrap(shorten(told, told.pattern.pieces[0]!));
  expect(Math.max(...after.pattern.pieces[0]!.outline.map(({ x }) => x))).toBeCloseTo(380, 2);
});

test('the user can turn a piece over although its shape seemed clear, but not one with a measured neck', () => {
  const trousers = openTemplate('GLX4802S19_AAMA.DXF');
  const leg = pieceEnding(trousers, 'SLO');
  const turned = unwrap(engine.open(trousers.source, { pieceUp: { [leg.id]: 'left' } }));
  expect(pieceEnding(turned, 'SLO')).toMatchObject({ up: { x: -1, y: 0 }, upSource: 'user' });
  const polo = openTemplate('SS17_M_POLO_REG_ASTM.DXF');
  const front = pieceEnding(polo, 'FR');
  expect(front.upSource).toBe('neck');
  const kept = unwrap(engine.open(polo.source, { pieceUp: { [front.id]: 'left' } }));
  expect(pieceEnding(kept, 'FR')).toMatchObject({ up: front.up, upSource: 'neck' });
});

test('a change that relies on the user for the direction says which end moved', () => {
  const box: Pair[] = [[0, 0], [400, 0], [400, 60], [0, 60]];
  const { source } = drawing([[100, 30], [300, 30]], box, 'Loop');
  const told = unwrap(engine.open(source, { pieceUp: { Loop_M: 'right' } }));
  expect(unwrap(shorten(told, told.pattern.pieces[0]!)).warnings.join()).toContain('‘Loop’ 조각은 화면에서 아래쪽 끝을 옮겼습니다');
  const trousers = openTemplate('GLX4802S19_AAMA.DXF');
  expect(unwrap(shorten(trousers, pieceEnding(trousers, 'SLO'))).warnings.join()).not.toContain('아래쪽 끝');
});
