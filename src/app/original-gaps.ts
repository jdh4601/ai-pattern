import { SEAM } from '../core/seams/check';
import { SEAM_KINDS } from '../panel/SeamTable';
import type { MeasuredSeam } from '../shared/pattern';

export interface OriginalGap { id: string; text: string }

/** A collar is judged against its own ratio to the neck, so its lengths differ by intention. */
function gapOf({ pair, length, sections, isCuttingLine }: MeasuredSeam): readonly OriginalGap[] {
  if (pair.kind === 'neck-collar') return [];
  const [, limit] = SEAM;
  const compared = sections.length > 1 ? sections : [length];
  const large = compared.filter(({ difference }) => Math.abs(difference) > limit);
  if (large.length === 0) return [];
  const names = [...new Set([...pair.a, ...pair.b].map(({ pieceName }) => pieceName))].join(' · ');
  const what = sections.length > 1 ? '노치 구간 차이' : '길이 차이';
  const amounts = large.map(({ difference }) => `${difference.toFixed(1)}mm`).join(', ');
  return [{ id: pair.id, text: `${SEAM_KINDS[pair.kind]} (${names}): ${what} ${amounts}${isCuttingLine ? ' (재단선 기준)' : ''}` }];
}

/** Differences that the drawing already has, to look at before anything is changed. None of them is called wrong. */
export const originalGaps = (seams: readonly MeasuredSeam[]): readonly OriginalGap[] => seams.flatMap(gapOf);
