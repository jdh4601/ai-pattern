import type { Pattern, PatternError, PatternSession, SeamCheck, SeamLengthChange } from '../../shared/pattern';
import { err, ok, type Result } from '../../shared/result';
import { safePiece } from '../armhole-shape';
import type { DxfDocument } from '../dxf/document';
import type { Measured } from '../measured-notes';
import { checkSeams, SEAM } from '../seams/check';
import { statusOf } from '../seams/limits';
import { judgeGap } from '../seams/since';
import { fitCapHeights, sewnCaps } from './sleeve-width';

interface Drawn { doc: DxfDocument; after: PatternSession }
type Read = (doc: DxfDocument) => Result<Drawn, PatternError>;

const gapsOf = (seam: SeamCheck): readonly SeamLengthChange[] => [seam, ...seam.sections];
const largest = (gaps: readonly SeamLengthChange[]) => gaps.reduce((a, b) => (Math.abs(b.newGap) > Math.abs(a.newGap) ? b : a));

/** The armholes that no longer fit their caps, with the change that is furthest off. */
function openCaps(first: PatternSession, after: PatternSession): { name: string; gap: SeamLengthChange }[] {
  return checkSeams(first, after).seams.filter(({ pair }) => pair.kind === 'armhole-cap')
    .map((seam) => ({ name: seam.pair.b[0]!.pieceName, gap: largest(gapsOf(seam)) }))
    .filter(({ gap }) => statusOf(gap.newGap, SEAM) !== 'ok');
}

/** The drawing with the caps of these sleeves fitted, or null when one of them cannot follow or would get a new kink. */
function withCaps(drawn: Drawn, first: PatternSession, names: readonly string[], read: Read): Drawn | null {
  const caps = sewnCaps(first, names), pattern: Pattern = drawn.after.pattern;
  if (names.some((name) => !caps.some(({ b }) => b[0]!.pieceName === name))) return null;
  if (pattern.pieces.some((piece) => names.includes(piece.name) && !safePiece(drawn.doc, pattern, piece))) return null;
  const doc = fitCapHeights(drawn.doc, first, pattern, caps), fitted = doc.ok ? read(doc.value) : doc;
  if (!fitted.ok || openCaps(first, fitted.value.after).length) return null;
  const isKinked = checkSeams(first, fitted.value.after).seams.some(({ pair, joints }) =>
    pair.kind === 'underarm' && names.includes(pair.a[0]!.pieceName) && joints.some(({ status }) => status === 'unresolved'));
  return isKinked ? null : fitted.value;
}

/**
 * A wider or narrower body changes the armhole a little. By M1-maker-1.md the caps follow from 1 mm on. When they cannot,
 * the difference is told in millimetres, or refused beyond 2 mm.
 */
export function fitToBody(drawn: Drawn, first: PatternSession, read: Read): Result<{ drawn: Drawn; measured: readonly Measured[] }, PatternError> {
  const open = openCaps(first, drawn.after), names = [...new Set(open.map(({ name }) => name))];
  if (!names.length) return ok({ drawn, measured: [] });
  const fitted = withCaps(drawn, first, names, read);
  if (fitted) return ok({ drawn: fitted, measured: [{ kind: 'body-width', pieceNames: names }] });
  const refused = open.filter(({ gap }) => judgeGap(gap, SEAM) === 'unresolved');
  if (!refused.length) return ok({ drawn, measured: [{ kind: 'cap-gap', pieceNames: names }] });
  const { name, gap } = refused.reduce((a, b) => (Math.abs(b.gap.newGap) > Math.abs(a.gap.newGap) ? b : a));
  return err({ code: 'invalid-geometry', message: `품을 바꾸면 암홀과 ‘${name}’ 소매산의 길이 차이가 ${gap.isFromOriginal ? '원본보다' : '새로'} ${Math.abs(gap.newGap).toFixed(1)}mm 생겨 기준인 ${SEAM[1]}mm를 넘습니다. 소매산 높이로는 맞출 수 없습니다. 조정량을 줄여 주세요.` });
}
