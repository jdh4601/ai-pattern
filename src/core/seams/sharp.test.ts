import type { Adjustment, PatternSession } from '../../shared/pattern';
import { patternEngine as engine } from '../index';
import { unwrap } from '../sample';
import { openTemplate, pieceEnding } from '../testing-templates';

const POLO = 'SS17_M_POLO_REG_ASTM.DXF', GMX = 'GMX1016S18_AAMA.DXF';
const lengthOf = (session: PatternSession, ending: string, mm: number): Extract<Adjustment, { kind: 'change-length' }> =>
  ({ kind: 'change-length', mm, pieceNames: [pieceEnding(session, ending).name] });
const messageOf = (result: ReturnType<typeof engine.preview>) => (result.ok ? '' : result.error.message);

test.each([[POLO, 'SL1', -30], [GMX, 'SS', -15], [GMX, 'SS', 30]])('%s: a kink of more than 5° inside the side of %s is refused with the amount that works', (file, ending, mm) => {
  const before = openTemplate(file), message = messageOf(engine.preview(before, lengthOf(before, ending, mm)));
  expect(message).toMatch(/소매 옆선 안에 \d+\.\d° 꺾임이 새로 생겨 기준\(5°\)을 넘습니다/);
  const amount = Number(/이 도면에서는 [+-](\d+)mm까지/.exec(message)![1]), sign = Math.sign(mm);
  expect(amount).toBeGreaterThan(0);
  expect(engine.preview(before, lengthOf(before, ending, sign * amount)).ok).toBe(true);
  expect(engine.preview(before, lengthOf(before, ending, sign * (amount + 1))).ok).toBe(false);
});

test('between 3° and 5° the change is applied and told before cutting', () => {
  const before = openTemplate(GMX), preview = unwrap(engine.preview(before, lengthOf(before, 'SS', -10)));
  expect(preview.seams!.some(({ bend }) => bend && bend.change > 3 && bend.change <= 5)).toBe(true);
  expect(preview.cutWarnings!.join(' ')).toMatch(/꺾임/);
});

test('changes one after another are refused beyond 5° from the opened drawing, and coming back is not', () => {
  const before = openTemplate(GMX), first = unwrap(engine.preview(before, lengthOf(before, 'SS', -10))).after;
  expect(messageOf(engine.preview(first, lengthOf(before, 'SS', -10)))).toMatch(/꺾임이 원본보다 .*기준\(5°\)을 넘습니다/);
  expect(engine.preview(first, lengthOf(before, 'SS', 5)).ok).toBe(true);
});

test('a compound says which amount of its length works', () => {
  const before = openTemplate(POLO), slope = { kind: 'change-shoulder-slope' as const, mm: 2, pieceNames: ['FR', 'BK'].map((ending) => pieceEnding(before, ending).name) };
  const message = messageOf(engine.preview(before, { kind: 'compound', steps: [slope, lengthOf(before, 'SL1', -30)] }));
  const amount = Number(/기장은 이 도면에서 [+-](\d+)mm까지/.exec(message)![1]);
  expect(engine.preview(before, { kind: 'compound', steps: [slope, lengthOf(before, 'SL1', -amount)] }).ok).toBe(true);
});

test('a drawing replayed from an old history keeps its kinks', () => {
  const before = openTemplate(POLO);
  expect(engine.replayLegacy!(before, lengthOf(before, 'SL1', -30)).ok).toBe(true);
});
