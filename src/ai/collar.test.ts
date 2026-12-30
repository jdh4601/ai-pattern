import { collarQuestion, statedCollarTarget } from './collar';

const SS17 = { neckTotal: 461.532, collarLength: 439.818 };

describe('collarQuestion', () => {
  it('asks with the lengths the app measured and offers the four answers', () => {
    const question = collarQuestion(SS17);

    expect(question?.question).toBe('카라 달림선이 목둘레의 95.3%입니다(439.8mm / 461.5mm). 카라를 늘려 다는 설계일 수 있습니다. 어느 길이로 맞출까요? 원하는 비율은 입력창에 직접 써도 됩니다.');
    expect(question?.options).toEqual([
      '지금 비율 유지 (늘려 다는 카라입니다)',
      '목둘레와 같게 100% (늘어나지 않는 원단입니다)',
      '가봉용으로 차이의 절반만 (97.6%)',
      '잘 모르겠어요',
    ]);
  });

  it('does not call a longer collar a stretched one', () => {
    const question = collarQuestion({ neckTotal: 400, collarLength: 412 });

    expect(question?.question).not.toContain('늘려 다는');
    expect(question?.options[0]).toBe('지금 비율 유지 (일부러 둔 차이입니다)');
  });

  it('has nothing to ask when the lengths differ by 1.5mm or less', () => {
    expect(collarQuestion({ neckTotal: 440, collarLength: 438.5 })).toBeUndefined();
  });
});

describe('statedCollarTarget', () => {
  const asked = (answer: string) => `${collarQuestion(SS17)!.question}\n→ ${answer}`;
  const half = (1 + SS17.collarLength / SS17.neckTotal) / 2;

  it.each([
    ['지금 비율 유지 (늘려 다는 카라입니다)', 'keep'],
    ['목둘레와 같게 100% (늘어나지 않는 원단입니다)', 1],
    ['가봉용으로 차이의 절반만 (97.6%)', half],
    ['잘 모르겠어요', 'keep'],
  ])('reads the answer "%s"', (answer, expected) => {
    expect(statedCollarTarget([asked(answer)], SS17)).toBe(expected);
  });

  it.each([
    ['카라를 96%로 맞춰 주세요', 0.96],
    ['카라 길이를 목둘레의 96%로 해 주세요', 0.96],
    ['우븐인데 카라를 목둘레와 똑같이 해 주세요', 1],
    ['카라 길이를 목둘레와 똑같이 해 주세요', 1],
    ['카라 길이를 목둘레에 맞춰 주세요', 1],
    ['늘어나지 않는 우븐이고 일부러 둔 차이가 아니에요', 1],
  ])('reads a target the user wrote: %s', (text, expected) => {
    expect(statedCollarTarget([text], SS17)).toBe(expected);
  });

  it.each([
    '카라 끝이 들리는데 왜 그런지 모르겠어요',
    '둘레와 깊이 중 무엇을 줄일까요?\n→ 잘 모르겠어요',
    '목둘레는 편한데 카라 원단 신축률이 30%예요',
    '카라 원단은 신축률 95%예요',
    '카라 원단은 면 100%예요',
    '카라를 120%로 해 주세요',
    '목둘레를 95%로 줄여 주세요',
    '카라 폭을 90%로 줄여 주세요',
    '카라 높이를 90%로 해 주세요',
    '지금 카라는 95%로 달려 있는데 뜨는 이유가 뭐예요?',
    '현재 카라는 95% 비율인데 목이 떠요',
    '카라를 목둘레와 같게 하면 안 돼요',
    '카라를 목둘레에 맞추지 말아 주세요',
    '카라를 96%로 하지 마세요',
    '카라를 목둘레와 똑같이 해야 하나요?',
  ])('does not mistake this for a target: %s', (text) => {
    expect(statedCollarTarget([text], SS17)).toBeUndefined();
  });

  it('reads the second answer of a longer collar as 100%', () => {
    const long = { neckTotal: 400, collarLength: 412 };
    const { question, options } = collarQuestion(long)!;

    expect(options[1]).toBe('목둘레와 같게 100% (일부러 둔 차이가 아닙니다)');
    expect(statedCollarTarget([`${question}\n→ ${options[1]}`], long)).toBe(1);
  });

  it.each(['카라가 짧아 보여요', '목이 들떠요', '좌우를 똑같이 2cm 늘려 주세요', '늘어나지 않게 테이프를 붙였는데 목이 떠요'])(
    'finds no target in "%s"', (text) => {
      expect(statedCollarTarget([text], SS17)).toBeUndefined();
    });

  it('lets the newest statement win', () => {
    expect(statedCollarTarget([asked('지금 비율 유지 (늘려 다는 카라입니다)'), '카라를 100%로 해 주세요'], SS17)).toBe('keep');
  });
});
