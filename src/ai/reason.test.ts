import { removeNumbersFromTitle } from './reason';

describe('removeNumbersFromTitle', () => {
  it.each([
    ['카라 달림선 울음', '카라 달림선 울음'],
    ['앞목 7mm 올리기', '앞목 올리기'],
    ['목둘레 45.5cm로 줄이기', '목둘레 줄이기'],
    ['목둘레 약 백 이십 cm 문제', '목둘레 문제'],
    ['앞목 오 밀리 올리기', '앞목 올리기'],
    ['카라 울음, 7 mm', '카라 울음'],
    ['원단이 밀리는 문제', '원단이 밀리는 문제'],
    ['GMX1016S18 패턴 목둘레 진단', 'GMX1016S18 패턴 목둘레 진단'],
    ['앞목 7mm 올리기, JK-102', '앞목 올리기, JK-102'],
    ['R5mm 곡선', '곡선'],
  ])('turns "%s" into "%s"', (title, expected) => {
    expect(removeNumbersFromTitle(title)).toBe(expected);
  });

  it.each(['7mm', '백 cm', '(5 mm)'])('uses a general title when nothing is left of "%s"', (title) => {
    expect(removeNumbersFromTitle(title)).toBe('패턴 상담');
  });
});
