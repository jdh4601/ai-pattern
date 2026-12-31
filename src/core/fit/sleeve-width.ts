import type { Pattern, PatternError, PatternSession, SeamPair } from '../../shared/pattern';
import { err, ok, type Result } from '../../shared/result';
import type { DxfDocument } from '../dxf/document';
import { add, length } from '../geometry';
import { readPattern } from '../pattern';
import { checkSeams, provenSeams, SEAM } from '../seams/check';
import { readSeams } from '../seams/shape';
import { judgeGap, startOf } from '../seams/since';
import { followed } from '../seams/walk';
import { capField, capHeightOf, moveCapNotches } from './cap';
import { applyField } from './field';

/** The cap may become as much higher or lower as the pattern maker allows for the height alone (F5). */
const MAX_HEIGHT = 10, MAX_HEIGHT_SHARE = 0.1;

const refuse = (message: string) => err({ code: 'invalid-geometry', message } as const);
const total = (parts: SeamPair['a']) => parts.reduce((sum, { points }) => sum + length(points), 0);

/** The set-in sleeves among these pieces whose armhole the first drawing proves, each once: one drawing can serve both armholes. */
export function sewnCaps(first: PatternSession, names: readonly string[]): readonly SeamPair[] {
  return provenSeams(first).filter(({ kind, b }) => kind === 'armhole-cap' && b.length === 1 && names.includes(b[0]!.pieceName) &&
    first.pattern.pieces.some((piece) => piece.id === b[0]!.pieceId && readSeams(piece)?.cap))
    .filter(({ b }, i, all) => all.findIndex((other) => other.b[0]!.pieceId === b[0]!.pieceId) === i);
}

/** The sleeves of which the drawing does not show the armhole, so that nothing can be compared. A raglan has one, but no cap to fit. */
export function withoutArmhole(first: PatternSession, names: readonly string[]): readonly string[] {
  const sewn = new Set(provenSeams(first).filter(({ kind }) => kind === 'armhole-cap').flatMap(({ b }) => b.map(({ pieceName }) => pieceName)));
  return names.filter((name) => !sewn.has(name));
}

/** How far the top of the cap has to rise to give the cap this length, or null when that is further than allowed. */
function riseFor(pattern: Pattern, { b: [cap] }: SeamPair, target: number): number | null {
  const piece = pattern.pieces.find(({ id }) => id === cap!.pieceId)!; // followed() has found it
  const limit = Math.min(MAX_HEIGHT, MAX_HEIGHT_SHARE * capHeightOf(piece, cap!.points));
  const lengthAt = (rise: number) => { const field = capField(piece, cap!.points, rise); return length(cap!.points.map((p) => add(p, field(p)))); };
  let low = -limit, high = limit;
  if (lengthAt(low) > target || lengthAt(high) < target) return null;
  for (let i = 0; i < 50; i += 1) {
    const middle = (low + high) / 2;
    if (lengthAt(middle) < target) low = middle; else high = middle;
  }
  return (low + high) / 2;
}

/** Raises or lowers the caps of sleeves that became narrower or wider, so that each fits its armhole with the ease of the opened drawing. */
export function fitCapHeights(doc: DxfDocument, first: PatternSession, changed: Pattern, caps: readonly SeamPair[]): Result<DxfDocument, PatternError> {
  let current = doc;
  for (const pair of caps) {
    const now = followed(first.pattern, changed, pair), name = pair.b[0]!.pieceName;
    if (!now) return refuse(`‘${name}’의 소매산과 암홀을 다시 짝지을 수 없어 수정하지 않았습니다.`);
    const ease = startOf(first, pair)?.pair ?? pair, rise = riseFor(changed, now, total(now.a) + total(ease.b) - total(ease.a));
    if (rise === null) return refuse(`‘${name}’의 소매산 길이를 암홀에 맞추려면 소매산 높이를 한도(원래 높이의 10%, 최대 ${MAX_HEIGHT}mm) 이상 바꿔야 해서 수정하지 않았습니다. 소매통 조정량을 줄여 주세요.`);
    const piece = changed.pieces.find(({ id }) => id === now.b[0]!.pieceId)!; // followed() has found it
    current = applyField(current, changed, piece, capField(piece, now.b[0]!.points, rise));
  }
  const fitted = readPattern(current, first.options);
  return fitted.ok ? ok(moveCapNotches(current, first, fitted.value, caps)) : fitted;
}

/** Why the sleeves cannot be sewn after the change of their width. */
export function widthProblem(first: PatternSession, after: PatternSession, names: readonly string[]): string | null {
  for (const seam of checkSeams(first, after).seams) {
    const name = [...seam.pair.a, ...seam.pair.b].map(({ pieceName }) => pieceName).find((pieceName) => names.includes(pieceName));
    if (!name) continue;
    if (seam.pair.kind === 'armhole-cap') {
      const [gap] = [seam, ...seam.sections].filter((change) => judgeGap(change, SEAM) === 'unresolved').sort((a, b) => Math.abs(b.newGap) - Math.abs(a.newGap));
      if (gap) return `‘${name}’의 소매산과 암홀의 길이 차이가 ${gap.isFromOriginal ? '원본보다' : '새로'} ${Math.abs(gap.newGap).toFixed(1)}mm 생겨 기준인 ${SEAM[1]}mm를 넘습니다. 소매통 조정량을 줄여 주세요.`;
    }
    const joint = seam.pair.kind === 'underarm' ? seam.joints.find(({ status }) => status === 'unresolved') : undefined;
    if (joint) return `‘${name}’의 소매통을 바꾸면 ${joint.at}의 이음각이 ${joint.isFromOriginal ? '원본보다 ' : ''}${Math.abs(joint.change).toFixed(1)}° 달라져 기준(5°)을 넘습니다. 조정량을 줄이거나 소매부리를 함께 손으로 다듬어 주세요.`;
  }
  return null;
}
