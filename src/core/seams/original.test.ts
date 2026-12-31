import type { Adjustment, PatternSession, SeamKind, SolutionPreview } from '../../shared/pattern';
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

const seamOf = (preview: SolutionPreview, kind: SeamKind, name = '') =>
  preview.seams!.find(({ pair }) => pair.kind === kind && [...pair.a, ...pair.b].some(({ pieceName }) => pieceName.endsWith(name)))!;

test('small length differences applied one after another are told from the opened drawing', () => {
  const before = openTemplate(POLO), front = pieceEnding(before, 'FR').name;
  const [first, second] = repeat(before, { kind: 'change-length', mm: 0.8, pieceNames: [front] }, 2).map((result) => unwrap(result));
  expect(seamOf(first!, 'side')).toMatchObject({ status: 'ok' });
  expect(seamOf(first!, 'side').isFromOriginal).toBeUndefined();
  expect(Math.abs(seamOf(second!, 'side').newGap)).toBeCloseTo(1.6, 1);
  expect(seamOf(second!, 'side')).toMatchObject({ status: 'warning', isFromOriginal: true });
  expect(second!.warnings.join(' ')).toMatch(/옆선.*길이 차이가 원본보다 0\.2cm/);
});

test('small shoulder differences applied one after another are refused beyond 2 mm', () => {
  const before = openTemplate(POLO), pieceNames = [pieceEnding(before, 'FR').name];
  const results = repeat(before, { kind: 'change-shoulder-slope', mm: 3, pieceNames }, 6);
  expect(results.length).toBeGreaterThan(1);
  expect(results.at(-1)).toMatchObject({ ok: false, error: { message: expect.stringMatching(/원본보다/) } });
});

test('a change that brings the other piece along leaves no difference from the opened drawing', () => {
  const before = openTemplate(POLO);
  const front = unwrap(engine.preview(before, { kind: 'change-length', mm: -10, pieceNames: [pieceEnding(before, 'FR').name] }));
  const both = unwrap(engine.preview(front.after, { kind: 'change-length', mm: -10, pieceNames: [pieceEnding(before, 'BK').name] }));
  expect(seamOf(both, 'side').newGap).toBeCloseTo(0, 1);
  expect(seamOf(both, 'side').status).toBe('ok');
});

test('a change that does not touch a difference, or makes it smaller, is not held against the user', () => {
  const before = openTemplate(POLO), [front, back] = ['FR', 'BK'].map((ending) => pieceEnding(before, ending).name);
  const uneven = unwrap(engine.preview(before, { kind: 'change-length', mm: -10, pieceNames: [front!] }));
  const slope = unwrap(engine.preview(uneven.after, { kind: 'change-shoulder-slope', mm: 1, pieceNames: [front!, back!] }));
  expect(seamOf(slope, 'side').status).toBe('ok');
  const closer = unwrap(engine.preview(uneven.after, { kind: 'change-length', mm: -5, pieceNames: [back!] }));
  expect(seamOf(closer, 'side')).toMatchObject({ status: 'warning', isCloser: true });
});

test('a collar ratio that the user asked for starts its comparison anew', () => {
  const before = openTemplate(POLO), matched = unwrap(engine.preview(before, { kind: 'match-collar', ratio: 0.9 }));
  const raised = unwrap(engine.preview(matched.after, { kind: 'narrow-neck', mm: 1 }));
  expect(seamOf(raised, 'neck-collar').isFromOriginal).toBeUndefined();
});

test('small kinks inside a side seam are added up from the opened drawing', () => {
  const before = openTemplate('GLX4802S19_AAMA.DXF'), leg = pieceEnding(before, 'SLS').name;
  const adjustment = (mm: number): Adjustment => ({ kind: 'change-length', mm, pieceNames: [leg] });
  const [first, second] = repeat(before, adjustment(10), 2).map((result) => unwrap(result));
  const whole = unwrap(engine.preview(before, adjustment(20)));
  const bend = (preview: SolutionPreview) => preview.seams!.find(({ pair }) => pair.a[0]!.pieceName === leg)!.bend!.change;
  expect(bend(second!)).toBeGreaterThan(bend(first!) + 0.5);
  expect(Math.abs(bend(second!) - bend(whole))).toBeLessThan(0.5);
  expect(second!.warnings.join(' ')).toMatch(/옆선 안에 원본보다 \d\.\d° 꺾임/);
});

test.each([[10], [-10]])('a shoulder slope of one piece by %d mm is refused with the amount that works', (mm) => {
  const before = openTemplate(POLO), slope = (amount: number): Adjustment => ({ kind: 'change-shoulder-slope', mm: amount, pieceNames: [pieceEnding(before, 'FR').name] });
  const amount = (session: PatternSession) => { const result = engine.preview(session, slope(mm)); return Number(/이 도면에서는 ([+-]?\d+)mm까지/.exec(result.ok ? '' : result.error.message)![1]); };
  expect(engine.preview(before, slope(amount(before))).ok).toBe(true);
  expect(engine.preview(before, slope(amount(before) + Math.sign(mm))).ok).toBe(false);
  // Less is left after the first change.
  const second = unwrap(engine.preview(before, slope(mm / 2))).after;
  expect(Math.abs(amount(second))).toBeLessThan(Math.abs(amount(before)));
});

test('a step of a compound may go beyond the limit when a later one comes back', () => {
  const before = openTemplate(POLO), [front, back] = ['FR', 'BK'].map((ending) => pieceEnding(before, ending).name);
  const uneven = unwrap(engine.preview(before, { kind: 'change-shoulder-slope', mm: 3, pieceNames: [front!] }));
  const steps = [{ kind: 'change-shoulder-slope' as const, mm: -3, pieceNames: [front!] }, { kind: 'change-shoulder-slope' as const, mm: 1, pieceNames: [back!] }];
  expect(engine.preview(uneven.after, { kind: 'compound', steps }).ok).toBe(true);
});
