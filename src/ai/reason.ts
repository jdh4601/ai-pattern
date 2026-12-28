const SENTENCE_END = /(?<=[.!?。])\s+|\n+/u;

/** `밀리` alone is left out because the sewing verb 밀리다 is common in these texts. */
const NUMBER_OR_UNIT = /\p{N}|밀리미터|센티|인치|퍼센트|%/u;

/**
 * The model cannot know the measurements the app computes, and a matching number
 * may still describe the wrong part. So no sentence with a number is displayed;
 * the app shows the amount and measurements itself. May return an empty string.
 */
export const hideSentencesWithNumbers = (text: string): string =>
  text
    .split(SENTENCE_END)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== '' && !NUMBER_OR_UNIT.test(sentence))
    .join(' ');
