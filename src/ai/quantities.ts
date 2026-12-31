/** Numbers in Korean pattern texts, with the unit they are written in. */
export interface Quantity {
  /** Digits as written, without leading and trailing zeros. */
  number: string;
  /** null when no unit is written. */
  mm: number | null;
  /** A percentage or a multiple, which no length can support. */
  isRatio: boolean;
  /** Size of the last written digit in mm. */
  step: number;
  start: number;
  /** Includes the unit. */
  end: number;
}

/** In this order: a date or version, a (mixed) fraction, a number with thousands separators, any other number. */
const NUMBER = /\d+(?:\.\d+){2,}|(?:\d+\s+)?\d+\/\d+|\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\d)|\d*\.\d+|\d+/g;
/** 밀리 is also the stem of a sewing verb, as in 밀리면. Particles such as 만 and 를 may follow the unit. */
const UNIT = /^\s*(?:(mm|밀리미터|밀리(?!면|고|지|며|거|기|게|니|다|던))|(cm|센티미터|센티|센치)|(inch(?:es)?|in|인치))(?![a-z])/i;
const RATIO = /^\s*(?:%|퍼센트|배(?!색|치|열|송|면|합|분|경))/;
const MM_PER_UNIT = [1, 10, 25.4] as const;
const COUNTER = /^\s*(?:개|순위|안(?!쪽)|가지|곳|군데|단계|번|쪽|페이지|장|줄|명|회|차례|차(?![이가])|항목|겹|종류|등분)/;
/** The rest of "1~2가지" or "1, 2안" after its first number. */
const COUNTED_LIST = /^(?:\s*[~∼〜–,-]\s*\d{1,2}){1,4}/;
/** Right angles and bias angles are terms, not measurements. */
const ANGLE = /^(?:45|90|180)\s*(?:도|°)/;
const LIST_MARKER = /^[.)](?:\s|$)/;
/** What follows a number and decides its meaning is short. A long attachment must not be copied for each number. */
const LOOKAHEAD = 48;
const RANGE = /^\s*[~∼〜–-]\s*$/;

const following = (text: string, position: number): string => text.slice(position, position + LOOKAHEAD);

/** 7.50, 07.5 and 7.5 are the same number. */
const normalize = (number: string): string => {
  const [whole = '', fraction = ''] = number.replaceAll(',', '').split('.');
  const digits = fraction.replace(/0+$/, '');
  return `${whole.replace(/^0+/, '') || '0'}${digits === '' ? '' : `.${digits}`}`;
};

const isDate = (number: string): boolean => number.split('.').length > 2;

const valueOf = (number: string): number => {
  const fraction = /^(?:(\d+)\s+)?(\d+)\/(\d+)$/.exec(number);
  if (!fraction) return Number(number.replaceAll(',', ''));
  return Number(fraction[1] ?? 0) + Number(fraction[2]) / Number(fraction[3]);
};

const isCount = (number: string, before: string, after: string, allowListMarker: boolean): boolean => {
  if (COUNTER.test(after) || ANGLE.test(number + after)) return true;
  if (!/^\d{1,2}$/.test(number)) return false;
  return COUNTER.test(after.replace(COUNTED_LIST, '')) || (allowListMarker && LIST_MARKER.test(after) && before.trim() === '');
};

const readNumber = (text: string, number: string, start: number): Quantity => {
  const after = start + number.length;
  const next = following(text, after);
  const unit = UNIT.exec(next);
  const factor = unit ? MM_PER_UNIT[unit.slice(1).findIndex((group) => group !== undefined)] : undefined;
  const decimals = number.split('.')[1]?.length ?? 0;
  return {
    number: normalize(number),
    mm: factor === undefined ? null : valueOf(number) * factor,
    isRatio: unit === null && RATIO.test(next),
    step: number.includes('/') ? 0 : (factor ?? 1) * 10 ** -decimals,
    start,
    end: after + (unit?.[0].length ?? 0),
  };
};

/** Signs are left out, because a text may say "22mm shorter" for -22. Counts such as "2가지" are not measurements. */
export const quantitiesIn = (text: string, allowListMarker = true): readonly Quantity[] => {
  const found = [...text.matchAll(NUMBER)].flatMap((match): Quantity[] => {
    const [number] = match;
    if (isDate(number)) {
      const end = match.index + number.length;
      return number.split('.').map((part) => ({ number: normalize(part), mm: null, isRatio: false, step: 0, start: match.index, end }));
    }
    const isCounted = isCount(number, text.slice(0, match.index), following(text, match.index + number.length), allowListMarker);
    return isCounted ? [] : [readNumber(text, number, match.index)];
  });
  // In "5~7mm" the unit belongs to both numbers.
  return found.map((quantity, i) => {
    const next = found[i + 1];
    if (quantity.mm !== null || !next || !RANGE.test(text.slice(quantity.end, next.start))) return quantity;
    if (next.mm === null) return { ...quantity, isRatio: next.isRatio };
    const factor = next.mm / valueOf(next.number);
    return Number.isFinite(factor) ? { ...quantity, mm: valueOf(quantity.number) * factor, step: quantity.step * factor } : quantity;
  });
};

/** Known values are shown rounded to 0.1mm, so the measured value may differ by half of that. */
const DISPLAY_ERROR_MM = 0.05;
/** A tenth of an inch. Anything rounded more coarsely fits too many values to be a check. */
const COARSEST_STEP_MM = 2.54;

/** `isName` marks the number of a size, a style or a piece, which says nothing about a length. */
/** `isStartValue` marks a first fitting amount of the app, which holds only where `isStartPhrase` says so. */
export type KnownQuantity = Quantity & { isName?: boolean; isStartValue?: boolean };

export const isSupported = (quantity: Quantity, known: readonly KnownQuantity[]): boolean => {
  if (Number(quantity.number) === 0) return true;
  const { number, mm, step, isRatio } = quantity;
  return known.some((source) => {
    if (isRatio) return source.isRatio && source.number === number;
    if (mm === null) return source.number === number;
    if (source.mm === null) return source.number === number && !source.isRatio && !source.isName;
    const rounding = step <= COARSEST_STEP_MM ? step / 2 : 0;
    return Math.abs(source.mm - mm) <= Math.max(rounding, DISPLAY_ERROR_MM) + 1e-6;
  });
};
