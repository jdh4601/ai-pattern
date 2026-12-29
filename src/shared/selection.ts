import type { EdgeRef } from './pattern';
import type { PatternSelection } from './ui';

export const NO_SELECTION: PatternSelection = { areas: [] };

/** Every selected line once, also when areas overlap. */
export function selectedEdges({ areas }: PatternSelection): readonly EdgeRef[] {
  const byKey = new Map(areas.flatMap(({ edges }) => edges).map((edge) => [JSON.stringify([edge.pieceId, edge.edgeId]), edge]));
  return [...byKey.values()];
}
