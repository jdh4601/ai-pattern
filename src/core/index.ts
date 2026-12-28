import type { PatternEngine } from '../shared/pattern';
import { open } from './open';
import { selectEdges, snap } from './sheet';
import { preview } from './solutions';
import { exportDxf } from './validation';

export const patternEngine: PatternEngine = { open, preview, exportDxf, selectEdges, snap };
