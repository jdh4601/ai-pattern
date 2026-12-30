import type { PatternContext } from '../shared/ai';
import type { Adjustment, PatternEngine, PatternPiece, PatternSession, SingleAdjustment, WidthAdjustment } from '../shared/pattern';

type Rows = NonNullable<PatternContext['armhole']>;
type FitAbilities = Pick<PatternContext, 'shoulderSlopePieces' | 'shoulderSeamPairs' | 'bodyBalancePieces' | 'sleeveCapPieces' | 'compoundAvailable'>;
type Abilities = Pick<PatternContext, 'armhole' | 'bodyWidthPieces' | 'sleeveWidthPieces'> & FitAbilities;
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

type FitAdjustment = Extract<SingleAdjustment, { kind: 'change-shoulder-slope' | 'shift-shoulder-seam' | 'change-body-balance' | 'change-sleeve-cap' }>;

function fitTrials(engine: Engine, session: PatternSession, kind: FitAdjustment['kind'], groups: readonly (readonly string[])[]): FitAdjustment[] {
  return groups.flatMap((pieceNames) => {
    const mm = [TRIAL_MM, -TRIAL_MM].find((amount) => engine.preview(session, { kind, pieceNames, mm: amount }).ok);
    return mm === undefined ? [] : [{ kind, pieceNames, mm }];
  });
}

function compoundTrial(engine: Engine, session: PatternSession, candidates: readonly SingleAdjustment[]): boolean {
  return candidates.some((first, i) => candidates.slice(i + 1).some((second) => first.kind !== second.kind &&
    engine.preview(session, { kind: 'compound', steps: [first, second] }).ok));
}

function describeFit(engine: Engine, session: PatternSession): FitAbilities {
  const { pieces } = session.pattern;
  const fronts = pieces.filter(({ kind, role }) => kind === 'front' || role === 'front');
  const backs = pieces.filter(({ kind, role }) => kind === 'back' || role === 'back');
  const bodies = [...fronts, ...backs].map(({ name }) => [name]);
  const pairs = fronts.flatMap((front) => backs.map((back) => [front.name, back.name]));
  const sleeves = pieces.filter(({ kind }) => kind === 'sleeve').map(({ name }) => [name]);
  const slopes = fitTrials(engine, session, 'change-shoulder-slope', bodies);
  const shoulderSeams = fitTrials(engine, session, 'shift-shoulder-seam', pairs);
  const balances = fitTrials(engine, session, 'change-body-balance', bodies);
  const caps = fitTrials(engine, session, 'change-sleeve-cap', sleeves);
  // One working example of each kind suffices for the panel's general compound capability.
  const candidates = [balances[0], slopes[0], shoulderSeams[0], caps[0]].filter((trial): trial is FitAdjustment => trial !== undefined);
  const compoundAvailable = compoundTrial(engine, session, candidates);
  return {
    ...(slopes.length ? { shoulderSlopePieces: slopes.map(({ pieceNames }) => pieceNames[0]!) } : {}),
    ...(shoulderSeams.length ? { shoulderSeamPairs: shoulderSeams.map(({ pieceNames }) => pieceNames) } : {}),
    ...(balances.length ? { bodyBalancePieces: balances.map(({ pieceNames }) => pieceNames[0]!) } : {}),
    ...(caps.length ? { sleeveCapPieces: caps.map(({ pieceNames }) => pieceNames[0]!) } : {}),
    ...(compoundAvailable ? { compoundAvailable } : {}),
  };
}

/** Tries small changes, so that the AI only offers what this drawing really allows. */
export function describeAbilities(engine: Engine, session: PatternSession): Abilities {
  const { pieces } = session.pattern;
  const armhole = armholeRows(engine, session);
  const bodyWidthPieces = pieces.flatMap((piece) => widthRow(engine, session, piece, 'body'));
  const bodies = new Set(bodyWidthPieces.map(({ label }) => label));
  const sleeveWidthPieces = pieces.filter(({ name }) => !bodies.has(name)).flatMap((piece) => widthRow(engine, session, piece, 'sleeve'));
  return {
    ...describeFit(engine, session),
    ...(armhole.length > 0 ? { armhole } : {}),
    ...(bodyWidthPieces.length > 0 ? { bodyWidthPieces } : {}),
    ...(sleeveWidthPieces.length > 0 ? { sleeveWidthPieces } : {}),
  };
}
