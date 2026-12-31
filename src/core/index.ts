import type { PatternEngine, SeamEngine } from '../shared/pattern';
import { open } from './open';
import { measureSeams } from './seams/check';
import { confirm } from './seams/confirmed';
import { selectEdges, snap } from './sheet';
import { cautionsFor, removeSeam } from './seams/caution';
import { preview } from './solutions';
import { replayLegacy } from './legacy-replay';
import { exportDxf } from './validation';

export const seamEngine: SeamEngine = {
  measureSeams,
  confirmSeam: ({ pattern, options }, kind, a, b) => confirm(pattern, options.seamPairs ?? [], { kind, a, b }),
  cautionsFor,
  removeSeam,
};

export const patternEngine: PatternEngine = { open, preview, replayLegacy, exportDxf, selectEdges, snap };
