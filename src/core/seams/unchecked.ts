import type { AttachedPart, Pattern, SeamPair, UncheckedSeam } from '../../shared/pattern';

const PARTS: readonly (readonly [AttachedPart, string])[] = [
  ['hood', '후드와 목둘레'], ['cuff', '커프스와 소매부리'], ['waistband', '허리단과 밑단 또는 허리선'],
];

/** Pieces that are sewn on, but have no kind of seam that is compared yet. Leaving them out must not look like a passed check. */
export function uncheckedSeams({ pieces }: Pattern, pairs: readonly SeamPair[]): readonly UncheckedSeam[] {
  const used = new Set(pairs.flatMap(({ a, b }) => [...a, ...b]).map(({ pieceId }) => pieceId));
  return PARTS.flatMap(([part, seam]) => {
    const pieceNames = pieces.filter(({ id, attached }) => attached === part && !used.has(id)).map(({ name }) => name);
    const message = `${seam}의 봉제선 길이는 검사하지 않았습니다(${pieceNames.map((name) => `‘${name}’`).join(', ')}). 수정한 뒤에는 직접 확인해 주세요.`;
    return pieceNames.length ? [{ part, pieceNames, message }] : [];
  });
}
