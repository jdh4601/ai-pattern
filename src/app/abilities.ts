import type { PatternContext, RefusedChange } from '../shared/ai';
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

export const bodyPieces = ({ pattern }: PatternSession) => ({
  fronts: pattern.pieces.filter(({ kind, role }) => kind === 'front' || role === 'front'),
  backs: pattern.pieces.filter(({ kind, role }) => kind === 'back' || role === 'back'),
});

/** A piece that one change does not work on. */
export interface Refusal { piece: string; change: string; reason: string }

/** The message of the engine when a small trial fails both ways, or null when one of them works. */
function refusalOfTrial(engine: Engine, session: PatternSession, kind: FitAdjustment['kind'], pieceNames: readonly string[]): string | null {
  let reason: string | null = null;
  for (const mm of [TRIAL_MM, -TRIAL_MM]) {
    const result = engine.preview(session, { kind, pieceNames, mm });
    if (result.ok) return null;
    reason ??= result.error.message;
  }
  return reason;
}

/** Why the shoulder, balance and sleeve cap cannot be changed on a front, back or sleeve. A seam shift works when any pair does. */
export function describeRefusals(engine: Engine, session: PatternSession): readonly Refusal[] {
  const { fronts, backs } = bodyPieces(session);
  const pairs = fronts.flatMap((front) => backs.map((back) => [front.name, back.name]));
  const bodies = [...fronts, ...backs].flatMap(({ name }) => {
    // The engine reads the pieces in the order given, so this piece goes first to get its own message.
    const seams = pairs.filter((pair) => pair.includes(name))
      .map((pair) => refusalOfTrial(engine, session, 'shift-shoulder-seam', [name, ...pair.filter((other) => other !== name)]));
    const trials: readonly (readonly [string, string | null | undefined])[] = [
      ['어깨 경사', refusalOfTrial(engine, session, 'change-shoulder-slope', [name])],
      ['어깨선 위치', seams.every((reason) => reason !== null) ? seams[0] : null],
      ['앞뒤 기장 밸런스', refusalOfTrial(engine, session, 'change-body-balance', [name])],
    ];
    return trials.flatMap(([change, reason]) => (reason ? [{ piece: name, change, reason }] : []));
  });
  const sleeves = session.pattern.pieces.filter(({ kind }) => kind === 'sleeve').flatMap(({ name }) => {
    const reason = refusalOfTrial(engine, session, 'change-sleeve-cap', [name]);
    return reason ? [{ piece: name, change: '소매산 높이', reason }] : [];
  });
  return [...bodies, ...sleeves];
}

/** Tells each reason once, with the pieces and changes it holds for. */
export function groupRefusals(refusals: readonly Refusal[]): readonly RefusedChange[] {
  const byPiece = new Map<string, { piece: string; reason: string; changes: string[] }>();
  for (const { piece, change, reason } of refusals) {
    const shared = reason.replaceAll(`‘${piece}’ 조각`, '해당 조각').replaceAll(`‘${piece}’`, '해당 조각');
    const key = JSON.stringify([piece, shared]);
    const entry = byPiece.get(key) ?? { piece, reason: shared, changes: [] };
    byPiece.set(key, { ...entry, changes: [...entry.changes, change] });
  }
  const groups = new Map<string, { changes: string[]; pieces: string[]; reason: string }>();
  for (const { piece, reason, changes } of byPiece.values()) {
    const key = JSON.stringify([changes, reason]);
    const group = groups.get(key) ?? { changes, pieces: [], reason };
    groups.set(key, { ...group, pieces: [...group.pieces, piece] });
  }
  return [...groups.values()];
}

function describeFit(engine: Engine, session: PatternSession): FitAbilities {
  const { pieces } = session.pattern;
  const { fronts, backs } = bodyPieces(session);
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
