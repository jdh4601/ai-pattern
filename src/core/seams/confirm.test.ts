import type { PatternSession, SeamKind, SeamPart } from '../../shared/pattern';
import { distance } from '../geometry';
import { patternEngine as engine, seamEngine } from '../index';
import { block, dxf, line, poly, unwrap, type Pair } from '../sample';
import { openConfirmed, openTemplate, pieceEnding, templateText } from '../testing-templates';
import { bendWarnings } from './check';

const { measureSeams, confirmSeam } = seamEngine;
const LEG: readonly Pair[] = [[0, 0], [200, 0], [250, 700], [215, 722], [203, 770], [200, 960], [20, 980]];
const SKIRT: readonly Pair[] = [[0, 0], [300, 0], [260, 400], [240, 600], [0, 600]];
const drawing = (names: readonly string[], outline: readonly Pair[], size = 'M') =>
  names.flatMap((name) => block(name, size, [...poly(1, outline), ...line(7, [120, 100], [120, 500])]));
const openPieces = (names: readonly string[], outline: readonly Pair[]) =>
  unwrap(engine.open(dxf(drawing(names, outline)), { pieceUp: Object.fromEntries(names.map((name) => [`${name}_M`, 'up' as const])) }));
const question = (session: PatternSession, kind: SeamKind) => measureSeams(session).questions.find((item) => item.kind === kind);
/** What the window does with an answer. */
const answered = (session: PatternSession, kind: SeamKind, a: readonly SeamPart[], b: readonly SeamPart[]) =>
  unwrap(engine.open(session.source, { ...session.options, seamPairs: unwrap(confirmSeam(session, kind, a, b)) }));
const clo = () => openConfirmed(templateText('clo-pattern.dxf'));

describe('what the drawing does not prove is asked', () => {
  test('a front and a back leg are a pair', () => {
    const { seams, questions } = measureSeams(openPieces(['Pants Front', 'Pants Back'], LEG));
    expect(seams.map(({ pair }) => pair.kind)).toEqual(['inseam', 'outseam']);
    expect(questions).toEqual([]);
  });

  test.each([[['Pants Front Left', 'Pants Front Right']], [['Pants A', 'Pants B']]])('%j are no proven front and back', (names) => {
    const { seams, questions } = measureSeams(openPieces(names, LEG));
    expect(seams).toEqual([]);
    expect(questions.map(({ kind }) => kind)).toEqual(['inseam', 'outseam']);
    expect(questions[0]!.candidates).toHaveLength(2);
    expect(questions[0]!.options).toHaveLength(1);
  });

  test('the lines of a skirt are candidates for its side seam', () => {
    const { seams, questions } = measureSeams(openPieces(['Skirt Front', 'Skirt Back'], SKIRT));
    expect(seams).toEqual([]);
    expect(questions).toEqual([expect.objectContaining({ kind: 'side', reason: expect.stringMatching(/스커트/) })]);
    expect(questions[0]!.candidates).toHaveLength(4);
  });
});

test('options are pairs of different pieces that fit, the closest first, and none of them is used', () => {
  const session = clo(), side = question(session, 'side')!;
  expect(side.options!.length).toBeGreaterThan(0);
  const gaps = side.options!.map(({ a, b }) => {
    expect(a[0]!.pieceId).not.toBe(b[0]!.pieceId);
    return Math.abs(lengthOf(a[0]!) - lengthOf(b[0]!)) / Math.max(lengthOf(a[0]!), lengthOf(b[0]!));
  });
  expect(gaps).toEqual([...gaps].sort((x, y) => x - y));
  expect(measureSeams(session).seams).toEqual([]);
});
const lengthOf = ({ points }: SeamPart) => points.slice(1).reduce((sum, p, i) => sum + distance(p, points[i]!), 0);

describe('an answer of the user', () => {
  test('becomes a seam and its lines are no longer asked about', () => {
    const before = clo(), { kind, a, b } = question(before, 'side')!.options![0]!;
    const session = answered(before, kind, a, b), { seams } = measureSeams(session);
    expect(seams).toHaveLength(1);
    expect(seams[0]!.pair).toMatchObject({ kind: 'side', isConfirmed: true, a: [{ pieceId: a[0]!.pieceId }], b: [{ pieceId: b[0]!.pieceId }] });
    expect(seams[0]!.length.a).toBeCloseTo(lengthOf(a[0]!), 6);
    const rest = question(session, 'side')?.candidates ?? [];
    expect(rest.some((part) => part.pieceId === a[0]!.pieceId && part.edgeIds.join() === a[0]!.edgeIds.join())).toBe(false);
  });

  test('leaves the questions about other pieces', () => {
    const before = clo(), { questions } = measureSeams(before), { kind, a, b } = questions[0]!.options![0]!;
    const own = (session: PatternSession) => measureSeams(session).questions.filter(({ candidates }) => new Set(candidates.map(({ pieceId }) => pieceId)).size === 1);
    expect(own(before)).toHaveLength(2);
    expect(own(answered(before, kind, a, b))).toEqual(own(before));
    const sleeve = own(before)[0]!.options![0]!;
    expect(own(answered(before, 'underarm', sleeve.a, sleeve.b))).toEqual([own(before)[1]]);
  });

  test('is checked in every later change', () => {
    const names = ['Skirt Front', 'Skirt Back'], before = openPieces(names, SKIRT);
    const edge = (name: string): SeamPart => {
      const piece = before.pattern.pieces.find((item) => item.name === name)!;
      const [first, ...others] = piece.edges.filter(({ points }) => points.some(({ x }) => x > 200) && points.at(-1)!.y !== points[0]!.y);
      expect(others.length).toBeLessThan(2);
      return { pieceId: piece.id, pieceName: name, edgeIds: [first!.id], points: first!.points, copies: 1 };
    };
    const session = answered(before, 'side', [edge('Skirt Front')], [edge('Skirt Back')]);
    const result = unwrap(engine.preview(session, { kind: 'change-length', mm: 20, pieceNames: ['Skirt Front'] }));
    const side = result.seams!.find(({ pair }) => pair.kind === 'side')!;
    expect(Math.abs(side.newGap)).toBeGreaterThan(15);
    expect(side.status).toBe('unresolved');
    expect(result.after.options.seamPairs).toEqual(session.options.seamPairs);
  });

  test('replaces an older answer about the same line', () => {
    const before = openPieces(['Pants A', 'Pants B', 'Pants C'], LEG), { candidates } = question(before, 'inseam')!;
    const first = answered(before, 'inseam', [candidates[0]!], [candidates[1]!]);
    const second = answered(first, 'inseam', [candidates[0]!], [candidates[2]!]);
    expect(second.options.seamPairs).toHaveLength(1);
    expect(measureSeams(second).seams.map(({ pair }) => [pair.a[0]!.pieceName, pair.b[0]!.pieceName])).toEqual([['Pants A', 'Pants C']]);
  });

  test('about an armhole can name the same body for two sleeves', () => {
    const before = clo(), options = question(before, 'armhole-cap')!.options!;
    expect(options.length).toBeGreaterThan(0);
    const { a, b } = options[0]!, session = answered(before, 'armhole-cap', a, b);
    const seam = measureSeams(session).seams.find(({ pair }) => pair.kind === 'armhole-cap')!;
    expect(seam.pair).toMatchObject({ isConfirmed: true, a: [{}, {}], b: [{}] });
    expect(seam.length.ratio).toBeCloseTo(options[0]!.b.reduce((sum, part) => sum + lengthOf(part), 0) / a.reduce((sum, part) => sum + lengthOf(part), 0), 6);
  });

  test('choosing between two collars is enough', () => {
    const before = openTemplate('MEN_CLASSIC_TEE.DXF'), options = question(before, 'neck-collar')!.options!;
    expect(options.length).toBeGreaterThan(0);
    const session = answered(before, 'neck-collar', options[0]!.a, options[0]!.b);
    expect(measureSeams(session).seams.find(({ pair }) => pair.kind === 'neck-collar')?.length.ratio).toBeGreaterThan(0.7);
    expect(question(session, 'neck-collar')).toBeUndefined();
  });

  test('for one size is used for another size that is drawn the same way', () => {
    const wider = LEG.map(([x, y]): Pair => [x * 1.04, y * 1.02]);
    const source = dxf([...drawing(['Pants A', 'Pants B'], LEG), ...drawing(['Pants A', 'Pants B'], wider, 'L')]);
    const pieceUp = { 'Pants A_M': 'up', 'Pants B_M': 'up' } as const;
    const medium = unwrap(engine.open(source, { size: 'M', pieceUp })), { candidates } = question(medium, 'inseam')!;
    const seamPairs = unwrap(confirmSeam(medium, 'inseam', [candidates[0]!], [candidates[1]!]));
    const large = measureSeams(unwrap(engine.open(source, { size: 'L', pieceUp, seamPairs })));
    expect(large.seams.map(({ pair }) => [pair.kind, pair.isConfirmed, pair.a[0]!.pieceId])).toEqual([['inseam', true, 'Pants A_L']]);
  });

  test('about a piece that is now drawn another way is not used', () => {
    const before = openPieces(['Pants A', 'Pants B'], LEG), { candidates } = question(before, 'inseam')!;
    const seamPairs = unwrap(confirmSeam(before, 'inseam', [candidates[0]!], [candidates[1]!]));
    const other = unwrap(engine.open(dxf(drawing(['Pants A', 'Pants B'], [...LEG, [10, 500]])), { ...before.options, seamPairs }));
    expect(measureSeams(other).seams).toEqual([]);
    expect(question(other, 'inseam')).toBeDefined();
  });
});

describe('a choice that cannot be a seam is refused', () => {
  const session = openPieces(['Pants A', 'Pants B'], LEG), [a, b] = question(session, 'inseam')!.candidates as [SeamPart, SeamPart];
  const second = session.pattern.pieces[1]!, short = second.edges.find(({ points }) => points.every(({ y }) => y === 0))!;
  const hem: SeamPart = { pieceId: second.id, pieceName: second.name, edgeIds: [short.id], points: short.points, copies: 1 };
  test.each<[string, readonly SeamPart[], readonly SeamPart[], RegExp]>([
    ['nothing chosen', [a], [], /양쪽/],
    ['the same line twice', [a], [a], /같은 선/],
    ['an unknown piece', [a], [{ ...b, pieceId: 'none' }], /찾을 수 없습니다/],
    ['points of another drawing', [a], [{ ...b, points: [{ x: 1, y: 2 }, { x: 3, y: 4 }] }], /찾을 수 없습니다/],
    ['a line of less than half the length', [a], [hem], /두 배/],
  ])('%s', (_, first, other, message) => {
    expect(confirmSeam(session, 'inseam', first, other)).toMatchObject({ ok: false, error: { code: 'invalid-adjustment', message: expect.stringMatching(message) } });
  });
});

test('a new corner inside a side seam is judged apart from its length', () => {
  const before = openTemplate('SS17_M_POLO_REG_ASTM.DXF'), name = before.pattern.pieces.find(({ kind }) => kind === 'sleeve')!.name;
  const bendOf = (mm: number) => unwrap(engine.preview(before, { kind: 'change-length', mm, pieceNames: [name] })).seams!.find(({ pair }) => pair.kind === 'underarm')!.bend;
  expect(bendOf(1)).toMatchObject({ status: 'ok' });
  expect(bendOf(10)!.change).toBeGreaterThan(bendOf(1)!.change);
  const shoulder = unwrap(engine.preview(before, { kind: 'change-length', mm: 5, pieceNames: [name] })).seams!.find(({ pair }) => pair.kind === 'shoulder')!;
  expect(shoulder.bend).toBeUndefined();
});

test('a kink of 3° to 5° inside a side seam is allowed, but is told once and before cutting', () => {
  const before = openTemplate('A232F4ORU001.dxf'), name = pieceEnding(before, 'SL_selffabric_1').name;
  const { warnings, cutWarnings } = unwrap(engine.preview(before, { kind: 'change-length', mm: -40, pieceNames: [name] }));
  const told = warnings.filter((text) => text.includes('소매 옆선 안에'));
  expect(told).toEqual([expect.stringMatching(/[34]\.\d° 꺾임이 새로 생깁니다/)]);
  expect(cutWarnings).toEqual(expect.arrayContaining(told));
  const small = unwrap(engine.preview(openTemplate('A232F4ORU001.dxf'), { kind: 'change-length', mm: -5, pieceNames: ['L-AMX1408F22-SL_selffabric_1'] }));
  expect(small.cutWarnings!.join(' ')).not.toMatch(/꺾임/);
});

test('any other change that bends a proven seam is told before cutting too', () => {
  const before = openTemplate('SS17_M_POLO_REG_ASTM.DXF');
  const seam = unwrap(engine.preview(before, { kind: 'change-length', mm: 5, pieceNames: [pieceEnding(before, 'FR').name] })).seams!.find(({ pair }) => pair.kind === 'side')!;
  const bent = { ...seam, bend: { change: 4.2, status: 'unresolved' as const } };
  expect(bendWarnings([bent, bent], [])).toEqual([expect.stringMatching(/옆선\(.*\) 안에 4\.2° 꺾임이 새로 생깁니다.*재단 전에/)]);
  expect(bendWarnings([bent], [seam.pair.a[0]!.pieceName, seam.pair.b[0]!.pieceName])).toEqual([]);
  expect(bendWarnings([{ ...seam, bend: { change: 2.5, status: 'warning' } }], [])).toEqual([]);
});
