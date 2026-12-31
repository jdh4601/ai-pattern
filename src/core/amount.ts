/** The largest whole amount of the same sign, smaller than `mm`, that is possible. 0 when there is none. */
export function largestAmount(mm: number, isPossible: (mm: number) => boolean): number {
  const sign = Math.sign(mm);
  let low = 0, high = Math.ceil(Math.abs(mm));
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (isPossible(sign * middle)) low = middle; else high = middle;
  }
  return sign * low;
}

export const amountText = (amount: number, what = '이 도면에서는'): string =>
  (amount ? `${what} ${amount > 0 ? '+' : ''}${amount}mm까지 바꿀 수 있습니다.` : `${what} 이 방향으로 1mm도 바꿀 수 없습니다.`);
