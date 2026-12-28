import type { AttachmentEvidence } from '../shared/ai';
import { isSupported, quantitiesIn } from './quantities';
import type { Quantity } from './quantities';
import { keepSentences } from './reason';

/** NFKC turns full-width digits, points, commas and units into the usual ones. */
const normalized = (text: string): string => text.normalize('NFKC');

export type KnownNumbers = readonly Quantity[];

/** Commas may separate thousands or the columns of a CSV, so the source is read both ways. */
export const readKnownNumbers = (source: string): KnownNumbers => {
  const text = normalized(source);
  return [...quantitiesIn(text), ...quantitiesIn(text.replaceAll(',', ' '))];
};

const unsupportedIn = (text: string, known: KnownNumbers): readonly Quantity[] =>
  quantitiesIn(normalized(text)).filter((quantity) => !isSupported(quantity, known));

/** Hides each sentence that quotes an unknown number. May return an empty string. */
export const hideUnsupportedNumbers = (note: string, known: KnownNumbers): string =>
  keepSentences(note, (sentence) => unsupportedIn(sentence, known).length === 0);

const UNCHECKED = '(수치 미확인)';

/** For texts that must not be empty: when every sentence would be hidden, only the numbers are replaced. */
export const withoutUnsupportedNumbers = (text: string, known: KnownNumbers): string => {
  const kept = hideUnsupportedNumbers(text, known);
  if (kept !== '') return kept;
  const whole = normalized(text);
  return unsupportedIn(text, known).reduceRight(
    (rest, { start, end }) => `${rest.slice(0, start)}${UNCHECKED}${rest.slice(end)}`, whole,
  );
};

/** `sources` holds the text that was sent, by attachment id. Images and PDFs have none and cannot be checked. */
export const checkEvidence = (
  evidence: readonly AttachmentEvidence[], sources: ReadonlyMap<string, string>,
): readonly AttachmentEvidence[] => evidence.map((item) => {
  const source = sources.get(item.attachmentId);
  return source === undefined ? item : { ...item, note: hideUnsupportedNumbers(item.note, readKnownNumbers(source)) };
});
