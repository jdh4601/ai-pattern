import { hideSentencesWithNumbers } from './reason';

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
    ['a percentage', '여유가 절반 퍼센트 줄어듭니다.'],
  ])('removes a sentence with %s', (_name, text) => {
    expect(hideSentencesWithNumbers(text)).toBe('');
  });

  it('does not mistake the verb 밀리다 for a unit', () => {
    const text = '봉제할 때 원단이 밀리면서 이음선이 웁니다.';
    expect(hideSentencesWithNumbers(text)).toBe(text);
  });

  it('treats a line break as the end of a sentence', () => {
    expect(hideSentencesWithNumbers('차이는 0.9cm\n카라 길이는 유지됩니다')).toBe('카라 길이는 유지됩니다');
  });
});
