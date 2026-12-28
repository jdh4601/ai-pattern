import type { Measurements } from './pattern';

export const toDisplayCm = (mm: number): number => Math.round(mm) / 10;
export const formatCm = (mm: number): string => toDisplayCm(mm).toFixed(1);

/** Uses the two displayed values so the table always adds up. */
export const formatNeckCollarDifference = (m: Measurements): string =>
  (toDisplayCm(m.neckTotal) - toDisplayCm(m.collarLength)).toFixed(1);
