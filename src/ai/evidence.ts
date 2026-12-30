import type { AttachmentEvidence } from '../shared/ai';
import { isSupported, quantitiesIn } from './quantities';
import type { KnownQuantity, Quantity } from './quantities';
import { keepSentences, splitStructuralPrefix, withoutStructuralPrefixes } from './reason';

/** NFKC turns full-width digits, points, commas and units into the usual ones, and ½ into 1⁄2. */
const normalized = (text: string): string =>
  text.replace(/(?<=\d)[¼½¾⅛⅜⅝⅞]/g, ' $&').normalize('NFKC').replaceAll('⁄', '/');

export type KnownNumbers = readonly KnownQuantity[];

/** A thousands separator, which a unit right after the number proves, or any other comma. */
const COMMA = /(?<![\d.,])\d{1,3}(?:,\d{3})+(?:\.\d+)?(?=\s*(?:mm|cm|in|밀리|센티|센치|인치))|,/gi;

/**
 * Commas may separate thousands or the columns of a CSV, so the source is read both ways.
 * `names` holds texts such as the size, whose numbers are not lengths.
 */
export const readKnownNumbers = (source: string, names = ''): KnownNumbers => {
  const text = normalized(withoutStructuralPrefixes(source));
  return [
    ...quantitiesIn(text),
    ...quantitiesIn(text.replace(COMMA, (match) => (match === ',' ? ' ' : match))),
    ...quantitiesIn(normalized(names)).map((quantity) => ({ ...quantity, isName: true })),
  ];
};

const unsupportedIn = (text: string, known: KnownNumbers): readonly Quantity[] =>
  quantitiesIn(normalized(text), false).filter((quantity) => !isSupported(quantity, known));

/** Hides each sentence that quotes an unknown number. May return an empty string. */
export const hideUnsupportedNumbers = (note: string, known: KnownNumbers): string =>
  keepSentences(note, (sentence) => unsupportedIn(sentence, known).length === 0);

const UNCHECKED = '(수치 미확인)';

/** For texts that must not be empty: when every sentence would be hidden, only the numbers are replaced. */
export const withoutUnsupportedNumbers = (text: string, known: KnownNumbers): string => {
  const kept = hideUnsupportedNumbers(text, known);
  if (kept !== '') return kept;
  return text.split('\n').map((line) => {
    const { marker, rest } = splitStructuralPrefix(line);
    const found = unsupportedIn(rest, known);
    // The parts of a date share one position.
    const checked = found.filter(({ start }, i) => start !== found[i - 1]?.start).reduceRight(
      (whole, { start, end }) => `${whole.slice(0, start)}${UNCHECKED}${whole.slice(end)}`, normalized(rest),
    );
    return marker + checked;
  }).join('\n');
};

/** `sources` holds the text that was sent, by attachment id. Images and PDFs have none and cannot be checked. */
export const checkEvidence = (
  evidence: readonly AttachmentEvidence[], sources: ReadonlyMap<string, string>,
): readonly AttachmentEvidence[] => evidence.map((item) => {
  const source = sources.get(item.attachmentId);
  return source === undefined ? item : { ...item, note: hideUnsupportedNumbers(item.note, readKnownNumbers(source)) };
});
