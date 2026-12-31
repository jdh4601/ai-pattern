import { quantitiesIn } from './quantities';

const SENTENCE_END = /(?<=[.!?。](?:\*\*)?)\s+/u;

/** `밀리` alone is not listed because the sewing verb 밀리다 is common in these texts. */
const NUMBER_OR_UNIT = new RegExp([
  String.raw`\p{N}|[㎜㎝㎞%％]|밀리미터|미터|센티|센치|인치|퍼센트`,
  String.raw`(?<![a-z])(?:mm|cm|km|inch(?:es)?|in|ft|feet|yd|yards?|pt)(?![a-z])`,
].join('|'), 'iu');

const NUMERAL = '[영공일이삼사오육칠팔구십백천만반한두세네몇쩜점]+';
/** 밀리 as a unit, and not as the verb in 밀리는, 밀리면 and so on. */
const MILLI = '밀리(?![는면고지게기며거니다던])';
const SPELLED_MILLI = new RegExp(String.raw`(?:^|\s)${NUMERAL}\s*${MILLI}`, 'u');

/** A style code such as GMX1016S18 or JK-102, which names a pattern and measures nothing. */
const STYLE_CODE = /^[a-z]+[-_]?\d[a-z\d_-]*(?![a-z\d_-])/i;
const ENDS_WITH_UNIT = /\d(?:mm|cm|km|in|inch(?:es)?|ft|pt)$/i;
const isStyleCode = (word: string): boolean => {
  const code = STYLE_CODE.exec(word)?.[0];
  return code !== undefined && !ENDS_WITH_UNIT.test(code);
};

const hasQuantity = (text: string): boolean => NUMBER_OR_UNIT.test(text) || SPELLED_MILLI.test(text);

/** The indentation, the number of a step and a heading mark belong to the line and are not sentences. */
const LINE_MARK = /^(\s*(?:(?:[-*+•·>]|#{1,6})\s+)*)(.*)$/u;
const ORDER_MARK = /^(\*\*)?(\d{1,2}[.)]|[①-⑳㉑-㉟㊱-㊿])[ \t]+/u;
const HIDDEN_CELL = ' 수치 미확인 ';

/** A circled number followed by a unit or a range can still be a measurement. */
const startsWithMeasurement = (text: string, order: string): boolean => {
  if (!/^[①-⑳㉑-㉟㊱-㊿]$/u.test(order)) return false;
  const first = quantitiesIn(text.normalize('NFKC'))[0];
  return first?.start === 0 && (first.mm !== null || first.isRatio)
    || /^[\s]*[~∼〜–-]/u.test(text.slice(order.length));
};

/** Numbers mark a step only at the start of a line or cell, even when steps are out of order. */
export const splitStructuralPrefix = (line: string): { marker: string; rest: string } => {
  const [, marker = '', rest = ''] = LINE_MARK.exec(line) ?? [];
  const order = ORDER_MARK.exec(rest);
  if (!order || startsWithMeasurement(rest.slice(order[1]?.length ?? 0), order[2]!)) return { marker, rest };
  return { marker: marker + order[0], rest: rest.slice(order[0].length) };
};

const isTableRow = (line: string | undefined): boolean => line?.trimStart().startsWith('|') ?? false;

const ORDER_HEADER = /^(?:순서|번호|순위|우선순위|단계|no\.?|#)$/i;
const TABLE_RULE = /^[\s|:-]+$/;
const firstCell = (row = ''): string => (row.split('|')[1] ?? '').replaceAll('**', '').trim();

/** The first cell of a row holds its place in the table. Any other number there may be a measurement. */
const isNumberedRow = (lines: readonly string[], index: number): boolean => {
  if (!isTableRow(lines[index])) return false;
  const header = lines.slice(0, index).findLastIndex((line) => !isTableRow(line)) + 1;
  return ORDER_HEADER.test(firstCell(lines[header])) && TABLE_RULE.test(lines[header + 1] ?? '')
    && firstCell(lines[index]) === String(index - header - 1);
};

/** A step number in earlier checked text is not evidence for a measurement. */
export const withoutStructuralPrefixes = (text: string): string => text.split('\n').map((line, index, lines) =>
  (isTableRow(line) ? line.split('|') : [line])
    .map((part, cell) => (cell === 1 && isNumberedRow(lines, index) ? '' : splitStructuralPrefix(part).rest)).join('|')).join('\n');

/** Hides single cells, because a table without one of its rows or headers says something else. */
const keepCells = (row: string, isNumbered: boolean, shouldKeep: (cell: string) => boolean): string =>
  row.split('|').map((cell, index) => (cell.trim() === '' || (isNumbered && index === 1) || shouldKeep(splitStructuralPrefix(cell).rest.trim()) ? cell : HIDDEN_CELL)).join('|');

/** A bold mark whose other half went away with a sentence would be shown as asterisks. */
const withoutHalfBold = (text: string): string => (text.split('**').length % 2 === 0 ? text.replaceAll('**', '') : text);

export const keepSentences = (text: string, shouldKeep: (sentence: string) => boolean): string =>
  text.split('\n').flatMap((line, index, lines) => {
    if (line.trim() === '') return [''];
    if (isTableRow(line)) return [keepCells(line, isNumberedRow(lines, index), shouldKeep)];
    const { marker, rest } = splitStructuralPrefix(line);
    const kept = rest
      .split(SENTENCE_END)
      .map((sentence) => sentence.trim())
      .filter((sentence) => sentence !== '' && shouldKeep(sentence))
      .join(' ');
    return kept === '' ? [] : [withoutHalfBold(`${marker}${kept}`)];
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim();

/** A row counts only when it is complete, and the last sentence of a line may still go on. */
const finishedPart = (line: string): string => {
  if (isTableRow(line)) return '';
  const { marker, rest } = splitStructuralPrefix(line);
  const sentences = rest.split(SENTENCE_END).slice(0, -1);
  return sentences.length === 0 ? '' : `${marker}${sentences.join(' ')}`;
};

/** The part of an unfinished text that will not change any more. */
export const finishedSentences = (text: string): string => {
  const lineStart = text.lastIndexOf('\n') + 1;
  const kept = `${text.slice(0, lineStart)}${finishedPart(text.slice(lineStart))}`.trimEnd();
  const lines = kept.split('\n');
  // The first row alone is not a table yet and would be shown as text with bars.
  return isTableRow(lines.at(-1)) && !isTableRow(lines.at(-2)) ? lines.slice(0, -1).join('\n').trimEnd() : kept;
};

const GENERAL_TITLE = '패턴 상담';
/** Words that only make sense in front of the quantity that follows them. */
const LEADS_QUANTITY = new RegExp(`^(?:약|${NUMERAL})$`, 'u');
const STARTS_WITH_MILLI = new RegExp(`^${MILLI}`, 'u');
const OUTER_PUNCTUATION = /^[^\p{L}]+|[^\p{L}\p{N})\]"'’”?!]+$/gu;

/** Drops each word that holds a number or unit, together with the spelled-out number before it. */
export const removeNumbersFromTitle = (title: string): string => {
  const kept = title.trim().split(/\s+/u).reduceRight<{ words: readonly string[]; inQuantity: boolean }>(
    ({ words, inQuantity }, word, index, all) => {
      const isLead = LEADS_QUANTITY.test(word);
      const isMilli = STARTS_WITH_MILLI.test(word) && LEADS_QUANTITY.test(all[index - 1] ?? '');
      if ((hasQuantity(word) && !isStyleCode(word)) || isMilli || (inQuantity && isLead)) return { words, inQuantity: true };
      return { words: [word, ...words], inQuantity: false };
    },
    { words: [], inQuantity: false },
  );
  const rest = kept.words.join(' ').replace(OUTER_PUNCTUATION, '');
  return /\p{L}/u.test(rest) ? rest : GENERAL_TITLE;
};
