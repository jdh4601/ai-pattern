import { COLLAR_MIN_CHANGE, COLLAR_RATIO, formatCollarRatio } from '../shared/collar';
import type {
  Adjustment, EdgeRef, Measurements, Pattern, PatternError, PatternPiece, PatternSession, SingleAdjustment, SolutionPreview,
} from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import { parseDxf, serializeDxf, type DxfDocument } from './dxf/document';
import { distance, last, length } from './geometry';
import { adjustArmhole } from './armhole';
import { adjustWidth } from './width';
import { applyCompound } from './compound';
import { adjustFit, isFit, seamProblem } from './fit';
import { settleCorners } from './fit/seam-notes';
import { lengthPieces, pieceLength } from './hem';
import { CUT_LINE_NOTE, measuredCutNotes, measuredNotes, sideNoted, type Measured } from './measured-notes';
import { garmentOf, measureGarment, type Garment } from './neck';
import { readPattern } from './pattern';
import { refusalOf } from './refusals';
import { bendWarnings, checkSeams, lengthWarnings, seamWarnings, unsewableWarnings } from './seams/check';
import { checkLengthSides } from './seams/length';
import { rulesOf } from './rules';
import { sharpProblem } from './seams/sharp';
import { amountText, largestAmount } from './amount';
import { drawLength } from './cuff';
import { resizeCollar, shiftNeck } from './transform';
import { agrees, brokenPieces, changedPieceError, isSimple, near, outlineError } from './validation';

const invalid = err({ code: 'invalid-geometry',
  message: '수정 후 외곽선이 뒤집히거나 끊어지거나 유지해야 할 치수가 바뀝니다.' } as const);

type NeckChange = Extract<Adjustment, { kind: 'raise-front-neck' | 'narrow-neck' | 'match-collar' }>;

function adjusted(doc: DxfDocument, session: PatternSession, g: Garment,
  a: NeckChange, m: Measurements): Result<DxfDocument, PatternError> {
  if (a.kind === 'match-collar') return ok(resizeCollar(doc, session.pattern, g, m.neckTotal * (a.ratio ?? 1)));
  if (a.kind === 'narrow-neck') {
    if (a.mm >= Math.min(g.front.width, g.back.width)) return invalid;
    const front = shiftNeck(doc, session.pattern, g.front, a.mm, false);
    return ok(shiftNeck(front, session.pattern, g.back, a.mm, false));
  }
  if (a.mm >= g.front.depth) return invalid;
  const raised = shiftNeck(doc, session.pattern, g.front, a.mm, true);
  const pattern = readPattern(raised, session.options);
  if (!pattern.ok) return pattern;
  const measured = measureGarment(pattern.value, raised);
  if (!measured.ok) return invalid;
  const target = m.collarLength + measured.value.neckTotal - m.neckTotal;
  return target > 0 ? ok(resizeCollar(raised, session.pattern, g, target)) : invalid;
}

function preserved(a: NeckChange, before: Measurements, after: Measurements, g: Garment, next: Garment) {
  for (const side of ['front', 'back'] as const) {
    if (!near(length(g[side].armhole), length(next[side].armhole)) ||
      distance(last(g[side].shoulder), last(next[side].shoulder)) > 0.1) return false;
    const reduction = a.kind === 'narrow-neck' ? a.mm : 0;
    if (!near(next[side].width, g[side].width - reduction)) return false;
  }
  if (a.kind === 'narrow-neck') return near(before.collarLength, after.collarLength);
  if (!near(before.frontShoulder, after.frontShoulder) ||
      !near(before.backShoulder, after.backShoulder)) return false;
  if (a.kind === 'match-collar') {
    return near(before.neckTotal, after.neckTotal) && near(after.neckTotal * (a.ratio ?? 1), after.collarLength);
  }
  return near(after.frontNeckDepth, before.frontNeckDepth - a.mm) &&
    near(before.neckTotal - before.collarLength, after.neckTotal - after.collarLength);
}

export function changes(before: Pattern, after: Pattern): EdgeRef[] {
  const afterById = new Map(after.pieces.map((piece) => [piece.id, piece]));
  return before.pieces.flatMap((piece) => {
    const afterPiece = afterById.get(piece.id);
    const changed = piece.edges.flatMap((edge) => {
      const other = afterPiece?.edges.find((e) => e.id === edge.id);
      if (other && edge.points.length === other.points.length &&
        edge.points.every((p, j) => distance(p, other.points[j]!) < 1e-6)) return [];
      return [{ pieceId: piece.id, edgeId: edge.id }];
    });
    const oldIds = new Set(piece.edges.map(e => e.id));
    const added = afterPiece?.edges.filter(e => !oldIds.has(e.id)).map(e => ({ pieceId: piece.id, edgeId: e.id })) ?? [];
    return [...changed, ...added];
  });
}

function notchesMoved(before: Pattern, after: Pattern): boolean {
  const afterById = new Map(after.pieces.map((piece) => [piece.id, piece]));
  return before.pieces.some((piece) => {
    const afterPiece = afterById.get(piece.id);
    if (!afterPiece) return piece.notches.length > 0;
    if (piece.notches.length !== afterPiece.notches.length) return true;
    return piece.notches.some((p, j) => distance(p, afterPiece.notches[j]!) > 1e-6);
  });
}

const SEAM_NOTE = '수정한 선의 시접을 확인해 주세요.';
/** Reminders that the note of a compound replaces. */
const SEAM_NOTES: readonly string[] = [SEAM_NOTE, '수정한 선의 시접과 노치 위치를 확인해 주세요.'];
const NOTCH_NOTE = '함께 이동한 노치의 위치를 확인해 주세요.';

function ratioNotes(ratio: number): string[] {
  const [low, high] = COLLAR_RATIO.usual;
  return ratio < low || ratio > high ? ['카라와 목둘레의 비율이 일반적인 범위를 벗어납니다. 밴드나 특수 사양인지 확인해 주세요.'] : [];
}

/** A ratio is always the wish of the user. Older records without one are applied as they were. */
function ratioProblem(ratio: number, m: Measurements): string | null {
  if (!(ratio >= COLLAR_RATIO.min && ratio <= COLLAR_RATIO.max)) return '카라 길이는 목둘레의 70~110% 안에서 정해 주세요.';
  if (Math.abs(m.neckTotal * ratio - m.collarLength) > COLLAR_MIN_CHANGE) return null;
  return `카라 길이가 이미 ${formatCollarRatio(ratio)}와 거의 같습니다.`;
}

function notes(a: NeckChange, before: Pattern, after: Pattern) {
  const warnings = [SEAM_NOTE];
  if (a.kind === 'raise-front-neck') {
    warnings.push('앞트임이 있는 디자인이라면 트임 길이와 위치를 확인해 주세요.');
  }
  if (a.kind === 'match-collar' && a.ratio !== undefined) return [...warnings, ...ratioNotes(a.ratio), ...(notchesMoved(before, after) ? [NOTCH_NOTE] : [])];
  if (notchesMoved(before, after)) {
    warnings.push(NOTCH_NOTE);
  }
  return warnings;
}

/** The shape of these pieces does not show which end is the hem. */
const movedEnd = ({ name, upSource }: PatternPiece): string[] => (upSource === 'user'
  ? [`‘${name}’ 조각은 화면에서 아래쪽 끝을 옮겼습니다. 이쪽이 밑단이 맞는지 확인해 주세요.`] : []);

/** A preview whose sentences with measurements are still to be written. */
export type Draft = SolutionPreview & { measured?: readonly Measured[] };

function previewLength(before: PatternSession, adjustment: Extract<Adjustment, { kind: 'change-length' }>): Result<Draft, PatternError> {
  const pieces = lengthPieces(before.pattern, adjustment);
  if (!pieces.ok) return pieces;
  const doc = parseDxf(before.source);
  if (!doc.ok) return doc;
  const beforeError = changedPieceError(doc.value, before.pattern, pieces.value);
  if (beforeError) return err({ code: 'invalid-geometry', message: beforeError });
  const broken = brokenPieces(doc.value, before.pattern);
  const drawn = drawLength(doc.value, before, pieces.value, adjustment.mm);
  if (!drawn.ok) return drawn;
  const { doc: changed, slid, options } = drawn.value, pattern = readPattern(changed, options);
  if (!pattern.ok) return pattern;
  const afterError = outlineError(changed, pattern.value, broken);
  if (afterError) return err({ code: 'invalid-geometry', message: afterError });
  const measurements = measureGarment(pattern.value, changed);
  const checked = pieces.value.flatMap((piece) => {
    const next = pattern.value.pieces.find(({ id }) => id === piece.id);
    return next && isSimple(next.outline) ? [{ piece, next, sides: checkLengthSides(piece, next) }] : [];
  });
  const pieceLengths = checked.map(({ piece, next, sides }) => {
    return { name: piece.name, before: pieceLength(piece), after: pieceLength(next),
      ...(sides.lengths.length ? { sideSeams: sides.lengths } : {}) };
  });
  const isKept = before.measurements.ok
    ? measurements.ok && agrees(before.measurements.value, measurements.value) : !measurements.ok;
  if (!isKept || pieceLengths.length !== pieces.value.length ||
    !pieceLengths.every((row) => near(row.after - row.before, adjustment.mm))) return invalid;
  return ok({
    adjustment, before, pieceLengths,
    after: {
      source: serializeDxf(changed), options, measurements, brokenPieces: broken,
      pattern: { ...pattern.value, placements: before.pattern.placements },
    },
    measurementsBefore: before.measurements.ok ? before.measurements.value : null,
    measurementsAfter: measurements.ok ? measurements.value : null,
    changedEdges: changes(before.pattern, pattern.value),
    warnings: [SEAM_NOTE, '맞물리는 옆판, 안단, 안감의 기장도 같은 양만큼 바뀌었는지 확인해 주세요.', ...pieces.value.flatMap(movedEnd)],
    measured: [
      { kind: 'side-kink', pieceNames: pieces.value.map(({ name }) => name) }, { kind: 'cuff-slid', pieceNames: slid },
      { kind: 'cuff-kept', pieceNames: pieces.value.filter(({ kind, name }) => kind === 'sleeve' && !slid.includes(name)).map(({ name }) => name) },
    ],
  });
}

const plain = ({ baseline: _, calculation: _version, ...session }: PatternSession): PatternSession => session;

function withBaseline(before: PatternSession, after: PatternSession, kinds: readonly Adjustment['kind'][]): PatternSession {
  const { original, shoulder, collar } = before.baseline ?? { original: before, shoulder: before };
  const fromHere = kinds.includes('match-collar') ? plain(after) : collar;
  return { ...after, ...(before.calculation ? { calculation: before.calculation } : {}), baseline: { original, shoulder: kinds.includes('shift-shoulder-seam') ? plain(after) : shoulder, ...(fromHere ? { collar: fromHere } : {}) } };
}

/** One change. Its result remembers the drawing that was opened. */
function change(before: PatternSession, adjustment: Adjustment, first = before): Result<Draft, PatternError> {
  const result = apply(before, adjustment, first);
  if (!result.ok) return result;
  const steps = adjustment.kind === 'compound' ? adjustment.steps : [adjustment];
  return ok({ ...result.value, after: withBaseline(before, result.value.after, steps.map(({ kind }) => kind)) });
}

/** `first` is the drawing before every step of a compound. */
function apply(before: PatternSession, adjustment: Adjustment, first = before): Result<Draft, PatternError> {
  if (adjustment?.kind === 'change-width') {
    const result = adjustWidth(before, adjustment, first);
    if (!result.ok) return result;
    const { after, width, warnings, measured } = result.value;
    return ok({ adjustment, before, after, width, warnings, measured, pieceLengths: [],
      measurementsBefore: before.measurements.ok ? before.measurements.value : null,
      measurementsAfter: after.measurements.ok ? after.measurements.value : null,
      changedEdges: changes(before.pattern, after.pattern) });
  }
  if (adjustment?.kind === 'change-armhole') {
    const result = adjustArmhole(before, adjustment);
    if (!result.ok) return result;
    const { after, armhole, warnings, measured } = result.value;
    return ok({ adjustment, before, after, armhole, warnings, measured, pieceLengths: [],
      measurementsBefore: before.measurements.ok ? before.measurements.value : null,
      measurementsAfter: after.measurements.ok ? after.measurements.value : null,
      changedEdges: changes(before.pattern, after.pattern) });
  }
  if (adjustment?.kind === 'compound') {
    const result = applyCompound(before, adjustment, change);
    if (!result.ok) return result;
    const problem = seamProblem(checkSeams(before, result.value.after).seams,
      adjustment.steps.find(({ kind }) => kind === 'shift-shoulder-seam') && 'shift-shoulder-seam');
    if (problem) return err({ code: 'invalid-geometry', message: `묶은 수정을 모두 적용하면 ${problem}` });
    return ok({ ...result.value, changedEdges: changes(before.pattern, result.value.after.pattern) });
  }
  if (adjustment && isFit(adjustment)) {
    const result = adjustFit(before, adjustment, first);
    if (!result.ok) return result;
    const { after, warnings, measured } = result.value;
    return ok({ adjustment, before, after, warnings, measured, pieceLengths: [],
      measurementsBefore: before.measurements.ok ? before.measurements.value : null,
      measurementsAfter: after.measurements.ok ? after.measurements.value : null,
      changedEdges: changes(before.pattern, after.pattern) });
  }
  if (adjustment?.kind === 'change-length') return previewLength(before, adjustment);
  if (!adjustment || (adjustment.kind !== 'match-collar' &&
    ((adjustment.kind !== 'raise-front-neck' && adjustment.kind !== 'narrow-neck') ||
     !Number.isFinite(adjustment.mm) || adjustment.mm <= 0))) {
    return err({ code: 'invalid-adjustment', message: '수정 종류와 조정량을 확인해 주세요.' });
  }
  if (!before.measurements.ok) return before.measurements;
  const measurementsBefore = before.measurements.value;
  const problem = adjustment.kind === 'match-collar' && adjustment.ratio !== undefined ? ratioProblem(adjustment.ratio, measurementsBefore) : null;
  if (problem) return err({ code: 'invalid-adjustment', message: problem });
  const doc = parseDxf(before.source);
  if (!doc.ok) return doc;
  const garment = garmentOf(before.pattern, doc.value);
  if (!garment.ok) return garment;
  const beforeError = outlineError(doc.value, before.pattern);
  if (beforeError) return err({ code: 'invalid-geometry', message: beforeError });
  const result = adjusted(doc.value, before, garment.value, adjustment, measurementsBefore);
  if (!result.ok) return result;
  const pattern = readPattern(result.value, before.options);
  if (!pattern.ok) return pattern;
  const afterError = outlineError(result.value, pattern.value);
  if (afterError) return err({ code: 'invalid-geometry', message: afterError });
  const next = garmentOf(pattern.value, result.value);
  const measurements = measureGarment(pattern.value, result.value);
  if (!next.ok || !measurements.ok ||
      !preserved(adjustment, measurementsBefore, measurements.value, garment.value, next.value)) return invalid;
  // Keep unchanged hems and the collar centre fixed when overlaying the two versions.
  const after = {
    source: serializeDxf(result.value), options: before.options, measurements,
    pattern: { ...pattern.value, placements: before.pattern.placements },
  };
  return ok({
    adjustment, before, after, measurementsBefore, measurementsAfter: measurements.value, pieceLengths: [],
    changedEdges: changes(before.pattern, after.pattern),
    warnings: notes(adjustment, before.pattern, after.pattern),
    measured: [adjustment.kind === 'match-collar' && adjustment.ratio !== undefined ? { kind: 'collar-ratio', ratio: adjustment.ratio } : { kind: 'neck' }],
  });
}

const withAmount = (step: SingleAdjustment, mm: number): SingleAdjustment => ('mm' in step ? { ...step, mm } : step);

/** The largest whole amount in the same direction that keeps the sides smooth. In a compound only its length is made smaller. */
function possibleAmount(before: PatternSession, adjustment: Adjustment): string {
  const steps = adjustment.kind === 'compound' ? adjustment.steps : [adjustment], lengths = steps.filter(({ kind }) => kind === 'change-length');
  const target = adjustment.kind === 'compound' ? (lengths.length === 1 ? lengths[0] : undefined) : adjustment;
  if (!target || !('mm' in target)) return '조정량을 줄여 주세요.';
  const amount = largestAmount(target.mm, (mm) => {
    const smaller = steps.map((step) => (step === target ? withAmount(step, mm) : step));
    const result = change(before, adjustment.kind === 'compound' ? { ...adjustment, steps: smaller } : smaller[0]!);
    return result.ok && !sharpProblem(before, result.value.after);
  });
  return amountText(amount, adjustment.kind === 'compound' ? '기장은 이 도면에서' : undefined);
}

/** Every change ends with a check of the seams that the changed lines belong to. */
export function preview(before: PatternSession, adjustment: Adjustment): Result<SolutionPreview, PatternError> {
  const result = change(before, adjustment);
  if (!result.ok) {
    const message = refusalOf(before.pattern, adjustment);
    return message ? err({ ...result.error, message }) : result;
  }
  const sharp = rulesOf(before).refusesSharpSides ? sharpProblem(before, result.value.after) : null;
  if (sharp) return err({ code: 'invalid-geometry', message: `${sharp} ${possibleAmount(before, adjustment)}` });
  const { measured = [], ...draft } = result.value;
  const steps = adjustment.kind === 'compound' ? adjustment.steps : [adjustment];
  const report = checkSeams(before, draft.after, steps.find((step) => step.kind === 'match-collar')?.ratio);
  const { seams, notes: corners } = steps.some(({ kind }) => kind === 'shift-shoulder-seam') ? settleCorners(report.seams) : { seams: report.seams, notes: [] };
  const bends = bendWarnings(seams, sideNoted(measured));
  const unsewable = unsewableWarnings({ seams });
  const warnings = [...draft.warnings, ...unsewable, ...measuredNotes(before, draft.after, measured), ...corners, ...seamWarnings({ ...report, seams }), ...bends];
  const cutWarnings = [...unsewable, ...measuredCutNotes(before, draft.after, measured), ...lengthWarnings({ seams }), ...bends];
  // Every step of a compound has its own words for the same reminder.
  const isDraft = adjustment.kind === 'compound';
  return ok({ ...draft, ...report, seams, cutWarnings, warnings: isDraft ? [CUT_LINE_NOTE, ...warnings.filter((text) => text !== CUT_LINE_NOTE && !SEAM_NOTES.includes(text))] : warnings });
}
