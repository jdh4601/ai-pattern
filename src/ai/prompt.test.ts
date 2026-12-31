import { analysisReply, context, solutionRequest } from './testing';
import { ANALYSIS_SYSTEM, SOLUTION_SYSTEM, describeQuestion, describeSolutionRequest, knownNumbersForSolution, knownNumbersSource, namesOf } from './prompt';
import type { Adjustment } from '../shared/pattern';
import { loadPatternRules } from './rules';

const turn = { question: '목너비를 줄여 주세요', heading: '목너비 진단', intro: '목너비가 넓습니다.' };

describe('describeQuestion', () => {
  it('leaves out the history of a first question', () => {
    expect(describeQuestion(context)).not.toContain('이전 대화 기록');
    expect(describeQuestion({ ...context, history: [] })).not.toContain('이전 대화 기록');
  });

  it('tells what was applied earlier in words and with its amount', () => {
    const history = [turn, { ...turn, appliedTitle: '목너비 줄이기 안', appliedAdjustment: { kind: 'narrow-neck', mm: 6 } as const }];
    const text = describeQuestion({ ...context, history });
    expect(text).toContain('"도면에 적용한 수정안": "없음"');
    expect(text).toContain('"도면에 적용한 수정안": "목너비 줄이기 안"');
    expect(text).toContain('목너비 줄이기(narrow-neck) 6.0mm');
    expect(text).toContain('이미 반영되어 있다');
  });

  it('describes an earlier match of the collar without an amount', () => {
    const history = [{ ...turn, appliedTitle: '카라 맞춤', appliedAdjustment: { kind: 'match-collar' } as const }];
    expect(describeQuestion({ ...context, history })).toContain('카라 길이 맞춤(match-collar) 목둘레의 100.0%"');
  });
});

it('never shows a negative zero', () => {
  const measurements = { ...context.measurements, neckTotal: 440, collarLength: 440.01 };
  expect(describeQuestion({ ...context, measurements })).not.toContain('-0.0');
});

it('tells how far matching moves each end of the collar, because the reply may quote that amount', () => {
  const text = describeQuestion({ ...context, measurements: { ...context.measurements, neckTotal: 462, collarLength: 440 } });
  expect(text).toContain('"카라를 목둘레와 같게 만들 때 카라 한쪽 끝이 움직이는 양": "11.0mm (1.1cm)"');
});

describe('describeSolutionRequest', () => {
  it('names the chosen diagnosis', () => {
    const [first] = analysisReply.symptoms;
    expect(describeSolutionRequest({ ...solutionRequest, symptomId: first!.id })).toContain(`${first!.title} (${first!.id})`);
  });

  it('falls back to the id when the diagnosis is no longer listed', () => {
    expect(describeSolutionRequest({ ...solutionRequest, symptomId: 'gone' })).toContain('사용자가 선택한 진단 항목: gone');
  });
});

describe('known numbers', () => {
  it('hold everything that the prompt states about the pattern', () => {
    const named = { ...context, size: '105', pieceNames: ['FRONT-7'] };
    for (const expected of [context.question, '123.4mm', '462.0mm']) expect(knownNumbersSource(named)).toContain(expected);
    for (const expected of [context.styleName, '105', 'FRONT-7']) expect(namesOf(named)).toContain(expected);
    expect(knownNumbersSource(named)).not.toContain('105');
  });

  it('hold the earlier turns with the applied amount', () => {
    const history = [{ ...turn, intro: '10.4cm입니다.', appliedAdjustment: { kind: 'raise-front-neck', mm: 7 } as const }];
    const known = knownNumbersSource({ ...context, history });
    expect(known).toContain('10.4cm');
    expect(known).toContain('7.0mm');
  });

  it('include the checked analysis for the solutions', () => {
    const analysis = { ...analysisReply, intro: '사진의 9mm를 확인했습니다.' };
    expect(knownNumbersForSolution({ ...solutionRequest, analysis })).toContain('9mm');
  });
});

it('gives both tasks the same rules', () => {
  for (const system of [ANALYSIS_SYSTEM, SOLUTION_SYSTEM]) expect(system.startsWith(loadPatternRules())).toBe(true);
});

it('tells SOLUTION_SYSTEM there is no upper cap on proposals and explains how to handle requested counts', () => {
  expect(SOLUTION_SYSTEM).not.toContain('0~3개');
  expect(SOLUTION_SYSTEM).not.toContain('세 가지를 억지로 다 채우지 않는다');
  expect(SOLUTION_SYSTEM).toContain('개수 상한은 없');
  expect(SOLUTION_SYSTEM).toContain('서로 다른 원인이나 수정 방법을 먼저');
  expect(SOLUTION_SYSTEM).toContain('summary에 모자란 이유');
});

test('a pattern without measurements sends its lines, which may then be quoted', () => {
  const line = { label: 'Body_Front 1번 선 (위쪽, 가로 곡선)', mm: 254 };
  const unmeasured = { ...context, measurements: null, lines: [line, { ...line, mm: 260 }] };
  const text = describeQuestion(unmeasured);
  expect(text).toContain('Body_Front 1번 선 (위쪽, 가로 곡선)');
  expect(text).toContain('254.0mm');
  expect(text).toContain('260.0mm');
  expect(text).toContain('canModify는 모두 false');
  expect(text).not.toContain('목둘레 전체');
  expect(knownNumbersSource(unmeasured)).toContain('254.0mm (25.4cm)');
});

describe('length changes', () => {
  const jacket = { ...context, measurements: null, lines: [], lengthPieces: [{ label: 'Body_Front', mm: 766.8 }] };

  it('names the pieces that can change and allows nothing else without measurements', () => {
    const text = describeQuestion(jacket);
    expect(text).toContain('"세로 길이": "766.8mm (76.7cm)"');
    expect(text).toContain('이 도면에서 할 수 있는 수정: 기장 조정(change-length).');
    expect(text).not.toContain('canModify는 모두 false');
    expect(knownNumbersSource(jacket)).toContain('766.8mm');
  });

  it('tells a follow-up question how far and which way the hem went', () => {
    const adjustment = { kind: 'change-length', mm: -30, pieceNames: ['Body_Front', 'Body_Back'] } as const;
    expect(describeQuestion({ ...jacket, history: [{ ...turn, appliedAdjustment: adjustment }] }))
      .toContain('기장 조정(change-length) 30.0mm 줄이기 (Body_Front, Body_Back)');
  });
});

describe('armhole and width changes', () => {
  const armhole = [{ label: '암홀 전체 둘레', mm: 484.7 }];
  const body = [{ label: 'Body_Front', mm: 277 }];
  const jacket = { ...context, measurements: null, lines: [], armhole, bodyWidthPieces: body };

  it('are offered only where the drawing was found to allow them', () => {
    const text = describeQuestion(jacket);
    expect(text).toContain('이 도면에서 할 수 있는 수정: 암홀 조정(change-armhole), 몸판 품 조정(change-width, part: body).');
    expect(text).toContain('484.7mm (48.5cm)');
    expect(text).not.toContain('canModify는 모두 false');
    expect(knownNumbersSource(jacket)).toContain('277.0mm');
    expect(describeQuestion(context)).toContain('이 도면에서 할 수 있는 수정: 앞목 올리기(raise-front-neck), 목너비 줄이기(narrow-neck), 카라 길이 맞춤(match-collar).');
  });

  it('are told to a follow-up question with their basis and direction', () => {
    const ask = (appliedAdjustment: Adjustment) => describeQuestion({ ...jacket, history: [{ ...turn, appliedAdjustment }] });
    expect(ask({ kind: 'change-armhole', basis: 'depth', mm: -10 })).toContain('암홀 조정(change-armhole) 깊이 10.0mm 줄이기');
    expect(ask({ kind: 'change-width', part: 'sleeve', basis: 'girth', mm: 20, pieces: [{ pieceName: 'Sleeve', copies: 1 }] }))
      .toContain('소매통 조정(change-width) 전체 둘레 20.0mm 늘리기 (Sleeve)');
  });
});

describe('fit adjustments in the conversation', () => {
  it('describes compound steps in order with their names and directions', () => {
    const appliedAdjustment: Adjustment = { kind: 'compound', steps: [
      { kind: 'change-shoulder-slope', mm: -4, pieceNames: ['FRONT'] },
      { kind: 'shift-shoulder-seam', mm: 5, pieceNames: ['FRONT', 'BACK'] },
      { kind: 'change-body-balance', mm: -7, pieceNames: ['BACK'] },
      { kind: 'change-sleeve-cap', mm: 3, pieceNames: ['SLEEVE'] },
    ] };
    const ask = { ...context, history: [{ ...turn, appliedAdjustment }] };
    const text = describeQuestion(ask);
    expect(text).toContain('어깨 경사 조정(change-shoulder-slope) 4.0mm 내리기 (FRONT) → 어깨선 위치 조정(shift-shoulder-seam) 5.0mm 앞으로 (FRONT, BACK) → 앞뒤 기장 밸런스 조정(change-body-balance) 7.0mm 줄이기 (BACK) → 소매산 높이 조정(change-sleeve-cap) 3.0mm 올리기 (SLEEVE)');
    for (const amount of ['4.0mm', '5.0mm', '7.0mm', '3.0mm']) expect(knownNumbersSource(ask)).toContain(amount);
  });

  it('asks for different kinds of methods first and keeps any manual-only methods in prose', () => {
    expect(SOLUTION_SYSTEM).toContain('모자랄 때만 조정량을 달리한');
    expect(SOLUTION_SYSTEM).toContain('그릴 수 없는 방법은 글로 따로 안내한다');
    expect(SOLUTION_SYSTEM).toContain('실제로 제안한 수정안의 수와 이유');
  });
});

describe('trial-verified fit abilities', () => {
  const empty = { ...context, measurements: null, lines: [] };
  const advertised = (value: Parameters<typeof describeQuestion>[0]) => describeQuestion(value).split('\n').find((line) => line.startsWith('이 도면'));

  it('advertises only the tested operations and names of pieces or pairs', () => {
    const fit = { ...empty, shoulderSlopePieces: ['FRONT-2'], shoulderSeamPairs: [['FRONT-2', 'BACK-3']], sleeveCapPieces: ['SLEEVE-4'] };
    expect(advertised(fit)).toBe('이 도면에서 할 수 있는 수정: 어깨 경사 조정(change-shoulder-slope), 어깨선 위치 조정(shift-shoulder-seam), 소매산 높이 조정(change-sleeve-cap). 여기에 없는 수정은 이 도면에서 할 수 없다.');
    const prompt = describeQuestion(fit);
    expect(prompt).toContain('"어깨 경사를 바꿀 수 있는 조각": [\n  "FRONT-2"');
    expect(prompt).toContain('"어깨선을 옮길 수 있는 앞판·뒤판 쌍(앞판부터)": [\n  [\n   "FRONT-2",\n   "BACK-3"');
    expect(prompt).toContain('"소매산 높이를 바꿀 수 있는 조각": [\n  "SLEEVE-4"');
    expect(prompt).not.toContain('앞뒤 기장 밸런스를 바꿀 수 있는 조각');
    expect(namesOf(fit)).toContain('BACK-3');
    expect(knownNumbersSource(fit)).not.toContain('BACK-3');
  });

  it('allows body balance and compound only if trial capability was supplied', () => {
    const fit = { ...empty, bodyBalancePieces: ['BACK'], compoundAvailable: true };
    expect(advertised(fit)).toContain('앞뒤 기장 밸런스 조정(change-body-balance), 묶음 수정(compound)');
    expect(describeQuestion(fit)).toContain('"앞뒤 기장 밸런스를 바꿀 수 있는 조각": [\n  "BACK"');
    expect(advertised({ ...empty, bodyBalancePieces: [], compoundAvailable: false })).toContain('canModify는 모두 false');
  });
});

it('tells what cannot be changed with the reason, and the kind of each piece', () => {
  const text = describeQuestion({
    ...context, pieceNames: ['FRONT', 'LEG'], pieceKinds: ['앞판', null],
    refusedChanges: [{ changes: ['어깨 경사'], pieces: ['FRONT'], reason: '해당 조각에서 어깨선과 암홀을 구분할 수 없습니다.' }],
  });
  expect(text).toMatch(/"이름": "FRONT",\s*"종류": "앞판"/);
  expect(text).toMatch(/"이름": "LEG",\s*"종류": "모름"/);
  expect(text).toContain('"할 수 없는 수정과 이유"');
  expect(text).toContain('해당 조각에서 어깨선과 암홀을 구분할 수 없습니다.');
  expect(ANALYSIS_SYSTEM).toContain('할 수 없는 수정과 이유');
});

it('gathers a requested number of solutions into one card and does not argue against the number', () => {
  expect(ANALYSIS_SYSTEM).toContain('개수를 말하거나 한 번에, 또는 여러 개를 비교');
  expect(ANALYSIS_SYSTEM).toContain('카드 하나에 모은다');
  expect(ANALYSIS_SYSTEM).toContain('개수를 사양하거나');
  expect(SOLUTION_SYSTEM).toContain('모든 원인');
  expect(SOLUTION_SYSTEM).toContain('두 방향이 모두 가능한 경우에만 반대 방향');
  expect(SOLUTION_SYSTEM).not.toContain('방향이 반대인 안으로');
  expect(SOLUTION_SYSTEM).not.toContain('이세 분량을 유지하고');
  expect(SOLUTION_SYSTEM).toContain('적용 결과의 안내를 확인해 주세요');
  expect(loadPatternRules()).not.toContain('이세 분량이 유지된다');
  expect(loadPatternRules()).toContain('거싯');
  expect(SOLUTION_SYSTEM).toContain('모자랄 때만 조정량을 달리한');
  expect(SOLUTION_SYSTEM).toContain('어느 원인일 때 맞는지');
  expect(SOLUTION_SYSTEM).toContain('CAD에서 직접');
});

it('keeps first fitting amounts small, puts the first thing to try first and judges the balance by the hems', () => {
  expect(SOLUTION_SYSTEM).toContain('3~5mm');
  expect(SOLUTION_SYSTEM).toContain('묶음 안도 단계마다 5mm 이하');
  expect(SOLUTION_SYSTEM).toContain('첫 가봉에서 먼저 해 볼 안');
  expect(SOLUTION_SYSTEM).toContain('본재단에 쓰지 말라는 말은 되풀이하지 않는다');
  expect(loadPatternRules()).toContain('앞밑단과 뒷밑단 중 어느 쪽이 들리는지');
  expect(loadPatternRules()).toContain('뒤 상부를 늘리는 안과 줄이는 안을 함께');
});

it('tells how far each first fitting change goes on this drawing', () => {
  const text = describeQuestion({ ...context, fittingRanges: [{ change: '소매산 높이', pieces: [['SLEEVE']], plus: 0, minus: 3 }] });
  expect(text).toContain('이 도면에 적용되는 첫 가봉 양');
  expect(text).toMatch(/"올리기·늘리기·앞으로": "적용 안 됨"/);
  expect(text).toMatch(/"내리기·줄이기·뒤로": "3mm까지"/);
  expect(SOLUTION_SYSTEM).toContain("'이 도면에 적용되는 첫 가봉 양'");
});

it('starts the cap height at 3mm and asks the reason to explain the order', () => {
  expect(SOLUTION_SYSTEM).toContain('소매산 높이는 처음에 3mm');
  expect(SOLUTION_SYSTEM).toContain('적용 결과를 확인하라는 말로 대신하지 않는다');
});

it('says that a sleeve width change refits the cap, and that it is refused when it cannot', () => {
  expect(ANALYSIS_SYSTEM).toContain('앱이 소매산 높이를 함께 고쳐 암홀과 맞춘다');
  expect(ANALYSIS_SYSTEM).toContain('맞출 수 없으면 적용되지 않는다');
  expect(ANALYSIS_SYSTEM).not.toContain('소매는 소매 기장과 소매산 높이');
});

it('does not promise that a shorter sleeve keeps its cuff', () => {
  for (const system of [ANALYSIS_SYSTEM, SOLUTION_SYSTEM]) {
    expect(system).toContain('부리 폭이나 커프스가 유지된다고 쓰지 않는다');
    expect(system).toContain('옆선을 따라 부리를 평행하게');
  }
  expect(loadPatternRules()).not.toMatch(/보존 항목\*\*: 밑단 모양, 다트, 목둘레, 어깨선, 암홀, 카라, 조각의 폭\.$/m);
});

it('says that a body width change refits the cap to the new armhole', () => {
  expect(ANALYSIS_SYSTEM).toContain('몸판 품을 바꿔 암홀이 달라지면 앱이 소매산 높이를 새 암홀에 맞춘다');
});

it('says which rising hem asks for a longer back or front', () => {
  expect(loadPatternRules()).toContain('뒷밑단이 들리고 등 위쪽이 당기면 뒤 상부를 늘린다');
  expect(loadPatternRules()).toContain('앞밑단이 들리고 앞가슴 위쪽이 당기면 앞 상부를 늘린다');
});
