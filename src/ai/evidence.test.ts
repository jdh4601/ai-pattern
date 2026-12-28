import { hideUnsupportedNumbers } from './evidence';

describe('hideUnsupportedNumbers', () => {
  it.each([
    ['without numbers', '주름이 있다고 적혀 있습니다.', '메모'],
    ['with the same number', '7mm 올립니다.', '앞목 7mm'],
    ['with a trailing zero', '455mm입니다.', '455.0mm'],
    ['with a leading zero', '0.5cm입니다.', '.5cm'],
    ['with a thousands separator', '1,234.5mm입니다.', '1234.5'],
    ['without the thousands separator', '1234mm입니다.', '1,234'],
    ['with full-width characters', '７．５mm와 １，２３４mm입니다.', '7.5 / 1234'],
    ['with a full-width source', '7.5mm입니다.', '７．５'],
    ['with a value from a CSV row', '카라는 440mm입니다.', '462,440,81'],
    ['with a date in other words', '12월 28일 작업입니다.', '2026.12.28'],
    ['with a sign written differently', '22mm 짧습니다.', '-22.0mm'],
  ])('keeps a sentence %s', (_name, note, source) => {
    expect(hideUnsupportedNumbers(note, source)).toBe(note);
  });

  it.each([
    ['part of a decimal', '5mm입니다.', '7.5mm'],
    ['part of a longer number', '45mm입니다.', '455mm'],
    ['another decimal', '7.6mm입니다.', '7.5mm'],
    ['a converted unit', '45.5cm입니다.', '455mm'],
    ['a number in a source without any', '3mm입니다.', '메모'],
  ])('hides a sentence with %s', (_name, note, source) => {
    expect(hideUnsupportedNumbers(note, source)).toBe('');
  });

  it('keeps the other sentences', () => {
    expect(hideUnsupportedNumbers('앞목이 깊습니다. 9mm 올립니다.\n7mm도 적혀 있습니다.', '7mm')).toBe('앞목이 깊습니다. 7mm도 적혀 있습니다.');
  });
});
