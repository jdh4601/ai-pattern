import { hideSentencesWithNumbers, removeNumbersFromTitle } from './reason';

describe('hideSentencesWithNumbers', () => {
  it('keeps text without numbers unchanged', () => {
    const text = '앞목이 깊어 카라가 당겨집니다. 앞목을 올리면 여유가 줄어듭니다.';
    expect(hideSentencesWithNumbers(text)).toBe(text);
  });

  it('removes only the sentence that states a measurement', () => {
    const text = '앞목이 깊습니다. 적용하면 목둘레가 45.5cm가 됩니다. 카라 모양은 유지됩니다.';
    expect(hideSentencesWithNumbers(text)).toBe('앞목이 깊습니다. 카라 모양은 유지됩니다.');
  });

  it.each([
    ['a number without a unit', '목둘레가 455로 줄어듭니다.'],
    ['full-width digits', '목둘레가 ４５가 됩니다.'],
    ['a fraction character', '차이가 ½로 줄어듭니다.'],
    ['a unit after a spelled-out number', '목둘레가 칠 밀리미터 줄어듭니다.'],
    ['a spelled-out number with a Latin unit', '목둘레가 백 cm가 됩니다.'],
    ['a Latin unit in capitals', '목둘레가 오 MM 줄어듭니다.'],
    ['a spelled-out number in inches', '목둘레가 두 inch 줄어듭니다.'],
    ['a unit symbol', '목둘레가 칠 ㎜ 줄어듭니다.'],
    ['a common misspelling of centimetre', '목둘레가 두 센치 줄어듭니다.'],
    ['a spelled-out number with 밀리', '앞목을 오 밀리 올립니다.'],
    ['a percentage', '여유가 절반 퍼센트 줄어듭니다.'],
  ])('removes a sentence with %s', (_name, text) => {
    expect(hideSentencesWithNumbers(text)).toBe('');
  });

  it('does not mistake the verb 밀리다 for a unit', () => {
    const text = '봉제할 때 원단이 밀리면서 이음선이 웁니다.';
    expect(hideSentencesWithNumbers(text)).toBe(text);
  });

  it.each(['이 밀리는 현상은 이음선에서 보입니다.', 'M 사이즈의 COMMON 라인을 확인해 주세요.'])(
    'keeps a sentence that only resembles a unit: %s', (text) => {
      expect(hideSentencesWithNumbers(text)).toBe(text);
    });

  it('treats a line break as the end of a sentence', () => {
    expect(hideSentencesWithNumbers('차이는 0.9cm\n카라 길이는 유지됩니다')).toBe('카라 길이는 유지됩니다');
  });
});

describe('removeNumbersFromTitle', () => {
  it.each([
    ['카라 달림선 울음', '카라 달림선 울음'],
    ['앞목 7mm 올리기', '앞목 올리기'],
    ['목둘레 45.5cm로 줄이기', '목둘레 줄이기'],
    ['목둘레 약 백 이십 cm 문제', '목둘레 문제'],
    ['앞목 오 밀리 올리기', '앞목 올리기'],
    ['카라 울음, 7 mm', '카라 울음'],
    ['원단이 밀리는 문제', '원단이 밀리는 문제'],
  ])('turns "%s" into "%s"', (title, expected) => {
    expect(removeNumbersFromTitle(title)).toBe(expected);
  });

  it.each(['7mm', '백 cm', '(5 mm)'])('uses a general title when nothing is left of "%s"', (title) => {
    expect(removeNumbersFromTitle(title)).toBe('패턴 상담');
  });
});
