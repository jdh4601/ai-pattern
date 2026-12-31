import type { PatternPiece, PatternSession, Point } from '../shared/pattern';
import { parseDxf } from './dxf/document';
import { dot } from './geometry';
import { patternEngine as engine } from './index';
import { block, dxf, jacket, line, poly, unwrap, type Pair } from './sample';
import { mixedJacket } from '../qa/m0-dxf';
import { grainReversed, openConfirmed, openTemplate, pieceEnding, rotated, templateText } from './testing-templates';

const EDITABLE = [
  ['GLX4802S19_AAMA.DXF', 'SLO'], ['GMX1016S18_AAMA.DXF', 'FR'], ['GMX1416S18_AAMA.DXF', 'BK'], ['MEN_CLASSIC_TEE.DXF', 'TEEFR'],
  ['ORILEGWB_AAMA.DXF', 'LL'], ['SS17_M_POLO_REG_ASTM.DXF', 'SL1'],
] as const;
const shorten = (session: PatternSession, piece: PatternPiece, mm = -15) =>
  engine.preview(session, { kind: 'change-length', mm, pieceNames: [piece.name] });
const isUp = (up: Point | undefined, expected: Point) => up !== undefined && dot(up, expected) > 0.999;

/** The pattern maker confirmed that these pieces point up (rounds/plan-maker.md). The others look alike both ways. */
const PROVEN: readonly (readonly [string, readonly string[]])[] = [
  ['GLX4802S19_AAMA.DXF', ['SLS', 'SLO', 'SLL']],
  ['GMH1006F18_AAMA.DXF', ['FBK', 'FFR', 'FSL', 'FLS']],
  ['GMX1016S18_AAMA.DXF', ['FR', 'BK', 'SS', 'SS1']],
  ['GMX1416S18_AAMA.DXF', ['FR', 'BK', 'SS', 'SS1']],
  ['MEN_CLASSIC_TEE.DXF', ['TEEFR', 'TEEBK', 'SL1', 'SL FR', 'SL BK']],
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

test.each([['A232F4ORU001.dxf', ['SL_selffabric_3', 'SL_selffabric_1', 'FR_selffabric_1', 'BK_selffabric_1']]] as const)(
  '%s: the upright pieces are still up', (file, endings) => {
    const session = openTemplate(file);
    for (const ending of endings) expect(session.pattern.pieces.find(({ name }) => name.endsWith(ending))).toMatchObject({ up: { x: 0, y: 1 }, upSource: expect.stringMatching(/^(neck|shape)$/) });
  });

test.each(EDITABLE)('%s: shortening %s moves the hem and keeps the upper part', (file, ending) => {
  const before = openConfirmed(templateText(file));
  const piece = pieceEnding(before, ending);
  const { after } = unwrap(shorten(before, piece));
  const next = pieceEnding(after, ending);
  const xs = piece.outline.map(({ x }) => x);
  const [low, high] = [Math.min(...xs), Math.max(...xs)];
  piece.outline.forEach((p, i) => {
    if (p.x >= low + 0.5 * (high - low)) expect(next.outline[i]).toEqual(p);
    if (p.x <= low + 0.1) expect(next.outline[i]!.x - p.x).toBeCloseTo(15, 2);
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
    const session = openConfirmed(rotated(templateText(file), turns));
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
  const { after } = unwrap(shorten(told, told.pattern.pieces[0]!, -20));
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

test.each(['A232F4ORU001.dxf', 'clo-pattern.dxf'])('%s: no piece can be changed when the whole drawing is upside down', (file) => {
  const { pieces } = unwrap(engine.open(grainReversed(rotated(templateText(file), 2)))).pattern;
  expect(pieces.filter(({ canChangeLength }) => canChangeLength).map(({ name }) => name)).toEqual([]);
});

const SHIRT_TAIL: readonly Pair[] = [[0, 0], [60, 20], [150, 90], [150, 450], [120, 600], [70, 640], [0, 600]];
test('a rounded hem that is drawn upright on its own does not prove which end is up', () => {
  const turned = SHIRT_TAIL.map(([x, y]): Pair => [x, 640 - y]);
  for (const outline of [SHIRT_TAIL, turned]) {
    expect(drawing([[50, 100], [50, 400]], outline, 'Shirt_Front').pattern.pieces[0]).toMatchObject({ upSource: 'guess' });
  }
});

test('the plain pieces of an upright garment are trusted because another piece proves that it is upright', () => {
  const sources = Object.fromEntries(unwrap(engine.open(jacket())).pattern.pieces.map(({ name, upSource }) => [name, upSource]));
  expect(sources).toMatchObject({ Body_Back: 'shape', Body_Front: 'convention', Body_Panel: 'convention' });
});

// A flared skirt: a straight waist at the right and a wide curved hem at the left.
const SKIRT: readonly Pair[] = [[600, 100], [600, 320], [60, 420], [15, 320], [0, 210], [15, 100], [60, 0]];
test.each(['Skirt_Front', 'SKIRT BK', '치마 앞판', 'Demo FR', 'Part'])('the waist of a flared skirt named %s is not taken for its hem', (name) => {
  for (const grain of [[[200, 210], [400, 210]], [[400, 210], [200, 210]]] as const) {
    expect(drawing(grain, SKIRT, name).pattern.pieces[0]!.upSource).toBe('guess');
  }
});

const roundEnded = (width: number): Pair[] => {
  const inset = (400 - width) / 2;
  return [[inset, 0], [400 - inset, 0], [400, 555], [320, 585], [200, 600], [80, 585], [0, 555]];
};
const PATCH: readonly Pair[] = [[0, 0], [150, 0], [150, 130], [140, 155], [75, 170], [10, 155], [0, 130]];
test.each([
  ['Demo FR', roundEnded(360)], ['Part', roundEnded(360)], ['Part', roundEnded(400)], ['Patch Pocket', PATCH], ['Part', PATCH],
] as const)('a straight end of %s is not its hem when the other end has no neck, armhole, cap or crotch', (name, outline) => {
  expect(drawing([[75, 30], [75, 120]], outline, name).pattern.pieces[0]!.upSource).toBe('guess');
});

test('a direction that only another piece suggests must be confirmed before any change', () => {
  const session = unwrap(engine.open(jacket()));
  const front = session.pattern.pieces.find(({ name }) => name === 'Body_Front')!;
  expect(front).toMatchObject({ up: { x: 0, y: 1 }, upSource: 'convention', blocked: { kind: 'direction' } });
  expect(front.canChangeLength).toBeUndefined();
  expect(engine.preview(session, { kind: 'change-armhole', basis: 'depth', mm: 10 }).ok).toBe(false);
  const confirmed = unwrap(engine.open(jacket(), { pieceUp: { Body_Front_M: 'up' } })).pattern.pieces.find(({ name }) => name === 'Body_Front')!;
  expect(confirmed).toMatchObject({ upSource: 'user', canChangeLength: true });
});

test('a front that the user turned over stays right through a save, and without that answer it is refused', () => {
  const pieceUp = { Body_Front_M: 'down', Body_Panel_M: 'up' } as const;
  const change = { kind: 'change-length', mm: -30, pieceNames: ['Body_Front', 'Body_Back', 'Body_Panel'] } as const;
  const shortenTwice = (source: string) => {
    const save = (text: string) => unwrap(engine.exportDxf(unwrap(engine.preview(unwrap(engine.open(text, { pieceUp })), change)).after));
    return { once: save(source), twice: save(save(source)) };
  };
  const { once, twice } = shortenTwice(mixedJacket());
  const { outline } = pieceEnding(unwrap(engine.open(twice)), 'Body_Front');
  expect([outline[0]!.y, outline[10]!.y]).toEqual([-740, -60]);
  expect(engine.preview(unwrap(engine.open(once)), change)).toMatchObject({ error: { message: expect.stringContaining('위아래') } });
});

test.each([[0.85, 1], [0.95, 1], [0.85, 0.5]])('a flared skirt named only Front with a waist of %d is not cut at the waist (half: %d)', (waist, part) => {
  const half = part === 0.5, x = (share: number) => 200 + 200 * share;
  const right = [[x(waist), 600], [x(0.65), 220], [x(1), 45], [x(0.6), 15], [200, 0]] as const;
  const left = half ? [[200, 600]] as const : [...right].slice(0, -1).reverse().map(([a, b]) => [400 - a, b] as const);
  const points = [...right, ...left].map(([a, b]): Pair => [a, b]);
  const source = dxf(block('Front', 'M', [...poly(1, points), ...line(7, [250, 500], [250, 300])]));
  const [piece] = unwrap(engine.open(source)).pattern.pieces;
  expect(piece!.canChangeLength && piece!.up!.y < 0).toBeFalsy();
});

/** A skirt with a straight waist at the top of the drawing. Its hem is rounded and its sides are waisted, but nothing shows which end is up. */
const skirt = (waist: number, hip: number, knee: number, hem: number, isHalf: boolean): Pair[] => {
  const right: Pair[] = [[200 + waist / 2, 700], [200 + hip / 2, 500], [200 + knee / 2, 220], [200 + hem / 2, 45], [200 + 0.3 * hem, 15], [200, 0]];
  const left: Pair[] = isHalf ? [[200, 700]] : right.slice(0, -1).reverse().map(([x, y]): Pair => [400 - x, y]);
  return [...right, ...left];
};

test('a skirt whose sides alone curve inwards is never cut at the waist', () => {
  const wrong: string[] = [];
  for (const waist of [240, 300, 340, 380, 400]) for (const hip of [380, 400, 440]) for (const knee of [240, 300, 360]) {
    for (const hem of [340, 396, 420, 480]) for (const isHalf of [false, true]) for (const name of ['Front', '11']) {
      const session = unwrap(engine.open(dxf(block(name, 'M', [...poly(1, skirt(waist, hip, knee, hem, isHalf)), ...line(7, [230, 500], [230, 300])]))));
      const piece = session.pattern.pieces[0]!;
      if (piece.canChangeLength && piece.up!.y < 0) wrong.push([waist, hip, knee, hem, isHalf, name].join('/'));
    }
  }
  expect(wrong).toEqual([]);
});

test.each(['clo-pattern.dxf', 'clo2-pattern.dxf'])('the unnamed pieces of %s are suggested by their own drawing and must be confirmed', (file) => {
  const options = file.startsWith('clo2') ? { units: 'cm' } as const : {};
  const { pieces } = openTemplate(file, options).pattern;
  const hints = Object.fromEntries(pieces.map(({ name, upHint }) => [name.replace(/_.*/, ''), upHint]));
  expect(hints).toEqual({ 11: 'shape', 7: 'shape', 36: 'shape', 37: 'shape', 38: 'shape', 39: 'shape', Pattern2D: 'grainline' });
  for (const piece of pieces) expect(piece).toMatchObject({ upSource: 'guess', blocked: { kind: 'direction' } });
  const pieceUp = Object.fromEntries(pieces.map(({ id }) => [id, 'up' as const]));
  const confirmed = openTemplate(file, { ...options, pieceUp }).pattern.pieces;
  expect(confirmed.filter(({ canChangeLength, name }) => canChangeLength && !name.startsWith('Pattern2D')).map(({ name }) => name).sort()).toEqual(['11', '36', '37', '38', '39', '7']);
  expect(confirmed.some(({ upHint }) => upHint)).toBe(false);
});

test('a grainline is no hint next to a piece whose shape shows that its grainline points down', () => {
  const session = unwrap(engine.open(grainReversed(templateText('clo-pattern.dxf'))));
  expect(session.pattern.pieces.map(({ upHint }) => upHint)).toEqual(session.pattern.pieces.map(() => undefined));
});
