import { hideUnsupportedNumbers, readKnownNumbers } from './evidence';
import { describeQuestion, knownNumbersSource } from './prompt';
import { START_NUMBERS } from './start-values';
import { context } from './testing';

const known = [...readKnownNumbers('목둘레 461.5mm'), ...START_NUMBERS];
const passes = (text: string): boolean => hideUnsupportedNumbers(text, known) === text;

it.each([
  '암홀 깊이 3~5mm를 시험합니다.', '소매산 높이를 3~5mm 낮춥니다.', '어깨 경사를 3mm 올려 봅니다.',
  '어깨선을 앞으로 5mm 옮깁니다.', '뒤 상부를 3~5mm 늘려 확인합니다.', '겨드랑이점을 5mm 올립니다.',
  '| 암홀 깊이 0.3~0.5cm 줄이기 |',
])('keeps a start value of its own part: %s', (text) => expect(passes(text)).toBe(true));

it.each([
  '목너비를 5mm 줄입니다.', '앞목 깊이는 5mm입니다.', '암홀 깊이가 5mm입니다.', '암홀 둘레를 5mm 늘립니다.',
  '소매산 길이를 5mm 늘립니다.', '어깨선 길이를 3mm 줄입니다.', '소매통을 3~5mm 넓힙니다.',
  '암홀 깊이를 4mm 줄입니다.', '소매산 높이를 10mm 낮춥니다.', '어깨 경사를 확인하고 목너비를 3mm 줄입니다.',
])('hides a start value used for anything else: %s', (text) => expect(passes(text)).toBe(false));

it('tells the AI the start values without making them measurements of the drawing', () => {
  expect(describeQuestion(context)).toContain('첫 가봉 시작값');
  expect(describeQuestion(context)).toMatch(/"소매산 높이": "3~5mm"/);
  expect(hideUnsupportedNumbers('소매산 높이를 3mm 낮춥니다.', readKnownNumbers(knownNumbersSource(context)))).toBe('');
});
