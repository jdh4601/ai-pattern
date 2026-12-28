import { formatCm, formatNeckCollarDifference, toDisplayCm } from './measure';
import type { Measurements } from './pattern';

const measured = (neckTotal: number, collarLength: number) =>
  ({ neckTotal, collarLength }) as Measurements;

test.each([
  [461.53, '46.2'], [439.8, '44.0'], [0, '0.0'],
  [0.4, '0.0'], [0.5, '0.1'], [459.5, '46.0'],
])('formats %s mm as %s cm', (mm, text) => {
  expect(formatCm(mm)).toBe(text);
});

test('never produces negative zero from tiny negative millimetres', () => {
  expect(Object.is(toDisplayCm(-0.4), 0)).toBe(true);
  expect(formatCm(-0.4)).toBe('0.0');
  expect(formatNeckCollarDifference(measured(440.1, 440.4))).toBe('0.0');
});

test('the difference matches the displayed totals, including negative differences', () => {
  expect(formatNeckCollarDifference(measured(449.33, 439.8))).toBe('0.9');
  expect(formatNeckCollarDifference(measured(439.8, 461.53))).toBe('-2.2');
});

test('equal totals never display a negative zero', () => {
  expect(formatNeckCollarDifference(measured(461.53, 461.53))).toBe('0.0');
});
