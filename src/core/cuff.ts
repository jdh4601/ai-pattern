import type { OpenOptions, Pattern, PatternError, PatternPiece, PatternSession, Point, SeamJoint, UpDirection } from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import { amountText, largestAmount } from './amount';
import type { DxfDocument } from './dxf/document';
import { add, dot, length, notchLayers, scale, span } from './geometry';
import { changeLength, freeWithin, MAX_CHANGE, pieceLength } from './hem';
import { upDirection } from './neck';
import { DIRECTIONS } from './orientation';
import { readPattern } from './pattern';
import { rulesOf } from './rules';
import { checkSeams } from './seams/check';
import { checkLengthSides } from './seams/length';
import { CUFF_END } from './seams/kink';
import { readSeams } from './seams/shape';
import { transform } from './transform';

type Shift = (point: Point, layer: number) => Point;
/** Lines of the cuff itself: the outline, its copy, the marks on its points and the notches. */
const OUTLINE: ReadonlySet<number> = new Set([1, 84, 2, 3, ...notchLayers]);
/** An inner line that ends this near a side seam ends on it. */
const ON_SIDE = 2;
/** Millimetres that must be left between the new cuff and what is drawn above it. */
const LEFT = 1;

/**
 * Cuts a sleeve parallel to its cuff, or makes it longer in the same way. The corners slide along the straight ends of
 * the side seams, so these get no new corner, and the cuff becomes wider or narrower. Null when something is in the way.
 */
export function slideCuff(piece: PatternPiece, mm: number): Shift | null {
  const shape = readSeams(piece);
  if (shape?.part !== 'sleeve' || shape.sides.length !== 2 || Math.abs(mm) > MAX_CHANGE * pieceLength(piece)) return null;
  const up = upDirection(piece), low = Math.min(...piece.outline.map((p) => dot(p, up)));
  const above = (p: Point) => dot(p, up) - low, across = (p: Point) => p.x * up.y - p.y * up.x;
  const sides = shape.sides.map(({ points: [corner, second] }) => {
    const slope = across(span([corner!, second!])) / dot(span([corner!, second!]), up);
    return { slope, top: above(second!), at: (height: number) => across(corner!) + slope * (height - above(corner!)) };
  });
  const [a, b] = [sides[0]!, sides[1]!], end = Math.min(a.top, b.top), aboveCorners = new Set(shape.sides.flatMap(({ points }) => points.slice(1)));
  const cuffTop = Math.max(0, ...piece.outline.filter((p) => !aboveCorners.has(p) && above(p) < end).map(above));
  const { low: from, high: to } = freeWithin([piece], { low: cuffTop, high: end });
  if (!sides.every(({ slope }) => Number.isFinite(slope)) || to - from < LEFT + Math.max(0, -mm)) return null;
  return (p, layer) => {
    const height = above(p), x = across(p), rise = -mm * Math.min(1, Math.max(0, (to - height) / (to - from)));
    const share = (x - a.at(height)) / (b.at(height) - a.at(height));
    const near = sides.find((side) => Math.abs(x - side.at(height)) <= ON_SIDE);
    const slope = OUTLINE.has(layer) ? a.slope + share * (b.slope - a.slope) : near?.slope ?? 0;
    return add(p, add(scale(up, rise), scale({ x: up.y, y: -up.x }, slope * rise)));
  };
}

export interface LengthDrawing { doc: DxfDocument; /** Sleeves whose cuff has moved along the side seams. */ slid: readonly string[]; options: OpenOptions }

/** The joints where the ends of the cuff meet when these sleeves are sewn. */
function cuffJoints(before: PatternSession, drawn: Pattern, sleeves: readonly PatternPiece[]): SeamJoint[] {
  return checkSeams(before, { ...before, pattern: drawn }).seams
    .filter(({ pair }) => pair.kind === 'underarm' && pair.a.some(({ pieceId }) => sleeves.some(({ id }) => id === pieceId)))
    .flatMap(({ joints }) => joints.filter(({ at }) => at === CUFF_END));
}

function isKinked(doc: DxfDocument, before: PatternSession, sleeves: readonly PatternPiece[]): boolean {
  const drawn = readPattern(doc, before.options), original = before.baseline?.original.pattern;
  if (!drawn.ok) return false;
  return cuffJoints(before, drawn.value, sleeves).some(({ status }) => status !== 'ok') || sleeves.some((piece) => {
    const next = drawn.value.pieces.find(({ id }) => id === piece.id);
    return !!next && checkLengthSides(piece, next, original?.pieces.find(({ id }) => id === piece.id)).isSharp;
  });
}

/**
 * A sleeve can become so short and wide that its shape no longer shows its upper end or its side seams. A change does not
 * turn a piece, so what was known before is told to the drawing. Null when the side seams cannot be found even then.
 */
function keptOptions(doc: DxfDocument, { pattern, options }: PatternSession, slid: readonly string[]): OpenOptions | null {
  const sleeves = pattern.pieces.filter(({ name }) => slid.includes(name));
  const lostIn = (told: OpenOptions, isLost: (piece: PatternPiece) => boolean) => {
    const drawn = readPattern(doc, told);
    return drawn.ok ? sleeves.filter(({ id }) => drawn.value.pieces.some((piece) => piece.id === id && isLost(piece))) : [];
  };
  const turned = lostIn(options, ({ upSource }) => upSource === 'guess').flatMap(({ id, up }): [string, UpDirection][] => {
    const name = (Object.keys(DIRECTIONS) as UpDirection[]).find((one) => up && dot(DIRECTIONS[one], up) > 0.999);
    return name ? [[id, name]] : [];
  });
  const directed: OpenOptions = turned.length ? { ...options, pieceUp: { ...options.pieceUp, ...Object.fromEntries(turned) } } : options;
  const short = lostIn(directed, (piece) => !readSeams(piece)).map(({ id }) => id);
  if (!short.length) return directed;
  const told: OpenOptions = { ...directed, shortSleeves: [...new Set([...(options.shortSleeves ?? []), ...short])] };
  return lostIn(told, (piece) => !readSeams(piece)).length ? null : told;
}

/** Neither way of drawing may leave more than 5° at the end of a cuff. */
function jointProblem(doc: DxfDocument, before: PatternSession, sleeves: readonly PatternPiece[]): string | null {
  const drawn = readPattern(doc, before.options);
  const joint = drawn.ok && cuffJoints(before, drawn.value, sleeves).find(({ status }) => status === 'unresolved');
  return joint ? `소매 옆선을 봉제했을 때 ${CUFF_END} 끝에 ${joint.isFromOriginal ? '원본보다 ' : ''}${Math.abs(joint.change).toFixed(1)}° 꺾임이 새로 생겨 기준(5°)을 넘습니다.` : null;
}

/** A cuff keeps its width as long as neither the side seams nor the ends of the cuff turn by more than 3° (rounds/M1-maker-3.md). */
function drawEither(doc: DxfDocument, before: PatternSession, pieces: readonly PatternPiece[], mm: number): Result<Omit<LengthDrawing, 'options'>, PatternError> {
  const pattern: Pattern = before.pattern, kept = changeLength(doc, pattern, pieces, mm);
  const slides = pieces.flatMap((piece) => { const shift = slideCuff(piece, mm); return shift ? [{ piece, shift }] : []; });
  if (!slides.length || (kept.ok && !isKinked(kept.value, before, slides.map(({ piece }) => piece)))) return kept.ok ? ok({ doc: kept.value, slid: [] }) : err(kept.error);
  const rest = pieces.filter((piece) => !slides.some((slide) => slide.piece === piece));
  // The other pieces are drawn as they would be without this, or alone when the sleeve was what left no room.
  const others = rest.length ? changeLength(doc, pattern, kept.ok ? pieces : rest, mm, rest) : ok(doc);
  if (!others.ok) return others;
  return ok({ doc: slides.reduce((current, { piece, shift }) => transform(current, piece.id, pattern, shift), others.value), slid: slides.map(({ piece }) => piece.name) });
}

export function drawLength(doc: DxfDocument, before: PatternSession, pieces: readonly PatternPiece[], mm: number): Result<LengthDrawing, PatternError> {
  if (!rulesOf(before).slidesCuff) {
    const kept = changeLength(doc, before.pattern, pieces, mm);
    return kept.ok ? ok({ doc: kept.value, slid: [], options: before.options }) : kept;
  }
  const drawn = drawEither(doc, before, pieces, mm);
  if (!drawn.ok) return drawn;
  const options = keptOptions(drawn.value.doc, before, drawn.value.slid);
  const problem = jointProblem(drawn.value.doc, before, pieces.filter(({ kind }) => kind === 'sleeve')) ?? (options ? null : '소매 옆선이 너무 짧아져 봉제선을 확인할 수 없습니다.');
  if (!problem && options) return ok({ ...drawn.value, options });
  return err({ code: 'invalid-geometry', message: `${problem} ${amountText(largestAmount(mm, (less) => drawLength(doc, before, pieces, less).ok))}` });
}

/**
 * Length of the cuff line and its width from corner to corner, or null when the side seams cannot be read. The corners are
 * looked for in `from`, an earlier drawing of the piece, because the sides of a very short sleeve are not found any more.
 */
export function cuffSize(piece: PatternPiece, from = piece): { line: number; width: number } | null {
  const shape = readSeams(from), points = piece.outline.slice(0, -1);
  if (shape?.part !== 'sleeve' || shape.sides.length !== 2 || from.outline.length !== piece.outline.length) return null;
  const [i, j] = shape.sides.map((side) => from.outline.indexOf(side.points[0]!)).sort((a, b) => a - b) as [number, number]; // there are two sides
  if (i < 0 || j >= points.length) return null;
  const one = points.slice(i, j + 1), other = [...points.slice(j), ...points.slice(0, i + 1)];
  // The other way round leads over the side seams and the cap.
  return { line: Math.min(length(one), length(other)), width: length([points[i]!, points[j]!]) };
}
