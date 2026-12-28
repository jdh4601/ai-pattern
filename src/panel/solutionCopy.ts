import { formatNeckCollarDifference } from '../shared/measure';
import type { SolutionPreview } from '../shared/pattern';

export interface SolutionCopy {
  title: string;
  guide: string;
  description: readonly string[];
  appliedDescription: readonly string[];
}

/** Numbers and directions in the copy come from the preview, never from the design screens. */
export function describeSolution({ adjustment, measurementsBefore, measurementsAfter }: SolutionPreview): SolutionCopy {
  const difference = formatNeckCollarDifference(measurementsAfter);
  switch (adjustment.kind) {
    case 'raise-front-neck':
      return {
        title: '앞목 깊이 올리고 카라 줄이기',
        guide: `${difference}cm 차이를 유지하는 안입니다`,
        description: [
          '앞목을 조금 올려 카라가 덜 처지도록 조정해요.',
          `줄어든 목둘레에 맞춰 카라도 줄여, ${difference}cm 차이는 유지해요.`,
          '목너비·어깨선·암홀은 그대로 둬요.',
        ],
        appliedDescription: ['앞목 깊이와 카라 길이를 줄였어요.', `목둘레와 카라 길이의 ${difference}cm 차이는 유지했어요.`],
      };
    case 'narrow-neck':
      return {
        title: '목너비 줄이기, 어깨 끝점 유지',
        guide: '늘리는 양을 줄이는 안입니다',
        description: [
          '목너비를 줄여 카라가 덜 처지도록 조정해요.',
          '카라 길이는 그대로 두고, 목둘레와의 차이를 줄여요.',
          '어깨 끝점·암홀·소매산은 그대로 둬요.',
        ],
        appliedDescription: ['목너비를 줄여 목둘레와 카라 길이의 차이를 좁혔어요.', '카라 길이와 어깨 끝점은 그대로예요.'],
      };
    case 'match-collar': {
      const isLonger = measurementsAfter.collarLength >= measurementsBefore.collarLength;
      return {
        title: '카라를 목둘레 길이에 맞추기',
        guide: '목둘레와 카라 길이를 맞추는 안입니다',
        description: [
          '몸판을 고치지 않고 카라 길이만 조정해요.',
          `카라를 ${isLonger ? '늘려' : '줄여'} 목둘레와 카라 달림선의 길이를 맞춰요.`,
          '앞뒤 목너비와 어깨선, 암홀은 그대로 둬요.',
        ],
        appliedDescription: [
          `몸판은 그대로 두고 카라 길이만 ${isLonger ? '늘렸어요' : '줄였어요'}.`,
          '이제 카라 길이가 목둘레와 같아요.',
        ],
      };
    }
  }
}
