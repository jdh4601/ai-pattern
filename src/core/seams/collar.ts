import { formatCm } from '../../shared/measure';
import type { SeamLengthChange } from '../../shared/pattern';
import { statusOf, type Judgement, type Limit } from './limits';

export const COLLAR: Limit = [1, 1.5];
/** The pattern maker's signs that a collar was shortened on purpose (rounds/M0-maker-3.md). Both must hold. */
const SHORT_RATIO = 0.98, SHORT_MM = 5;
/** A collar that is this much longer may include the overlap for a button. */
const BUTTON_STAND = 20;

const percent = (ratio: number) => `${(100 * ratio).toFixed(1)}%`;

/** A collar need not be as long as the neck. It is compared with the ratio that the pattern had, unless it now simply fits better. */
export function judgeCollar({ before, after, newGap }: SeamLengthChange): Judgement {
  const status = statusOf(newGap, COLLAR);
  if (status === 'ok') return { status };
  const isFitted = statusOf(after.difference, COLLAR) === 'ok';
  const isSameSide = after.difference * before.difference > 0;
  const isCloser = Math.abs(after.difference) < Math.abs(before.difference) && (isFitted || isSameSide);
  if (newGap > 0 && before.ratio <= SHORT_RATIO && before.difference <= -SHORT_MM) {
    return { status: isFitted ? 'warning' : status,
      note: `원래 카라는 목둘레의 ${percent(before.ratio)}(${formatCm(-before.difference)}cm 짧음)였습니다. ` +
        '니트 카라나 넥립처럼 일부러 짧게 만든 분량이라면 목이 벌어지거나 카라가 울 수 있습니다.' };
  }
  if (isCloser && before.difference >= BUTTON_STAND) {
    return { status: isFitted ? 'warning' : status,
      note: `원래 카라는 목둘레보다 ${formatCm(before.difference)}cm 길었습니다. 단추 여밈 분량이 포함된 카라가 아닌지 확인해 주세요.` };
  }
  if (isCloser) return { status: 'ok' };
  return { status, note: `목둘레에 대한 카라 길이의 비율이 ${percent(before.ratio)}에서 ${percent(after.ratio)}로 바뀝니다.` };
}
