import type { AttachmentEvidence } from '../shared/ai';
import { keepSentences } from './reason';

/** In this order: a date or version, a number with thousands separators, any other number. */
const NUMBER = /\d+(?:\.\d+){2,}|\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\d)|\d*\.\d+|\d+/g;

/** 7.50, 07.5 and 7.5 are the same number. */
const normalize = (number: string): string => {
  const [whole = '', fraction = ''] = number.replaceAll(',', '').split('.');
  const digits = fraction.replace(/0+$/, '');
  return `${whole.replace(/^0+/, '') || '0'}${digits === '' ? '' : `.${digits}`}`;
};

const isDate = (number: string): boolean => number.split('.').length > 2;

/** Signs are left out, because a text may say "22mm shorter" for -22. */
const numbersIn = (text: string): string[] =>
  // NFKC turns full-width digits, points and commas into the usual ones.
  (text.normalize('NFKC').match(NUMBER) ?? [])
    .flatMap((number) => (isDate(number) ? number.split('.') : [number]))
    .map(normalize);

const hideWithNumbersOutside = (note: string, known: ReadonlySet<string>): string =>
  keepSentences(note, (sentence) => numbersIn(sentence).every((number) => known.has(number)));

/** Hides each sentence that quotes a number the source does not contain. May return an empty string. */
export const hideUnsupportedNumbers = (note: string, source: string): string =>
  // Commas may separate thousands or the columns of a CSV, so the source is read both ways.
  hideWithNumbersOutside(note, new Set([...numbersIn(source), ...numbersIn(source.replace(/[,，]/g, ' '))]));

/** `sources` holds the text that was sent, by attachment id. Images and PDFs have none and cannot be checked. */
export const checkEvidence = (
  evidence: readonly AttachmentEvidence[], sources: ReadonlyMap<string, string>,
): readonly AttachmentEvidence[] => evidence.map((item) => {
  const source = sources.get(item.attachmentId);
  return source === undefined ? item : { ...item, note: hideUnsupportedNumbers(item.note, source) };
});
