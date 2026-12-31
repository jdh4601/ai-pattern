import { readKnownNumbers } from './evidence';
import type { KnownNumbers } from './evidence';

/** First fitting amounts, from docs/pattern-cad/rounds/fit-rules-maker.md (F1 to F5). */
export const START_VALUES: Readonly<Record<string, string>> = {
  '어깨 경사': '3~5mm', '어깨선 위치': '3~5mm', '앞뒤 밸런스': '3~5mm', '암홀 깊이': '3~5mm', '소매산 높이': '3~5mm',
};

export const START_NUMBERS: KnownNumbers = readKnownNumbers('3mm 5mm').map((quantity) => ({ ...quantity, isStartValue: true }));
