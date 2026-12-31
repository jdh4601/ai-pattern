import type { Adjustment, Pattern } from './pattern';

export const ORIGINAL_VERSION = 'original';

/** The original file's fingerprint is kept in the main process. These settings identify its drawing. */
export interface VersionScope { size: string; units: Pattern['units'] }

/** The only information written to disk for a version. Geometry is recomputed from the original. */
export interface VersionRecord {
  id: string;
  parentId: string;
  createdAt: string;
  title: string;
  adjustment: Adjustment;
  /** Missing on records created before PR #31. */
  calculationVersion?: 2;
}
