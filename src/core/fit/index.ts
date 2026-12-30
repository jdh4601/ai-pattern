import { formatCm } from '../../shared/measure';
import type { Measurements, PatternError, PatternPiece, PatternSession, SeamCheck, SeamPair, SingleAdjustment } from '../../shared/pattern';
import { err, ok, type Result } from '../../shared/result';
import { safePiece } from '../armhole-shape';
import { parseDxf, serializeDxf, type DxfDocument } from '../dxf/document';
import { length } from '../geometry';
import { measureGarment } from '../neck';
import { readPattern } from '../pattern';
import { checkSeams, provenSeams } from '../seams/check';
import { readSeams, type SeamShape } from '../seams/shape';
import { followed } from '../seams/walk';
import { brokenPieces, changedPieceError, outlineError } from '../validation';
import { fitCaps, moveCapNotches } from './cap';
import { balanceMove } from './balance';
import { applyField, movePiece } from './field';
import { shiftSeam } from './seam-shift';
import { slopeField } from './slope';

export type FitAdjustment = Extract<SingleAdjustment, { kind: 'change-shoulder-slope' | 'shift-shoulder-seam' | 'change-body-balance' }>;
const KINDS: ReadonlySet<string> = new Set<FitAdjustment['kind']>(['change-shoulder-slope', 'shift-shoulder-seam', 'change-body-balance']);
export const isFit = (adjustment: { kind: string }): adjustment is FitAdjustment => KINDS.has(adjustment.kind);

/** The most for one fitting, set by the pattern maker in rounds/fit-rules-maker.md. */
const MAX_MM = 10, FIRST_MM = 5;

const refuse = (message: string) => err({ code: 'invalid-geometry', message } as const);
const badRequest = (message: string) => err({ code: 'invalid-adjustment', message } as const);

function shapesOf({ pattern }: PatternSession, doc: DxfDocument, names: readonly string[]): Result<readonly SeamShape[], PatternError> {
  const shapes: SeamShape[] = [];
  if (!names.length || new Set(names).size !== names.length) return badRequest('수정할 앞판이나 뒤판을 확인해 주세요.');
  for (const name of names) {
    const found = pattern.pieces.filter((piece) => piece.name === name), piece = found[0];
    if (!piece || found.length > 1) return badRequest(`‘${name}’ 조각을 찾을 수 없습니다.`);
    if (!safePiece(doc, pattern, piece)) return refuse(`‘${name}’에 완성선이 따로 있거나 외곽선이 겹쳐 있어 수정할 수 없습니다.`);
    const shape = readSeams(piece);
    if (shape?.part !== 'body' || !shape.shoulders.length) return refuse(`‘${name}’에서 어깨선과 암홀을 구분할 수 없습니다.`);
    shapes.push(shape);
  }
  return ok(shapes);
}

/** Measurements that a change may alter. */
const FREE: Readonly<Record<FitAdjustment['kind'], ReadonlySet<keyof Measurements>>> = {
  'change-shoulder-slope': new Set(['armholeTotal', 'frontShoulder', 'backShoulder']),
  'shift-shoulder-seam': new Set(['frontNeckHalf', 'backNeckHalf', 'frontNeckDepth', 'frontNeckWidth', 'backNeckWidth', 'frontShoulder', 'backShoulder']),
  'change-body-balance': new Set(['armholeTotal']),
};
/** Redrawing a curve through the same number of points changes its length a little. */
const DRAWN = 0.5;

function keepsRest(before: PatternSession, after: PatternSession, kind: FitAdjustment['kind']): boolean {
  if (!before.measurements.ok || !after.measurements.ok) return before.measurements.ok === after.measurements.ok;
  const old = before.measurements.value, next = after.measurements.value;
  return (Object.keys(old) as (keyof Measurements)[]).every((key) => FREE[kind].has(key) || Math.abs(old[key] - next[key]) <= DRAWN);
}

/** Moving the seam line leaves the sewn shape alone, so an angle there is not new. The seam check still mentions it. */
export function seamProblem(seams: readonly SeamCheck[], kind?: FitAdjustment['kind']): string | null {
  const shoulder = seams.find(({ pair, newGap }) => pair.kind === 'shoulder' && Math.abs(newGap) > 2.05);
  if (shoulder) return `앞뒤 어깨선 길이의 차이가 새로 ${formatCm(Math.abs(shoulder.newGap))}cm 생깁니다. 조정량을 줄이거나 앞판과 뒤판을 함께 수정해 주세요.`;
  if (kind === 'shift-shoulder-seam') return null;
  const joint = seams.filter(({ pair }) => pair.kind === 'shoulder').flatMap(({ joints }) => joints).find(({ status }) => status === 'unresolved');
  return joint ? `봉제했을 때 ${joint.at}에 ${Math.abs(joint.change).toFixed(1)}° 꺾임이 새로 생깁니다. 조정량을 줄여 주세요.` : null;
}

interface Drawing { doc: DxfDocument; session: PatternSession }

function read(before: PatternSession, doc: DxfDocument, broken: readonly string[]): Result<Drawing, PatternError> {
  const pattern = readPattern(doc, before.options);
  if (!pattern.ok) return pattern;
  const problem = outlineError(doc, pattern.value, broken);
  if (problem) return refuse(problem);
  return ok({ doc, session: { source: serializeDxf(doc), options: before.options, brokenPieces: broken,
    pattern: { ...pattern.value, placements: before.pattern.placements }, measurements: measureGarment(pattern.value, doc) } });
}

/** The caps follow the armholes. When they cannot, the body alone is changed and the warning says so. */
function withSleeves(before: PatternSession, body: Drawing, caps: readonly SeamPair[], broken: readonly string[]): Drawing | null {
  if (!caps.length) return null;
  const doc = parseDxf(before.source);
  const pieces = new Set(caps.map(({ b }) => b[0]!.pieceId));
  if (!doc.ok || before.pattern.pieces.some((piece) => pieces.has(piece.id) && !safePiece(doc.value, before.pattern, piece))) return null;
  const fitted = fitCaps(body.doc, before.pattern, body.session.pattern, caps);
  const longer = fitted && read(before, fitted, broken);
  if (!longer?.ok) return null;
  const marked = read(before, moveCapNotches(longer.value.doc, before, longer.value.session.pattern, caps), broken);
  return marked.ok ? marked.value : null;
}

function armholeNote(before: PatternSession, after: PatternSession, shapes: readonly SeamShape[]): string {
  const changes = shapes.map(({ piece, armholes }) => {
    const line = armholes[0]!, part = { pieceId: piece.id, pieceName: piece.name, edgeIds: line.edgeIds, points: line.points, copies: 1 };
    const next = followed(before.pattern, after.pattern, { id: '', kind: 'armhole-cap', a: [part], b: [] });
    return `‘${piece.name}’ ${formatCm(length(line.points))}cm → ${formatCm(length(next?.a[0]?.points ?? line.points))}cm`;
  });
  return `소매산은 함께 고치지 못했습니다. 바뀐 암홀 길이(${changes.join(', ')})에 소매산과 노치를 맞춰 주세요.`;
}

function redraw(doc: DxfDocument, before: PatternSession, shapes: readonly SeamShape[], { kind, mm }: FitAdjustment): Result<DxfDocument, PatternError> {
  if (kind === 'shift-shoulder-seam') {
    const pairs = provenSeams(before).filter((pair) => pair.kind === 'shoulder');
    if (shapes.length !== 2 || !pairs.length || pairs.some(({ a, b }) => ![a, b].every(([part]) => shapes.some(({ piece }) => piece.id === part!.pieceId)))) {
      return badRequest('함께 봉제하는 앞판과 뒤판을 하나씩 골라 주세요.');
    }
    const shifted = shiftSeam(doc, before.pattern, shapes, pairs, mm);
    return typeof shifted === 'string' ? refuse(shifted) : ok(shifted);
  }
  let current = doc;
  for (const shape of shapes) {
    const field = kind === 'change-body-balance' ? balanceMove(shape, mm) : slopeField(shape, mm);
    if (typeof field === 'string') return refuse(`‘${shape.piece.name}’ 조각: ${field}`);
    current = typeof field === 'function' ? applyField(current, before.pattern, shape.piece, field) : movePiece(current, before.pattern, shape.piece, field);
  }
  return ok(current);
}

function notesFor({ kind, mm }: FitAdjustment, before: PatternSession, after: PatternSession, shapes: readonly SeamShape[], isWhole: boolean): string[] {
  const large = Math.abs(mm) > FIRST_MM ? [`한 번에 ${FIRST_MM}mm를 넘는 수정입니다. 본재단 전에 가봉으로 확인해 주세요.`] : [];
  if (kind === 'shift-shoulder-seam') {
    return [`카라와 소매에 어깨선 맞춤 노치가 있으면 ${Math.abs(mm)}mm ${mm > 0 ? '앞으로' : '뒤로'} 옮겨졌는지 확인해 주세요. 카라의 노치는 옮기지 않았습니다.`,
      '어깨선과 나란한 내부선은 함께 옮겼고, 노치에서 시작하는 내부선은 그대로 두었습니다. 용도를 확인해 주세요.', ...large];
  }
  const placket = kind === 'change-body-balance' ? ['앞트임이나 목에 이어진 내부선은 길이를 유지한 채 함께 옮겼습니다. 단추 위치와 안단, 심지, 안감을 확인해 주세요.'] : [];
  return [...placket, isWhole ? '바뀐 암홀 길이만큼 소매산 높이와 어깨 노치도 함께 고쳤습니다. 소매산의 노치가 옮겨졌으니 가봉에서 소매 방향을 확인하고, 소매 안감이 있으면 같이 맞춰 주세요.' : armholeNote(before, after, shapes), ...large];
}

export function adjustFit(before: PatternSession, adjustment: FitAdjustment): Result<{ after: PatternSession; warnings: readonly string[] }, PatternError> {
  const { mm, pieceNames } = adjustment;
  if (!Number.isFinite(mm) || mm === 0) return badRequest('조정량을 확인해 주세요.');
  if (Math.abs(mm) > MAX_MM) return badRequest(`한 번에 ${MAX_MM}mm까지만 바꿀 수 있습니다. 가봉한 뒤 다시 조정해 주세요.`);
  const doc = parseDxf(before.source);
  if (!doc.ok) return doc;
  const shapes = shapesOf(before, doc.value, pieceNames);
  if (!shapes.ok) return shapes;
  const problem = changedPieceError(doc.value, before.pattern, shapes.value.map(({ piece }): PatternPiece => piece));
  if (problem) return refuse(problem);
  const redrawn = redraw(doc.value, before, shapes.value, adjustment);
  if (!redrawn.ok) return redrawn;
  const broken = brokenPieces(doc.value, before.pattern);
  const body = read(before, redrawn.value, broken);
  if (!body.ok) return body;
  const caps = provenSeams(before).filter(({ kind }) => kind === 'armhole-cap');
  const whole = withSleeves(before, body.value, caps, broken);
  const after = (whole ?? body.value).session;
  if (!keepsRest(before, after, adjustment.kind)) return refuse('목둘레나 카라 길이가 함께 바뀌어 수정하지 않았습니다. 조정량을 줄여 주세요.');
  const seam = seamProblem(checkSeams(before, after).seams, adjustment.kind);
  if (seam) return refuse(seam);
  return ok({ after, warnings: ['수정한 선의 시접과 노치 위치를 확인해 주세요.', ...notesFor(adjustment, before, after, shapes.value, whole !== null)] });
}
