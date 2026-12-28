import type { Measurements } from './pattern';

export const toDisplayCm = (mm: number): number => (Math.round(mm) / 10) || 0;
export const formatCm = (mm: number): string => toDisplayCm(mm).toFixed(1);

/** Uses the two displayed values so the table always adds up. */
export const formatNeckCollarDifference = (m: Measurements): string => {
  const diff = toDisplayCm(m.neckTotal) - toDisplayCm(m.collarLength);
  return (Math.abs(diff) < 1e-9 ? 0 : diff).toFixed(1);
};
