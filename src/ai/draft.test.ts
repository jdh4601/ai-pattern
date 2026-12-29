import { readDraft } from './draft';
import { finishedSentences } from './reason';

describe('finishedSentences', () => {
  it.each([
    ['첫 문장입니다. 둘째 문', '첫 문장입니다.'],
    ['아직 끝나지 않은', ''],
    ['품은 3.5', ''],
    ['설명입니다.\n\n1. ', '설명입니다.'],
    ['설명입니다.\n1. 암홀을 봅니다. 그리고', '설명입니다.\n1. 암홀을 봅니다.'],
    ['표입니다.\n| 부위 | 값 |\n', '표입니다.'],
    ['| 부위 | 값 |\n| --- | --- |\n| 품 | 5', '| 부위 | 값 |\n| --- | --- |'],
  ])('keeps only what will not change any more: %j', (text, expected) => {
    expect(finishedSentences(text)).toBe(expected);
  });
});

describe('readDraft', () => {
  const evidence = [{ attachmentId: 'a', note: '품 "50"이 보입니다.' }];
  const whole = JSON.stringify({ evidence, heading: '제목, "intro": "가짜"', intro: '첫 줄.\n"둘째" 줄.', symptoms: [] });

  it('reads the unfinished field and what came before it', () => {
    const cut = whole.slice(0, whole.indexOf('둘째') + 1);
    expect(readDraft(cut, 'intro')).toEqual({ text: '첫 줄.\n"둘', isFinished: false, evidence });
    expect(readDraft(whole, 'intro')).toEqual({ text: '첫 줄.\n"둘째" 줄.', isFinished: true, evidence });
  });

  it('never fails, wherever the reply is cut', () => {
    for (let end = 0; end <= whole.length; end += 1) {
      const text = readDraft(whole.slice(0, end), 'intro')?.text ?? '';
      expect('첫 줄.\n"둘째" 줄.'.startsWith(text)).toBe(true);
    }
  });

  it('finds nothing before the field starts or in broken JSON', () => {
    expect(readDraft('{"heading":"제목"', 'intro')).toBeNull();
    expect(readDraft('{"intro":"줄\n바꿈"', 'intro')).toBeNull();
  });
});
