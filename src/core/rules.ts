import type { PatternSession } from '../shared/pattern';

interface Rules {
  /** Lengths and kinks count from the opened drawing, and the ease of a cap is the ease that it had there. */
  countsFromOriginal: boolean;
  /** The caps follow an armhole that a body width changes. */
  fitsCapToBody: boolean;
  /** A new kink of more than 5° inside a side seam is refused. */
  refusesSharpSides: boolean;
  /** A sleeve length that would bend the side seams moves the cuff along them instead of keeping its width. */
  slidesCuff: boolean;
}

/** Saved changes are calculated again when their version is opened, so what a released version did must stay here. */
const RULES: Readonly<Record<2 | 3, Rules>> = {
  2: { countsFromOriginal: false, fitsCapToBody: false, refusesSharpSides: false, slidesCuff: false },
  3: { countsFromOriginal: true, fitsCapToBody: true, refusesSharpSides: true, slidesCuff: true },
};

export const rulesOf = ({ calculation }: Pick<PatternSession, 'calculation'>): Rules => RULES[calculation ?? 3];
