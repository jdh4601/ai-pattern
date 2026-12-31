import type { Adjustment, PatternSession } from '../../shared/pattern';
import { patternEngine as engine } from '../index';
import { unwrap } from '../sample';
import { openTemplate, pieceEnding } from '../testing-templates';

const POLO = 'SS17_M_POLO_REG_ASTM.DXF';

/** Applies the same change to its own result until it is refused. */
function repeat(first: PatternSession, adjustment: Adjustment, times: number) {
  const results = [engine.preview(first, adjustment)];
  while (results.length < times) {
    const previous = results.at(-1)!;
    if (!previous.ok) break;
    results.push(engine.preview(previous.value.after, adjustment));
  }
  return results;
}

test('small cap changes applied one after another are refused once a joint is 5° away from the opened drawing', () => {
  const before = openTemplate(POLO);
  const results = repeat(before, { kind: 'change-sleeve-cap', mm: 3, pieceNames: [pieceEnding(before, 'SL1').name] }, 4);
  expect(results.map(({ ok }) => ok)).toEqual([true, false]);
  expect(results[1]).toMatchObject({ ok: false, error: { message: expect.stringMatching(/이음각이 원본보다 5\.\d° 달라져 기준\(5°\)을 넘습니다/) } });
});

test('a later change tells the angles from the opened drawing, and a joint that it does not move is not told again', () => {
  const before = openTemplate(POLO), sleeve = pieceEnding(before, 'SL1').name;
  const [first, second] = repeat(before, { kind: 'change-sleeve-cap', mm: -2, pieceNames: [sleeve] }, 2).map((result) => unwrap(result));
  expect(first!.warnings.join(' ')).not.toMatch(/이음각/);
  expect(second!.warnings.join(' ')).toMatch(/소매 겨드랑이의 이음각이 원본의 193\.2°에서 189\.9°로 바뀌어 더 완만해집니다/);
  const { warnings } = unwrap(engine.preview(second!.after, { kind: 'change-length', mm: 5, pieceNames: [pieceEnding(before, 'FR').name] }));
  expect(warnings.join(' ')).not.toMatch(/소매 겨드랑이/);
});

test('going back to the opened drawing leaves nothing to tell about the joints', () => {
  const before = openTemplate(POLO), pieceNames = [pieceEnding(before, 'SL1').name];
  const wider = unwrap(engine.preview(before, { kind: 'change-sleeve-cap', mm: 3, pieceNames }));
  const back = unwrap(engine.preview(wider.after, { kind: 'change-sleeve-cap', mm: -3, pieceNames }));
  expect(back.seams!.flatMap(({ joints }) => joints).filter(({ change }) => Math.abs(change) > 0.2)).toEqual([]);
});

test('a moved shoulder seam starts the comparison of the shoulder joints anew', () => {
  const before = openTemplate(POLO), pieceNames = ['FR', 'BK'].map((ending) => pieceEnding(before, ending).name);
  const moved = unwrap(engine.preview(before, { kind: 'shift-shoulder-seam', mm: 10, pieceNames }));
  const slope = engine.preview(moved.after, { kind: 'change-shoulder-slope', mm: 1, pieceNames });
  expect(slope.ok).toBe(true);
});
