const SENTENCE_END = /(?<=[.!?。])\s+|\n+/u;

/** `밀리` alone is not listed because the sewing verb 밀리다 is common in these texts. */
const NUMBER_OR_UNIT = new RegExp([
  String.raw`\p{N}|[㎜㎝㎞%％]|밀리미터|미터|센티|센치|인치|퍼센트`,
  String.raw`(?<![a-z])(?:mm|cm|km|inch(?:es)?|in|ft|feet|yd|yards?|pt)(?![a-z])`,
].join('|'), 'iu');

const NUMERAL = '[영공일이삼사오육칠팔구십백천만반한두세네몇쩜점]+';
/** 밀리 as a unit, and not as the verb in 밀리는, 밀리면 and so on. */
const MILLI = '밀리(?![는면고지게기며거니다던])';
const SPELLED_MILLI = new RegExp(String.raw`(?:^|\s)${NUMERAL}\s*${MILLI}`, 'u');

const hasQuantity = (text: string): boolean => NUMBER_OR_UNIT.test(text) || SPELLED_MILLI.test(text);

export const keepSentences = (text: string, shouldKeep: (sentence: string) => boolean): string =>
  text
    .split(SENTENCE_END)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== '' && shouldKeep(sentence))
    .join(' ');

/**
 * The model cannot know the measurements the app computes, and a matching number
 * may still describe the wrong part. So no sentence with a number is displayed;
 * the app shows the amount and measurements itself. May return an empty string.
 */
export const hideSentencesWithNumbers = (text: string): string =>
  keepSentences(text, (sentence) => !hasQuantity(sentence));

const GENERAL_TITLE = '패턴 상담';
/** Words that only make sense in front of the quantity that follows them. */
const LEADS_QUANTITY = new RegExp(`^(?:약|${NUMERAL})$`, 'u');
const STARTS_WITH_MILLI = new RegExp(`^${MILLI}`, 'u');
const OUTER_PUNCTUATION = /^[^\p{L}]+|[^\p{L})\]"'’”?!]+$/gu;

/** Drops each word that holds a number or unit, together with the spelled-out number before it. */
export const removeNumbersFromTitle = (title: string): string => {
  const kept = title.trim().split(/\s+/u).reduceRight<{ words: readonly string[]; inQuantity: boolean }>(
    ({ words, inQuantity }, word, index, all) => {
      const isLead = LEADS_QUANTITY.test(word);
      const isMilli = STARTS_WITH_MILLI.test(word) && LEADS_QUANTITY.test(all[index - 1] ?? '');
      if (hasQuantity(word) || isMilli || (inQuantity && isLead)) return { words, inQuantity: true };
      return { words: [word, ...words], inQuantity: false };
    },
    { words: [], inQuantity: false },
  );
  const rest = kept.words.join(' ').replace(OUTER_PUNCTUATION, '');
  return /\p{L}/u.test(rest) ? rest : GENERAL_TITLE;
};
