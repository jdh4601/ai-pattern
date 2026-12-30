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
    expect(describeQuestion({ ...context, history })).toContain('카라 길이 맞춤(match-collar)"');
  });
});

it('never shows a negative zero', () => {
  const measurements = { ...context.measurements, neckTotal: 440, collarLength: 440.01 };
  expect(describeQuestion({ ...context, measurements })).not.toContain('-0.0');
});

it('tells how far matching moves each end of the collar, because the reply may quote that amount', () => {
  const text = describeQuestion({ ...context, measurements: { ...context.measurements, neckTotal: 462, collarLength: 440 } });
  expect(text).toContain('"카라 길이 맞춤에서 카라 한쪽 끝이 움직이는 양": "11.0mm (1.1cm)"');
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
  expect(SOLUTION_SYSTEM).toContain('summary에 이유를 쓴다');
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
