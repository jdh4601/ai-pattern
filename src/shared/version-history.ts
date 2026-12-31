import type { Adjustment, Pattern } from './pattern';

export const ORIGINAL_VERSION = 'original';

/** The original file's fingerprint is kept in the main process. These settings identify its drawing. */
export interface VersionScope { size: string; units: Pattern['units'] }

/**
 * The rules that a change is calculated with. Raise it when the same change gives another drawing or is refused,
 * and keep the older rules in `src/core/rules.ts`.
 */
export const CALCULATION_VERSION = 3;
/** Missing on records created before PR #31. 2 was released with it. */
export type CalculationVersion = 2 | typeof CALCULATION_VERSION;

/** The only information written to disk for a version. Geometry is recomputed from the original. */
export interface VersionRecord {
  id: string;
  parentId: string;
  createdAt: string;
  title: string;
  adjustment: Adjustment;
  calculationVersion?: CalculationVersion;
}
