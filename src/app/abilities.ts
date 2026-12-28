import type { PatternContext } from '../shared/ai';
import type { Adjustment, PatternEngine, PatternPiece, PatternSession, WidthAdjustment } from '../shared/pattern';

type Rows = NonNullable<PatternContext['armhole']>;
type Abilities = Pick<PatternContext, 'armhole' | 'bodyWidthPieces' | 'sleeveWidthPieces'>;
type Engine = Pick<PatternEngine, 'preview'>;

/** Small enough for every shape that can be changed at all. */
const TRIAL_MM = 2;

const tryBothWays = (engine: Engine, session: PatternSession, change: (mm: number) => Adjustment) =>
  [-TRIAL_MM, TRIAL_MM].map((mm) => engine.preview(session, change(mm))).find((result) => result.ok);

function armholeRows(engine: Engine, session: PatternSession): Rows {
  const trial = tryBothWays(engine, session, (mm) => ({ kind: 'change-armhole', basis: 'depth', mm }));
  const armhole = trial?.ok ? trial.value.armhole : undefined;
  if (!armhole) return [];
  return [
    { label: '암홀 전체 둘레', mm: armhole.girth.before },
    ...(armhole.sleeveCap ? [{ label: '소매산 전체 길이', mm: armhole.sleeveCap.before }] : []),
    ...armhole.pieces.flatMap(({ name, depth, curve }) => [
      ...(depth ? [{ label: `${name} 암홀 깊이`, mm: depth.before }] : []),
      { label: `${name} 암홀 길이`, mm: curve.before },
    ]),
  ];
}

function widthRow(engine: Engine, session: PatternSession, { name }: PatternPiece, part: WidthAdjustment['part']): Rows {
  const trial = tryBothWays(engine, session, (mm) => ({ kind: 'change-width', part, basis: 'piece', mm, pieces: [{ pieceName: name, copies: 1 }] }));
  const width = trial?.ok ? trial.value.width?.pieces[0] : undefined;
  return width ? [{ label: name, mm: width.before }] : [];
}

/** Tries small changes, so that the AI only offers what this drawing really allows. */
export function describeAbilities(engine: Engine, session: PatternSession): Abilities {
  const { pieces } = session.pattern;
  const armhole = armholeRows(engine, session);
  const bodyWidthPieces = pieces.flatMap((piece) => widthRow(engine, session, piece, 'body'));
  const bodies = new Set(bodyWidthPieces.map(({ label }) => label));
  const sleeveWidthPieces = pieces.filter(({ name }) => !bodies.has(name)).flatMap((piece) => widthRow(engine, session, piece, 'sleeve'));
  return {
    ...(armhole.length > 0 ? { armhole } : {}),
    ...(bodyWidthPieces.length > 0 ? { bodyWidthPieces } : {}),
    ...(sleeveWidthPieces.length > 0 ? { sleeveWidthPieces } : {}),
  };
}
