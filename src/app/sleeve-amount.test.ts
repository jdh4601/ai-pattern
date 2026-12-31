import { patternEngine } from '../core';
import { block, dxf, point, poly, line, unwrap } from '../core/sample';
import { openConfirmed, templateText } from '../core/testing-templates';
import { SOLUTION_SYSTEM } from '../ai/prompt';
import type { PatternSession, WidthAdjustment } from '../shared/pattern';

const change = (basis: WidthAdjustment['basis'], mm: number, names: readonly string[]): WidthAdjustment =>
  ({ kind: 'change-width', part: 'sleeve', basis, mm, pieces: names.map((pieceName) => ({ pieceName, copies: 1 })) });

const widened = (session: PatternSession, adjustment: WidthAdjustment) =>
  unwrap(patternEngine.preview(session, adjustment)).width!.pieces.map(({ before, after }) => after - before);

// '소매통 6mm' is what one sleeve gains, whether the drawing has one piece to cut twice or a left and a right one.
test.each([
  ['GMX1016S18_AAMA.DXF', ['GMX1016S18SS', 'GMX1016S18SS1']],
  ['SS17_M_POLO_REG_ASTM.DXF', ['SS17_M POLO REG SL1']],
])('by piece, each sleeve of %s gains the amount that was asked', (file, names) => {
  const gains = widened(openConfirmed(templateText(file)), change('piece', 6, names));
  expect(gains).toHaveLength(names.length);
  for (const gain of gains) expect(gain).toBeCloseTo(6, 1);
}, 60_000);

const outline = [[0, 0], [80, 0], [80, 100], [60, 112], [52, 125], [40, 130], [28, 125], [20, 112], [0, 100]] as const;
const twoPieceSleeve = dxf([
  ...block('Upper_Sleeve', 'M', [...poly(1, outline), ...line(7, [40, 20], [40, 80]), ...point(4, [80, 100])]),
  ...block('Under_Sleeve', 'M', [...poly(1, outline), ...line(7, [40, 20], [40, 80])]),
]);

test('by girth over the two pieces of one sleeve, the two gains add up to the amount', () => {
  const session = unwrap(patternEngine.open(twoPieceSleeve));
  const gains = widened(session, change('girth', 6, ['Upper_Sleeve', 'Under_Sleeve']));
  expect(gains.reduce((sum, gain) => sum + gain, 0)).toBeCloseTo(6, 1);
});

test('the AI is told that a sleeve width is for one sleeve', () => {
  expect(SOLUTION_SYSTEM).toContain('소매통의 mm는 한쪽 소매 기준');
  expect(SOLUTION_SYSTEM).toContain('한쪽 소매가 두 조각');
  expect(SOLUTION_SYSTEM).not.toContain('소매는 한쪽 소매 기준이므로 보통 1');
});

const fourPieceSleeves = dxf(['L_Upper_Sleeve', 'L_Under_Sleeve', 'R_Upper_Sleeve', 'R_Under_Sleeve'].flatMap((name) =>
  block(name, 'M', [...poly(1, outline), ...line(7, [40, 20], [40, 80])])));

test('with a left and a right sleeve of two pieces each, twice the amount gives each sleeve the amount', () => {
  const session = unwrap(patternEngine.open(fourPieceSleeves));
  const gains = widened(session, change('girth', 12, ['L_Upper_Sleeve', 'L_Under_Sleeve', 'R_Upper_Sleeve', 'R_Under_Sleeve']));
  expect(gains).toHaveLength(4);
  expect(gains[0]! + gains[1]!).toBeCloseTo(6, 1);
  expect(gains[2]! + gains[3]!).toBeCloseTo(6, 1);
});
