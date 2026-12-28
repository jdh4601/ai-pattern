/** Numbers in Korean pattern texts, with the unit they are written in. */
export interface Quantity {
  /** Digits as written, without leading and trailing zeros. */
  number: string;
  /** null when no unit is written. */
  mm: number | null;
  /** Size of the last written digit in mm. */
  step: number;
  start: number;
  /** Includes the unit. */
  end: number;
}

/** In this order: a date or version, a (mixed) fraction, a number with thousands separators, any other number. */
const NUMBER = /\d+(?:\.\d+){2,}|(?:\d+\s+)?\d+\/\d+|\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\d)|\d*\.\d+|\d+/g;
/** 밀리 is also the stem of a sewing verb, as in 밀리는. */
const UNIT = /^\s*(?:(mm|밀리미터|밀리(?![가-힣]))|(cm|센티미터|센티|센치)|(inch(?:es)?|in|인치))(?![a-z])/i;
const MM_PER_UNIT = [1, 10, 25.4] as const;
const COUNTER = /^\s*(?:개|순위|안(?!쪽)|가지|곳|군데|단계|번|쪽|페이지|장|줄|명|회|차례|항목|겹|종류)/;
const LIST_MARKER = /^[.)](?:\s|$)/;
const RANGE = /^\s*[~∼〜–-]\s*$/;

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

const isCount = (before: string, after: string): boolean =>
  COUNTER.test(after) || (before.trim() === '' && LIST_MARKER.test(after));

const readNumber = (text: string, number: string, start: number): Quantity => {
  const after = start + number.length;
  const unit = UNIT.exec(text.slice(after));
  const factor = unit ? MM_PER_UNIT[unit.slice(1).findIndex((group) => group !== undefined)] : undefined;
  const decimals = number.split('.')[1]?.length ?? 0;
  return {
    number: normalize(number),
    mm: factor === undefined ? null : valueOf(number) * factor,
    step: number.includes('/') ? 0 : (factor ?? 1) * 10 ** -decimals,
    start,
    end: after + (unit?.[0].length ?? 0),
  };
};

/** Signs are left out, because a text may say "22mm shorter" for -22. Counts such as "2가지" are not measurements. */
export const quantitiesIn = (text: string): readonly Quantity[] => {
  const found = [...text.matchAll(NUMBER)].flatMap((match): Quantity[] => {
    const [number] = match;
    if (isDate(number)) {
      const end = match.index + number.length;
      return number.split('.').map((part) => ({ number: normalize(part), mm: null, step: 0, start: match.index, end }));
    }
    return isCount(text.slice(0, match.index), text.slice(match.index + number.length)) ? [] : [readNumber(text, number, match.index)];
  });
  // In "5~7mm" the unit belongs to both numbers.
  return found.map((quantity, i) => {
    const next = found[i + 1];
    if (quantity.mm !== null || !next || next.mm === null || !RANGE.test(text.slice(quantity.end, next.start))) return quantity;
    const factor = next.mm / Number(next.number);
    return Number.isFinite(factor) ? { ...quantity, mm: Number(quantity.number) * factor, step: quantity.step * factor } : quantity;
  });
};

/** Known values are shown rounded to 0.1mm, so the measured value may differ by half of that. */
const DISPLAY_ERROR_MM = 0.05;
/** Anything rounded more coarsely fits too many values to be a check. */
const COARSEST_STEP_MM = 1;

export const isSupported = (quantity: Quantity, known: readonly Quantity[]): boolean => {
  if (Number(quantity.number) === 0) return true;
  const { mm, step } = quantity;
  return known.some((source) => {
    if (mm === null || source.mm === null) return source.number === quantity.number;
    const rounding = step <= COARSEST_STEP_MM ? step / 2 : 0;
    return Math.abs(source.mm - mm) <= Math.max(rounding, DISPLAY_ERROR_MM) + 1e-6;
  });
};
