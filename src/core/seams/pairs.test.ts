import type { Pattern, SeamKind, SeamPart } from '../../shared/pattern';
import { length } from '../geometry';
import { block, dxf, line, poly, unwrap, type Pair } from '../sample';
import { patternEngine as engine, seamEngine } from '../index';
import { grainReversed, openConfirmed, openTemplate, rotated, templateText } from '../testing-templates';
import { findSeams } from './pairs';

const total = (parts: readonly SeamPart[]) => parts.reduce((sum, { points, copies }) => sum + copies * length(points), 0);
const names = (parts: readonly SeamPart[]) => parts.map(({ pieceName }) => pieceName.split(/ |S18|F18|F17|F22-/).at(-1));
const rows = (pattern: Pattern, kind: SeamKind) => findSeams(pattern).pairs.filter((pair) => pair.kind === kind)
  .map(({ a, b }) => [names(a), names(b), Number(total(a).toFixed(1)), Number(total(b).toFixed(1))]);
const asked = (pattern: Pattern) => findSeams(pattern).questions.map(({ kind }) => kind);

test('a polo shirt has its side, shoulder, armhole, neck and sleeve seams', () => {
  const { pattern } = openTemplate('SS17_M_POLO_REG_ASTM.DXF');
  expect(rows(pattern, 'side')).toEqual([[['FR'], ['BK'], 498.6, 498.7]]);
  expect(rows(pattern, 'shoulder')).toEqual([[['FR'], ['BK'], 146.5, 145.8]]);
  expect(rows(pattern, 'armhole-cap')).toEqual([[['FR', 'BK'], ['SL1'], 515.1, 516.1]]);
  expect(rows(pattern, 'neck-collar')).toEqual([[['FR', 'BK'], ['CO'], 461.5, 439.8]]);
  expect(rows(pattern, 'underarm')).toEqual([[['SL1'], ['SL1'], 111.8, 111.4]]);
  expect(asked(pattern)).toEqual([]);
});

test('each half of a raglan armhole is matched with its own side of the sleeve', () => {
  const { pattern } = openTemplate('GMX1416S18_AAMA.DXF');
  expect(rows(pattern, 'armhole-cap')).toEqual([
    [['FR'], ['SS'], 294.6, 298.8], [['BK'], ['SS'], 329.9, 331],
    [['FR'], ['SS1'], 294.6, 298.8], [['BK'], ['SS1'], 329.9, 331],
  ]);
  // The sleeves are part of the neck.
  expect(rows(pattern, 'neck-collar')).toEqual([[['FR', 'BK', 'SS', 'SS1'], ['CO'], 451.3, 430.1]]);
  expect(rows(pattern, 'shoulder')).toEqual([]);
});

test('a front and back drawn as whole pieces have two side seams', () => {
  const { pattern } = openTemplate('A232F4ORU001.dxf');
  expect(rows(pattern, 'side').map(([, , a, b]) => [a, b])).toEqual([[473.9, 473.9], [473.9, 473.9]]);
  expect(rows(pattern, 'armhole-cap')).toHaveLength(4);
});

test('a leg cut in one piece is sewn to itself at the inseam', () => {
  const { pattern } = openTemplate('GLX4802S19_AAMA.DXF');
  expect(rows(pattern, 'inseam').map(([, , a, b]) => [a, b])).toEqual([[133.6, 133.4], [709.5, 709.5], [709.1, 709.1]]);
});

test('a file with pieces for two kinds of sleeve is asked about', () => {
  const { pattern } = openTemplate('MEN_CLASSIC_TEE.DXF');
  expect(rows(pattern, 'side')).toHaveLength(1);
  expect(asked(pattern)).toEqual(['armhole-cap', 'neck-collar']);
  const question = findSeams(pattern).questions.find(({ kind }) => kind === 'neck-collar')!;
  expect(names(question.candidates)).toEqual(['TEECO', 'TEESFCO']);
});

test('pieces named only by numbers are candidates, not pairs', () => {
  const { pattern } = openConfirmed(templateText('clo-pattern.dxf'));
  const { pairs, questions } = findSeams(pattern);
  expect(pairs).toEqual([]);
  expect(questions).toContainEqual(expect.objectContaining({ kind: 'side', reason: expect.stringContaining('앞판과 뒤판') }));
  expect(names(questions.find(({ kind }) => kind === 'side')!.candidates).sort()).toEqual(['11', '37', '38', '7']);
});

test.each([1, 2, 3])('turning the drawing %d quarter turns never changes a proven pair', (turns) => {
  for (const file of ['SS17_M_POLO_REG_ASTM.DXF', 'GMX1416S18_AAMA.DXF', 'GLX4802S19_AAMA.DXF', 'A232F4ORU001.dxf']) {
    const straight = findSeams(openTemplate(file).pattern).pairs;
    for (const text of [rotated(templateText(file), turns), grainReversed(rotated(templateText(file), turns))]) {
      for (const pair of findSeams(unwrap(engine.open(text)).pattern).pairs) {
        const same = straight.find(({ kind, a, b }) => kind === pair.kind && names(a).join() === names(pair.a).join() &&
          names(b).join() === names(pair.b).join() && Math.abs(total(a) - total(pair.a)) < 0.01 && Math.abs(total(b) - total(pair.b)) < 0.01);
        expect([file, pair.id, !!same]).toEqual([file, pair.id, true]);
      }
    }
  }
});

const LEG_FRONT: readonly Pair[] = [[0, 0], [200, 0], [250, 700], [215, 722], [203, 770], [200, 960], [20, 980]];
const LEG_BACK: readonly Pair[] = [[0, 0], [230, 0], [320, 699], [265, 730], [235, 800], [215, 990], [20, 980]];
const leg = (name: string, outline: readonly Pair[]) => block(name, 'M', [...poly(1, outline), ...line(7, [120, 100], [120, 500])]);

test('trousers with a front and a back have an inseam and an outseam', () => {
  const { pattern } = unwrap(engine.open(dxf([...leg('Pants Front', LEG_FRONT), ...leg('Pants Back', LEG_BACK)]),
    { pieceUp: { 'Pants Front_M': 'up', 'Pants Back_M': 'up' } }));
  expect(rows(pattern, 'inseam')).toEqual([[['Front'], ['Back'], 701.8, 704.8]]);
  expect(rows(pattern, 'outseam')).toEqual([[['Front'], ['Back'], 980.2, 980.2]]);
});

const BODY: readonly Pair[] = [[0, 640], [45, 655], [80, 700], [215, 660], [205, 560], [225, 500], [260, 480], [260, 0], [0, 0]];
const body = (name: string, outline = BODY) => block(name, 'M', [...poly(1, outline), ...line(7, [100, 100], [100, 500])]);

test('a side panel or a side seam of another length is not guessed', () => {
  const panel = block('Side Panel', 'M', [...poly(1, [[0, 0], [100, 0], [100, 470], [50, 450], [0, 470]]), ...line(7, [50, 100], [50, 300])]);
  expect(asked(unwrap(engine.open(dxf([...body('Body Front'), ...body('Body Back'), ...panel]))).pattern)).toContain('side');
  const longer = BODY.map(([x, y]): Pair => [x, y === 0 ? -100 : y]);
  const { pairs, questions } = findSeams(unwrap(engine.open(dxf([...body('Body Front'), ...body('Body Back', longer)]))).pattern);
  expect(pairs.map(({ kind }) => kind)).not.toContain('side');
  expect(questions).toContainEqual(expect.objectContaining({ kind: 'side', reason: expect.stringContaining('길이') }));
});

test('the two sides of a piece without a telling name are asked about', () => {
  const { pairs, questions } = findSeams(openConfirmed(templateText('ORILEGWB_AAMA.DXF')).pattern);
  expect(pairs).toEqual([]);
  expect(questions).toEqual([expect.objectContaining({ kind: 'side', reason: expect.stringContaining('ORILEG WB LL') })]);
});

test.each(['A232F4ORU001.dxf', 'GMH1006F18_AAMA.DXF'])('%s: a neckline without a known collar is said to be unchecked', (file) => {
  const { seams, questions } = seamEngine.measureSeams(openTemplate(file));
  expect(seams.some(({ pair }) => pair.kind === 'neck-collar')).toBe(false);
  const neck = questions.filter(({ kind }) => kind === 'neck-collar');
  expect(neck).toEqual([expect.objectContaining({ isOptional: true, reason: expect.stringContaining('목둘레는 검사하지 않았습니다') })]);
  expect(names(neck[0]!.candidates)).toHaveLength(file.startsWith('A232') ? 4 : 2);
});

test('trousers and a neckline that is compared give no such notice', () => {
  for (const file of ['GLX4802S19_AAMA.DXF', 'ORILEGWB_AAMA.DXF', 'SS17_M_POLO_REG_ASTM.DXF', 'GMX1416S18_AAMA.DXF', 'MEN_CLASSIC_TEE.DXF']) {
    expect(seamEngine.measureSeams(openTemplate(file)).questions.some(({ isOptional }) => isOptional)).toBe(false);
  }
});
