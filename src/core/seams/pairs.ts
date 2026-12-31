import type { ConfirmedSeam, Pattern, PatternPiece, SeamKind, SeamPair, SeamPart, SeamQuestion } from '../../shared/pattern';
import { dot, length, norm, span } from '../geometry';
import { upDirection } from '../neck';
import { frontOrBack, isCollar, isUnconfirmed } from '../piece-kind';
import { answerOf, confirmedPairs, contradicts } from './confirmed';
import { capOptions, collarOptions, pairOf as pair, straightOptions, totalOf as total } from './options';
import { readSeams, reversed, splitPiece, type SeamLine, type SeamShape } from './shape';

export interface SeamFindings { pairs: readonly SeamPair[]; questions: readonly SeamQuestion[] }

/** Largest difference of two lines that can still be one seam, as a share of the longer one. */
const SAME_SEAM = 0.05, SAME_EDGE = 0.02;
/** A cap is at most this much shorter or longer than its armhole. */
const CAP: readonly [number, number] = [0.97, 1.12];
/** Collars and ribs are as long as the neck or shorter. Half of it means that a fold is not marked. */
const COLLAR: readonly [number, number] = [0.7, 1.1];
/** Sleeves whose caps differ less than this are the left and right one, or two lengths of the same sleeve. */
const TWIN_MM = 1;

const NONE: SeamFindings = { pairs: [], questions: [] };
const partOf = ({ piece }: SeamShape, { edgeIds, points }: SeamLine, copies = 1): SeamPart =>
  ({ pieceId: piece.id, pieceName: piece.name, edgeIds, points, copies });
const within = (value: number, [low, high]: readonly [number, number]) => value >= low && value <= high;
const isClose = (a: number, b: number, share: number) => Math.abs(a - b) <= share * Math.max(a, b);

/** Without `options` they are the candidates of nearly the same length. */
const ask = (kind: SeamKind, reason: string, candidates: readonly SeamPart[], options: readonly SeamPair[] = straightOptions(kind, candidates, SAME_SEAM)): SeamFindings =>
  ({ pairs: [], questions: [{ kind, reason, candidates, options }] });
const found = (...pairs: SeamPair[]): SeamFindings => ({ pairs, questions: [] });
const merge = (all: readonly SeamFindings[]): SeamFindings =>
  ({ pairs: all.flatMap(({ pairs }) => pairs), questions: all.flatMap(({ questions }) => questions) });

interface Garment {
  pattern: Pattern;
  fronts: readonly PatternPiece[];
  backs: readonly PatternPiece[];
  shapes: ReadonlyMap<string, SeamShape>;
  /** Pieces as tall as a side seam that no name or shape explains. */
  strangers: readonly PatternPiece[];
}

const is = (part: 'front' | 'back') => ({ role, kind }: PatternPiece) => role === part || (kind === part && role !== 'front' && role !== 'back' && role !== 'collar');
const heightOf = (piece: PatternPiece) => {
  const levels = piece.outline.map((p) => dot(p, upDirection(piece)));
  return Math.max(...levels) - Math.min(...levels);
};

function readGarment(pattern: Pattern): Garment {
  const shapes = new Map(pattern.pieces.flatMap((piece) => {
    const shape = readSeams(piece);
    return shape ? [[piece.id, shape] as const] : [];
  }));
  const fronts = pattern.pieces.filter(is('front')), backs = pattern.pieces.filter(is('back'));
  const sides = [...fronts, ...backs].flatMap(({ id }) => shapes.get(id)?.sides ?? []);
  const shortest = Math.min(...sides.map(({ points }) => norm(span(points))));
  const strangers = pattern.pieces.filter((piece) => !piece.kind && !is('front')(piece) && !is('back')(piece) && piece.role !== 'collar' &&
    heightOf(piece) >= 0.5 * shortest);
  return { pattern, fronts, backs, shapes, strangers };
}

type Bodies = readonly [front: SeamShape, back: SeamShape];

/** The only front and the only back whose lines can be read, or the reason why there is no such couple. */
function bodiesOf({ fronts, backs, shapes }: Garment): Bodies | string {
  if (!fronts.length || !backs.length) return '앞판과 뒤판을 이름으로 알 수 없습니다. 함께 봉제할 선을 골라 주세요.';
  if (fronts.length > 1 || backs.length > 1) return '앞판이나 뒤판이 여러 개입니다. 함께 봉제할 선을 골라 주세요.';
  const front = shapes.get(fronts[0]!.id), back = shapes.get(backs[0]!.id);
  const unread = !front ? fronts[0]! : !back ? backs[0]! : null;
  if (unread) {
    return isUnconfirmed(unread) ? `‘${unread.name}’의 위아래를 먼저 확인해 주세요.` : `‘${unread.name}’에서 옆선, 어깨선, 암홀을 구분할 수 없습니다.`;
  }
  if (front!.isHalf !== back!.isHalf) return '앞판과 뒤판 중 하나만 반쪽 도면이라 봉제선의 짝을 확인할 수 없습니다.';
  return [front!, back!];
}

/** Drawn face up, the left of a whole front meets the right of a whole back. */
const facing = <T>(items: readonly T[]): readonly T[] => [...items].reverse();
const isEven = (lines: readonly SeamLine[]) => lines.length < 2 || Math.abs(length(lines[0]!.points) - length(lines[1]!.points)) <= TWIN_MM;

function bodySeam(kind: 'side' | 'shoulder', [front, back]: Bodies, linesOf: (shape: SeamShape) => readonly SeamLine[]): SeamFindings {
  const a = linesOf(front).map((line) => partOf(front, line)), b = facing(linesOf(back)).map((line) => partOf(back, line));
  if (!a.length && !b.length) return NONE;
  if (a.length !== b.length) return ask(kind, '앞판과 뒤판의 선 구성이 달라 짝을 확인할 수 없습니다.', [...a, ...b]);
  if (!isEven(linesOf(front)) || !isEven(linesOf(back))) return ask(kind, '좌우 길이가 달라 어느 쪽끼리 봉제하는지 알 수 없습니다.', [...a, ...b]);
  if (!a.every((part, i) => isClose(total([part]), total([b[i]!]), SAME_SEAM))) {
    return ask(kind, '앞판과 뒤판의 길이 차이가 커서 함께 봉제할 선인지 확인할 수 없습니다.', [...a, ...b]);
  }
  return found(...a.map((part, i) => pair(kind, [part], [b[i]!])));
}

function sideSeams(garment: Garment, bodies: Bodies): SeamFindings {
  if (!garment.strangers.length) return bodySeam('side', bodies, ({ sides }) => sides);
  const names = garment.strangers.map(({ name }) => `‘${name}’`).join(', ');
  return ask('side', `${names} 조각이 앞판과 뒤판 사이에 들어가는지 알 수 없습니다. 함께 봉제할 선을 골라 주세요.`,
    bodies.flatMap((shape) => shape.sides.map((line) => partOf(shape, line))));
}

const linesOfSleeve = (shape: SeamShape) => (shape.cap ? [shape.cap] : shape.armholes).map((line) => partOf(shape, line));

function setInSleeve([front, back]: Bodies, sleeve: SeamShape): SeamFindings {
  const cap = partOf(sleeve, sleeve.cap!); // the caller has checked the kind of sleeve
  // Along the cap from one underarm to the other: up the front and down the back.
  const seams = front.armholes.map((line, i) => [partOf(front, line), partOf(back, reversed(facing(back.armholes)[i]!))]);
  if (!seams.every((armhole) => within(total([cap]) / total(armhole), CAP))) {
    return ask('armhole-cap', '암홀과 소매산의 길이 차이가 커서 함께 봉제할 선인지 확인할 수 없습니다.', [...seams.flat(), cap], []);
  }
  return found(...seams.map((armhole) => pair('armhole-cap', armhole, [cap])));
}

function raglanSleeve([front, back]: Bodies, sleeve: SeamShape): SeamFindings {
  const [f, b] = [partOf(front, front.armholes[0]!), partOf(back, back.armholes[0]!)];
  const lines = linesOfSleeve(sleeve);
  const fits = [lines, facing(lines)].filter(([x, y]) => isClose(total([f]), total([x!]), SAME_EDGE) && isClose(total([b]), total([y!]), SAME_EDGE));
  if (fits.length !== 1) return ask('armhole-cap', '래글런 소매의 앞뒤를 길이로 구분할 수 없습니다. 함께 봉제할 선을 골라 주세요.', [f, b, ...lines]);
  return found(pair('armhole-cap', [f], [fits[0]![0]!]), pair('armhole-cap', [b], [fits[0]![1]!]));
}

/** Every sleeve of the garment, or the reason why it is not clear which of them belongs to this armhole. */
function sleevesOf({ pattern, shapes }: Garment, [front, back]: Bodies): readonly SeamShape[] | string {
  const pieces = pattern.pieces.filter(({ kind }) => kind === 'sleeve');
  const sleeves = pieces.flatMap(({ id }) => shapes.get(id) ?? []);
  if (sleeves.length !== pieces.length) {
    return pieces.length > 1 ? '모양이 다른 소매가 있어 어느 소매를 다는지 알 수 없습니다.' : '소매산과 소매 옆선을 구분할 수 없습니다.';
  }
  const isSetIn = front.shoulders.length > 0;
  if (isSetIn !== back.shoulders.length > 0 || sleeves.some(({ cap }) => !!cap !== isSetIn)) return '몸판의 암홀과 소매의 모양이 서로 맞지 않습니다.';
  const lengths = sleeves.map((sleeve) => total(linesOfSleeve(sleeve)));
  return Math.max(...lengths) - Math.min(...lengths) > TWIN_MM ? '소매산 길이가 다른 소매가 있어 어느 소매를 다는지 알 수 없습니다.' : sleeves;
}

/** A raglan sleeve is sewn to each body by a line of its own. */
function armholeOptions({ shapes }: Garment, lines: readonly SeamPart[]): readonly SeamPair[] {
  const isSleeve = ({ pieceId }: SeamPart) => shapes.get(pieceId)?.part === 'sleeve', isCap = (part: SeamPart) => !!shapes.get(part.pieceId)?.cap;
  const bodies = lines.filter((part) => !isSleeve(part)), sleeves = lines.filter(isSleeve);
  const raglan = bodies.flatMap((body) => straightOptions('armhole-cap', [body, ...sleeves.filter((part) => !isCap(part))], SAME_EDGE)
    .filter(({ a }) => a[0] === body));
  return [...capOptions(bodies, sleeves.filter(isCap), CAP), ...raglan];
}

function armholeSeams(garment: Garment, bodies: Bodies): SeamFindings {
  if (!garment.pattern.pieces.some(({ kind }) => kind === 'sleeve')) return NONE;
  const sleeves = sleevesOf(garment, bodies);
  const askCap = (reason: string) => {
    const lines = candidates();
    return ask('armhole-cap', reason, lines, armholeOptions(garment, lines));
  };
  const candidates = () => [...bodies, ...garment.shapes.values()].filter((shape, i, all) => all.indexOf(shape) === i && shape.part !== 'leg')
    .flatMap((shape) => (shape.part === 'sleeve' ? linesOfSleeve(shape) : shape.armholes.map((line) => partOf(shape, line))));
  if (typeof sleeves === 'string') return askCap(sleeves);
  if (garment.strangers.length) return askCap('옆판일 수 있는 조각이 있어 암홀 전체를 확인할 수 없습니다.');
  return merge(sleeves.map((sleeve) => (sleeve.cap ? setInSleeve : raglanSleeve)(bodies, sleeve)));
}

function neckParts(garment: Garment, bodies: Bodies): SeamPart[] | string {
  const isRaglan = bodies.every(({ shoulders }) => !shoulders.length);
  const sleeves = isRaglan ? sleevesOf(garment, bodies) : [];
  if (typeof sleeves === 'string') return sleeves;
  if ((isRaglan && !sleeves.length) || sleeves.length > 2) return '목둘레에 들어가는 소매를 확인할 수 없습니다.';
  const shapes = [...bodies, ...sleeves];
  if (shapes.some(({ neck }) => !neck)) return '목선을 구분할 수 없습니다.';
  return shapes.map((shape) => partOf(shape, shape.neck!, shape.part === 'sleeve' ? 2 / sleeves.length : shape.isHalf ? 2 : 1));
}

function attachLine(piece: PatternPiece, copies: number): SeamPart[] {
  const longest = Math.max(...piece.edges.map(({ points }) => length(points)));
  const marked = piece.edges.filter(({ role }) => role === 'collar-attach');
  const long = piece.edges.filter(({ points }) => isClose(length(points), longest, 0.0005));
  // Both long edges of a straight band have the same length, so either gives the right value.
  const edge = marked[0] ?? (long.length === 2 && piece.edges.length === 4 ? long[0] : undefined);
  return edge ? [{ pieceId: piece.id, pieceName: piece.name, edgeIds: [edge.id], points: edge.points, copies }] : [];
}

function neckSeam(garment: Garment, bodies: Bodies, collarCopies: number): SeamFindings {
  const collars = garment.pattern.pieces.filter(isCollar);
  const lines = collars.flatMap((piece) => attachLine(piece, collarCopies));
  const neck = neckParts(garment, bodies);
  if (!collars.length) return uncheckedNeck(typeof neck === 'string' ? necksOf(bodies) : neck);
  if (collars.length > 1) return ask('neck-collar', '카라가 여러 개라 어느 것을 다는지 알 수 없습니다.', lines, typeof neck === 'string' ? [] : collarOptions(neck, lines, COLLAR));
  if (!lines.length) return ask('neck-collar', '카라에서 목에 다는 선을 구분할 수 없습니다.', []);
  if (typeof neck === 'string') return ask('neck-collar', neck, lines, []);
  const ratio = total(lines) / total(neck);
  if (within(ratio, COLLAR)) return found(pair('neck-collar', neck, lines));
  return ask('neck-collar', ratio < COLLAR[0] ? '카라가 목둘레보다 훨씬 짧습니다. 골선으로 펼치는 반쪽 도면인지 확인해 주세요.'
    : '카라와 목둘레의 길이 차이가 커서 함께 봉제할 선인지 확인할 수 없습니다.', [...neck, ...lines], []);
}

const necksOf = (shapes: readonly SeamShape[]) => shapes.flatMap((shape) => (shape.neck ? [partOf(shape, shape.neck, shape.isHalf ? 2 : 1)] : []));

/** Says that nothing was compared, instead of leaving the neckline out. */
function uncheckedNeck(lines: readonly SeamPart[]): SeamFindings {
  const reason = '목둘레는 검사하지 않았습니다. 목선에 다는 카라나 리브 조각을 이름으로 알 수 없습니다. 있으면 함께 봉제할 선을 골라 주세요.';
  return lines.length ? { pairs: [], questions: [{ kind: 'neck-collar', reason, candidates: lines, options: [], isOptional: true }] } : NONE;
}

/** A sleeve or leg cut in one piece is closed by sewing its two sides together. */
function ownSeam(shape: SeamShape): SeamFindings {
  const kind = shape.part === 'leg' ? 'inseam' : 'underarm';
  const [a, b] = shape.sides.map((line) => partOf(shape, line));
  if (shape.part === 'body' || shape.isHalf || !a || !b) return NONE;
  if (!shape.piece.kind) return ask('side', `‘${shape.piece.name}’이 어떤 조각인지 이름으로 알 수 없습니다. 양쪽 세로선을 서로 봉제하는지 확인해 주세요.`, [a, b], straightOptions('side', [a, b], SAME_EDGE));
  if (!isClose(total([a]), total([b]), SAME_EDGE)) return ask(kind, `‘${shape.piece.name}’의 양쪽 길이가 달라 서로 봉제하는 선인지 확인할 수 없습니다.`, [a, b]);
  return found(pair(kind, [a], [b]));
}

function legSeams({ shapes }: Garment): SeamFindings {
  const halves = [...shapes.values()].filter(({ part, isHalf }) => part === 'leg' && isHalf);
  if (!halves.length) return NONE;
  return merge((['inseam', 'outseam'] as const).map((kind, i) => {
    const parts = halves.map((shape) => partOf(shape, shape.sides[i]!));
    const sides = new Set(halves.map(({ piece }) => frontOrBack(piece)));
    if (halves.length !== 2 || !sides.has('front') || !sides.has('back')) return ask(kind, '바지 앞판과 뒤판을 하나씩 확인할 수 없습니다. 함께 봉제할 선을 골라 주세요.', parts);
    if (!isClose(total([parts[0]!]), total([parts[1]!]), SAME_SEAM)) return ask(kind, '두 선의 길이 차이가 커서 함께 봉제할 선인지 확인할 수 없습니다.', parts);
    return found(pair(kind, [parts[0]!], [parts[1]!]));
  }));
}

/** One of the two sides of a skirt piece can be its centre, and the drawing does not say which. */
function skirtSeams({ pattern }: Garment): SeamFindings {
  const pieces = pattern.pieces.filter(({ kind }) => kind === 'skirt');
  if (!pieces.length) return NONE;
  const unread = pieces.find(isUnconfirmed);
  if (unread) return ask('side', `스커트 ‘${unread.name}’의 위아래를 먼저 확인해 주세요.`, []);
  const lines = pieces.flatMap((piece) => {
    const parts = splitPiece(piece);
    return parts ? [parts.left, parts.right].map(({ edgeIds, points }): SeamPart => ({ pieceId: piece.id, pieceName: piece.name, edgeIds, points, copies: 1 })) : [];
  });
  return ask('side', '스커트의 옆선과 중심선을 구분할 수 없습니다. 함께 봉제할 선을 골라 주세요.', lines);
}

function upperSeams(garment: Garment, collarCopies: number): SeamFindings {
  const bodies = bodiesOf(garment);
  if (typeof bodies !== 'string') {
    return merge([
      sideSeams(garment, bodies), bodySeam('shoulder', bodies, ({ shoulders }) => shoulders),
      armholeSeams(garment, bodies), neckSeam(garment, bodies, collarCopies),
    ]);
  }
  const candidates = [...garment.shapes.values()].filter(({ part }) => part === 'body');
  if (!garment.fronts.length && !garment.backs.length && !candidates.length) return NONE;
  const lines = (linesOf: (shape: SeamShape) => readonly SeamLine[]) => candidates.flatMap((shape) => linesOf(shape).map((line) => partOf(shape, line)));
  const armholes = [...lines((shape) => shape.armholes), ...[...garment.shapes.values()].filter(({ part }) => part === 'sleeve').flatMap(linesOfSleeve)];
  return merge([
    ask('side', bodies, lines(({ sides }) => sides)), ask('shoulder', bodies, lines(({ shoulders }) => shoulders)),
    ask('armhole-cap', bodies, armholes, armholeOptions(garment, armholes)), uncheckedNeck(necksOf(candidates)),
  ]);
}

const OTHER_SLEEVE = '아직 짝을 확인하지 않은 소매가 있습니다. 이 암홀에 다는 소매라면 함께 봉제할 선을 골라 주세요.';

/** What is left to ask after the answers. An armhole can be answered once for every sleeve. */
function openQuestion(pattern: Pattern, question: SeamQuestion, answers: readonly ConfirmedSeam[], isSleeve: (part: SeamPart) => boolean): SeamQuestion[] {
  const { kind, candidates, options = [] } = question;
  const isUsed = (part: SeamPart) => {
    const line = answerOf(pattern, { kind, a: [part], b: [part] });
    return !!line && answers.some((answer) => contradicts(answer, kind === 'armhole-cap' && !isSleeve(part) ? { ...line, b: [] } : { ...line, a: [] }));
  };
  const left = candidates.filter((part) => !isUsed(part));
  const isAnswered = kind === 'neck-collar' || !candidates.length ? answers.some((answer) => answer.kind === kind) : left.length < candidates.length;
  if (!isAnswered) return [question];
  if (kind === 'neck-collar' || !left.length || (kind === 'armhole-cap' && !left.some(isSleeve))) return [];
  const isOpen = ({ a, b }: SeamPair) => ![...a, ...b].some(isUsed), pieces = new Set(left.map(({ pieceId }) => pieceId));
  const openOptions = options.filter(isOpen);
  // A single line, or the two centres of a skirt, have nothing left to be sewn to.
  const isCentre = !openOptions.length && pattern.pieces.filter(({ id }) => pieces.has(id)).every((piece) => piece.kind === 'skirt');
  if (pieces.size < 2 || isCentre) return [];
  return [{ kind, reason: kind === 'armhole-cap' ? OTHER_SLEEVE : question.reason, candidates: left, options: openOptions }];
}

/** Answers of the user come before everything that the drawing seems to say about the same lines. */
function withAnswers(pattern: Pattern, { shapes }: Garment, found: SeamFindings, confirmed: readonly ConfirmedSeam[]): SeamFindings {
  const pairs = confirmedPairs(pattern, confirmed);
  if (!pairs.length) return found;
  const answers = pairs.flatMap((item) => answerOf(pattern, item) ?? []);
  const isKept = (item: SeamPair) => {
    const lines = answerOf(pattern, item);
    return !lines || !answers.some((answer) => contradicts(answer, lines));
  };
  const isSleeve = ({ pieceId }: SeamPart) => shapes.get(pieceId)?.part === 'sleeve';
  return { pairs: [...found.pairs.filter(isKept), ...pairs], questions: found.questions.flatMap((question) => openQuestion(pattern, question, answers, isSleeve)) };
}

/** `collarCopies` is 2 for a collar drawn up to its fold. `confirmed` is what the user has said. */
export function findSeams(pattern: Pattern, collarCopies = 1, confirmed: readonly ConfirmedSeam[] = []): SeamFindings {
  const garment = readGarment(pattern);
  const found = merge([upperSeams(garment, collarCopies), ...[...garment.shapes.values()].map(ownSeam), legSeams(garment), skirtSeams(garment)]);
  return withAnswers(pattern, garment, found, confirmed);
}
