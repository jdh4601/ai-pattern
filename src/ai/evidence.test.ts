import * as evidence from './evidence';

const { checkEvidence, readKnownNumbers } = evidence;
const hideUnsupportedNumbers = (text: string, source: string, names = '') =>
  evidence.hideUnsupportedNumbers(text, readKnownNumbers(source, names));
const withoutUnsupportedNumbers = (text: string, source: string) => evidence.withoutUnsupportedNumbers(text, readKnownNumbers(source));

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
    ['the right number with the wrong unit', '455cm입니다.', '455mm'],
    ['a wrong conversion', '4.55cm입니다.', '455mm'],
    ['a multiple without a source', '2배로 늘립니다.', '7mm'],
    ['a percentage without a source', '15% 늘립니다.', '7mm'],
    ['a number in a source without any', '3mm입니다.', '메모'],
    ['a length read as a percentage', '카라를 455% 늘립니다.', '455mm'],
    ['a length read as a multiple', '앞목이 81배 깊습니다.', '81.0mm (8.1cm)'],
    ['a length read as a multiple with an ending', '목둘레가 455배입니다.', '455mm'],
    ['a length read as a multiple with a particle', '앞목이 81배보다 깊습니다.', '81.0mm'],
    ['a range of multiples', '5~7배쯤입니다.', '5mm와 7mm'],
    ['a plain number read as a percentage', '카라를 440% 늘립니다.', '462,440,81'],
    ['a percentage read as a length', '15mm 줄입니다.', '신축률 15%'],
    ['the end of a number with a thousands separator', '앞목을 234mm 올립니다.', '1,234mm'],
    ['the start of a number with a thousands separator', '1cm 줄입니다.', '1,234mm'],
  ])('hides a sentence with %s', (_name, note, source) => {
    expect(hideUnsupportedNumbers(note, source)).toBe('');
  });

  it.each([
    ['millimetres written as centimetres', '45.5cm입니다.', '455mm'],
    ['centimetres written as millimetres', '7mm 올립니다.', '0.7cm 올려줘'],
    ['centimetres in Korean', '7mm 올립니다.', '0.7 센티 올려줘'],
    ['inches written as millimetres', '6.35mm(약 6.4mm) 올립니다.', '0.25 inch 올려줘'],
    ['a fraction of an inch', '6.4mm 올립니다.', '1/4인치 올려줘'],
    ['a mixed number of inches', '31.8mm 줄입니다.', '1 1/4 inch 줄여줘'],
    ['a value rounded to whole millimetres', '약 22mm 짧습니다.', '21.5mm'],
    ['the value before it was rounded', '461.55mm입니다.', '461.6mm'],
    ['a range that shares one unit', '5~7mm 사이입니다.', '5mm 또는 7mm'],
    ['zero', '차이를 0mm로 맞춥니다.', '21.5mm'],
    ['millimetres with a Korean particle', '앞목을 7밀리만 올립니다.', '0.7cm 올려줘'],
    ['a range of fractions', '1/4~1/2 inch 범위입니다.', '6.35mm와 12.7mm'],
    ['a value from a range of fractions', '6.35mm 올립니다.', '1/4~1/2 inch'],
    ['a fraction written as one character', '38.1mm 줄입니다.', '1½ inch 줄여줘'],
    ['inches rounded to one decimal', '앞목 깊이는 약 3.2인치입니다.', '81.0mm (8.1cm)'],
    ['a percentage from the source', '신축률 15%입니다.', '신축률: 15 %'],
  ])('keeps a sentence with %s', (_name, note, source) => {
    expect(hideUnsupportedNumbers(note, source)).toBe(note);
  });

  it.each([
    ['a rounded value that is too coarse to check', '2cm 짧습니다.', '21.5mm'],
    ['a value just outside the rounding', '21.8mm 짧습니다.', '21.5mm'],
    ['one unsupported end of a range', '5~9mm 사이입니다.', '5mm 또는 7mm'],
    ['an unsupported value next to a supported one', '목둘레 46.2cm가 41.9cm로 줄어듭니다.', '46.2cm'],
  ])('hides a sentence with %s', (_name, note, source) => {
    expect(hideUnsupportedNumbers(note, source)).toBe('');
  });

  it.each(['원인은 2가지입니다.', '앞뒤 2곳을 확인하세요.', '3단계로 나눕니다.', '노치 4개를 맞춥니다.', '1. 카라를 확인합니다.', '첨부 2쪽을 보았습니다.', '1순위로 권합니다.', '1안과 2안을 비교하세요.', '원인은 1~2가지입니다.', '앞뒤 2~3곳을 확인하세요.', '1, 2안을 비교하세요.', '1차 가봉에서 확인하세요.', '앞중심은 90도를 유지합니다.', '앞중심은 90 도 직각입니다.', '4등분합니다.'])(
    'does not take a count for a measurement: %s', (note) => {
      expect(hideUnsupportedNumbers(note, '메모')).toBe(note);
    });

  it('needs the source for a name that contains a number', () => {
    expect(hideUnsupportedNumbers('AB12S3 도면입니다.', 'AB12S3')).toBe('AB12S3 도면입니다.');
    expect(hideUnsupportedNumbers('AB12S3 도면입니다.', '7mm')).toBe('');
  });

  it('does not take a decimal at the start for a list number', () => {
    expect(hideUnsupportedNumbers('41.9. 목둘레가 줄어듭니다.', '46.2cm')).toBe('목둘레가 줄어듭니다.');
  });

  it('reads a long table quickly', () => {
    const started = Date.now();
    expect(readKnownNumbers('12,34,56,78\n'.repeat(50_000)).length).toBeGreaterThan(200_000);
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it('does not take a size or a piece name for a length', () => {
    expect(hideUnsupportedNumbers('사이즈 95 도면입니다.', '46.2cm', '95')).toBe('사이즈 95 도면입니다.');
    expect(hideUnsupportedNumbers('목둘레가 95cm가 됩니다.', '46.2cm', '95')).toBe('');
    expect(hideUnsupportedNumbers('95% 늘립니다.', '46.2cm', '95')).toBe('');
  });

  it('keeps the other sentences', () => {
    expect(hideUnsupportedNumbers('앞목이 깊습니다. 9mm 올립니다.\n7mm도 적혀 있습니다.', '7mm')).toBe('앞목이 깊습니다.\n7mm도 적혀 있습니다.');
  });
});

describe('withoutUnsupportedNumbers', () => {
  it('drops only the sentences that cannot be checked', () => {
    expect(withoutUnsupportedNumbers('카라가 짧습니다. 41.9cm가 됩니다.', '46.2cm')).toBe('카라가 짧습니다.');
  });

  it('marks the number when nothing else would be left, and never shows it', () => {
    expect(withoutUnsupportedNumbers('46.2cm인 목둘레가 41.9cm로, 다시 380 mm로 줄어듭니다.', '46.2cm'))
      .toBe('46.2cm인 목둘레가 (수치 미확인)로, 다시 (수치 미확인)로 줄어듭니다.');
  });
});

describe('a date that is not in the source', () => {
  it.each([
    ['2026.12.28 작업지시서 확인', '(수치 미확인) 작업지시서 확인'],
    ['1.2.3.4 패턴 수정안입니다.', '(수치 미확인) 패턴 수정안입니다.'],
  ])('is replaced once: %s', (text, expected) => {
    expect(withoutUnsupportedNumbers(text, '46.2cm')).toBe(expected);
  });
});

describe('checkEvidence', () => {
  const note = '앞목을 9mm 올리라고 적혀 있습니다.';

  it('checks a note against its own attachment and keeps notes that have no text to compare with', () => {
    const items = [{ attachmentId: 'memo', note }, { attachmentId: 'photo', note }];
    expect(checkEvidence(items, new Map([['memo', '앞목 7mm']]))).toEqual([{ attachmentId: 'memo', note: '' }, items[1]]);
  });

  it('accepts an empty list', () => {
    expect(checkEvidence([], new Map())).toEqual([]);
  });
});

describe('numbered Markdown', () => {
  it('keeps numbered subheadings, even when the numbers are out of order', () => {
    const note = '**1. 어깨 확인**\n**4) 암홀 점검**\n**③ 소매 확인**\n## 9. 봉제 확인';
    expect(hideUnsupportedNumbers(note, '메모')).toBe(note);
  });

  it('keeps the original table labels, while hiding actual unsupported measurements', () => {
    const note = '| 방법 | 조정 |\n|---|---|\n| ③ 앞암홀 곡선 수정 | 37mm |\n| **⑨ 어깨선 조정** | 확인 |\n| 2) 소매 확인 | 7mm |';
    expect(hideUnsupportedNumbers(note, '7mm')).toBe(note.replace('37mm', '수치 미확인'));
  });

  it.each(['③mm', '③ mm', '3mm', '3 cm', '1.5', '앞판 ③ 확인', '**3. 37mm 조정**'])('still checks %s', (note) => {
    expect(hideUnsupportedNumbers(note, '메모')).toBe('');
  });

  it('does not exempt a number that starts a new sentence in the middle of a line', () => {
    expect(hideUnsupportedNumbers('앞판 확인. 3. 소매 확인', '메모')).toBe('앞판 확인. 소매 확인');
  });

  it('does not allow list numbers in a prior answer to become measurement evidence', () => {
    const source = '**3. 어깨 확인**\n| ⑨ 앞암홀 곡선 수정 | 확인 |\n8) 소매 점검';
    for (const number of [3, 9, 8]) expect(hideUnsupportedNumbers(`${number}mm입니다.`, source)).toBe('');
  });

  it('preserves the order marker when the only sentence needs a number replaced', () => {
    expect(withoutUnsupportedNumbers('**③ 37mm 조정**', '메모')).toBe('**③ (수치 미확인) 조정**');
  });
});
