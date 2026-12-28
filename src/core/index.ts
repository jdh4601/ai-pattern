import type { PatternEngine } from '../shared/pattern';
import { open } from './open';
import { preview } from './solutions';
import { exportDxf } from './validation';

export const patternEngine: Pick<PatternEngine, 'open' | 'preview' | 'exportDxf'> = {
  open, preview, exportDxf,
};
