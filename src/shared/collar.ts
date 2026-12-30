/** Set by the pattern maker in docs/pattern-cad/rounds/collar-rule-maker.md. Outside `usual` the collar may be a band. */
export const COLLAR_RATIO = { min: 0.7, max: 1.1, usual: [0.9, 1.02] } as const;
/** A smaller change of the collar in millimetres is no solution. */
export const COLLAR_MIN_CHANGE = 1.5;

/** Korean copy of the length of the collar compared with the neck. */
export const formatCollarRatio = (ratio = 1): string => `목둘레의 ${(100 * ratio).toFixed(1)}%`;
