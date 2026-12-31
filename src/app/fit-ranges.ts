import type { FittingRange } from '../shared/ai';
import type { Adjustment, PatternSession } from '../shared/pattern';
import { bodyPieces } from './abilities';

type Engine = Pick<typeof import('../core').patternEngine, 'preview'>;

/** The first fitting amounts, larger first, so that a drawing that takes 5mm is tried once. */
const AMOUNTS = [5, 3] as const;

/** Trials take long, and the drawing of a session never changes. */
const cache = new WeakMap<PatternSession, readonly FittingRange[]>();

const largest = (engine: Engine, session: PatternSession, change: (mm: number) => Adjustment, sign: 1 | -1): number =>
  AMOUNTS.find((mm) => engine.preview(session, change(sign * mm)).ok) ?? 0;

function candidates(session: PatternSession): readonly (readonly [string, readonly string[], (mm: number) => Adjustment])[] {
  const { fronts, backs } = bodyPieces(session);
  const bodies = [...fronts, ...backs].map(({ name }) => name);
  const sleeves = session.pattern.pieces.filter(({ kind }) => kind === 'sleeve').map(({ name }) => name);
  return [
    ...bodies.map((name) => ['어깨 경사', [name], (mm: number): Adjustment => ({ kind: 'change-shoulder-slope', mm, pieceNames: [name] })] as const),
    ...fronts.flatMap((front) => backs.map((back) => ['어깨선 위치', [front.name, back.name], (mm: number): Adjustment =>
      ({ kind: 'shift-shoulder-seam', mm, pieceNames: [front.name, back.name] })] as const)),
    ...bodies.map((name) => ['앞뒤 밸런스', [name], (mm: number): Adjustment => ({ kind: 'change-body-balance', mm, pieceNames: [name] })] as const),
    ...sleeves.map((name) => ['소매산 높이', [name], (mm: number): Adjustment => ({ kind: 'change-sleeve-cap', mm, pieceNames: [name] })] as const),
    ...(bodies.length ? [['암홀 깊이', [], (mm: number): Adjustment => ({ kind: 'change-armhole', basis: 'depth', mm })] as const] : []),
  ];
}

/** How far each fitting change goes on this drawing. A change that applies in neither direction is left out. */
export function describeFitRanges(engine: Engine, session: PatternSession): readonly FittingRange[] {
  const known = cache.get(session);
  if (known) return known;
  const groups = new Map<string, FittingRange>();
  for (const [change, names, adjust] of candidates(session)) {
    const plus = largest(engine, session, adjust, 1);
    const minus = largest(engine, session, adjust, -1);
    if (plus === 0 && minus === 0) continue;
    const key = JSON.stringify([change, plus, minus]);
    const group = groups.get(key) ?? { change, pieces: [], plus, minus };
    groups.set(key, { ...group, pieces: names.length ? [...group.pieces, names] : group.pieces });
  }
  const ranges = [...groups.values()];
  cache.set(session, ranges);
  return ranges;
}
