import type { SeamStatus } from '../../shared/pattern';

/** New differences in millimetres that need a warning and that must not be cut. */
export type Limit = readonly [warning: number, unresolved: number];
/** `note` is Korean copy that explains the status. */
export interface Judgement { status: SeamStatus; note?: string }

const ROUNDING = 0.05;

export function statusOf(value: number, [warning, unresolved]: Limit): SeamStatus {
  if (Math.abs(value) > unresolved + ROUNDING) return 'unresolved';
  return Math.abs(value) > warning + ROUNDING ? 'warning' : 'ok';
}
export function worst(statuses: readonly SeamStatus[]): SeamStatus {
  if (statuses.includes('unresolved')) return 'unresolved';
  return statuses.includes('warning') ? 'warning' : 'ok';
}
