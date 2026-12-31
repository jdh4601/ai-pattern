import type { Adjustment, PatternSession } from '../../shared/pattern';
import { patternEngine as engine } from '../index';
import { unwrap } from '../sample';
import { openTemplate, pieceEnding } from '../testing-templates';

/** The hem of this sleeve is folded, so it cannot be cut along the side seams. Trousers never are. */
const raglan = openTemplate('A232F4ORU001.dxf'), SLEEVE = 'SL_selffabric_1', trousers = openTemplate('GLX4802S19_AAMA.DXF');
const lengthOf = (session: PatternSession, ending: string, mm: number): Extract<Adjustment, { kind: 'change-length' }> =>
  ({ kind: 'change-length', mm, pieceNames: [pieceEnding(session, ending).name] });
const messageOf = (result: ReturnType<typeof engine.preview>) => (result.ok ? '' : result.error.message);

test.each([['a sleeve', raglan, SLEEVE, -50], ['trousers', trousers, 'SLS', 40]] as const)('a kink of more than 5° inside the side of %s is refused with the amount that works', (_, before, ending, mm) => {
  const message = messageOf(engine.preview(before, lengthOf(before, ending, mm)));
  expect(message).toMatch(/옆선 안에 \d+\.\d° 꺾임이 새로 생겨 기준\(5°\)을 넘습니다/);
  const amount = Number(/이 도면에서는 [+-](\d+)mm까지/.exec(message)![1]), sign = Math.sign(mm);
  expect(amount).toBeGreaterThan(0);
  expect(engine.preview(before, lengthOf(before, ending, sign * amount)).ok).toBe(true);
  expect(engine.preview(before, lengthOf(before, ending, sign * (amount + 1))).ok).toBe(false);
});

test('between 3° and 5° the change is applied and told before cutting', () => {
  const preview = unwrap(engine.preview(raglan, lengthOf(raglan, SLEEVE, -40)));
  expect(preview.seams!.some(({ bend }) => bend && bend.change > 3 && bend.change <= 5)).toBe(true);
  expect(preview.cutWarnings!.join(' ')).toMatch(/꺾임/);
});

test('changes one after another are refused beyond 5° from the opened drawing, and coming back is not', () => {
  const first = unwrap(engine.preview(trousers, lengthOf(trousers, 'SLS', 20))).after;
  expect(messageOf(engine.preview(first, lengthOf(trousers, 'SLS', 20)))).toMatch(/꺾임이 원본보다 .*기준\(5°\)을 넘습니다/);
  expect(engine.preview(first, lengthOf(trousers, 'SLS', -5)).ok).toBe(true);
});

test('a drawing replayed from an old history keeps its kinks', () => {
  expect(engine.replayLegacy!(raglan, lengthOf(raglan, SLEEVE, -50)).ok).toBe(true);
});
