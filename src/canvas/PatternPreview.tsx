import { useMemo } from 'react';

import type { Pattern } from '../shared/pattern';
import { PatternLayer } from './PatternLayer';
import { arrangeForPreview } from './preview-layout';
import { computePatternBounds } from './viewport';

const ASPECT_RATIO = 1.3;

/** Every piece of the pattern, scaled to fit its container. Decorative: name the pattern next to it. */
export function PatternPreview({ pattern }: { readonly pattern: Pattern }) {
  const arranged = useMemo(() => arrangeForPreview(pattern, ASPECT_RATIO), [pattern]);
  const bounds = computePatternBounds(arranged);
  if (!bounds) return null;
  const { x, y, width, height } = bounds;
  return (
    <svg aria-hidden="true" width="100%" height="100%" viewBox={`${x} ${y} ${width} ${height}`} preserveAspectRatio="xMidYMid meet">
      <PatternLayer pattern={arranged} />
    </svg>
  );
}
