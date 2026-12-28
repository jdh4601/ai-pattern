import { formatCm, formatNeckCollarDifference } from './measure';
import type { Measurements } from './pattern';

const measured = (neckTotal: number, collarLength: number) =>
  ({ neckTotal, collarLength }) as Measurements;

test.each([[461.53, '46.2'], [439.8, '44.0'], [0, '0.0']])('formats %s mm as %s cm', (mm, text) => {
  expect(formatCm(mm)).toBe(text);
});

test('the difference matches the displayed totals', () => {
  expect(formatNeckCollarDifference(measured(449.33, 439.8))).toBe('0.9');
});

test('equal totals never display a negative zero', () => {
  expect(formatNeckCollarDifference(measured(461.53, 461.53))).toBe('0.0');
});
