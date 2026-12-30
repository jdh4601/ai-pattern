import type { SolutionAdvice, SolutionProposal, SymptomAnalysis } from '../shared/ai';
import { amountsOf, checkAdvice, checkAnalysis } from './check-numbers';
import { readKnownNumbers } from './evidence';
import { adviceReply, analysisReply } from './testing';

const known = readKnownNumbers('462.0mm (46.2cm)');
const FABRICATED = '수정하면 목둘레가 41.9cm가 됩니다.';
const analysis: SymptomAnalysis = analysisReply;
const advice = adviceReply as SolutionAdvice;
const symptom = analysis.symptoms[0]!;
const proposal: SolutionProposal = { ...advice.proposals[0]!, adjustment: { kind: 'raise-front-neck', mm: 5 } };
const narrow = (mm: number, guide: string): SolutionProposal => ({ ...proposal, adjustment: { kind: 'narrow-neck', mm }, guide });

describe('checkAnalysis', () => {
  it('leaves an analysis without numbers as it is', () => {
    expect(checkAnalysis(analysis, known)).toEqual(analysis);
  });

  it('keeps measured numbers and drops the sentence with an unknown one', () => {
    const symptoms = [{ ...symptom, summary: `현재 목둘레는 46.2cm입니다. ${FABRICATED}` }];
    expect(checkAnalysis({ ...analysis, symptoms }, known).symptoms[0]?.summary).toBe('현재 목둘레는 46.2cm입니다.');
  });

  it('never shows an unknown number or an empty text, whichever field holds it', () => {
    const { conversationTitle, heading, intro, symptoms } = checkAnalysis({
      ...analysis, conversationTitle: FABRICATED, heading: FABRICATED, intro: FABRICATED,
      symptoms: [{ ...symptom, title: FABRICATED, summary: FABRICATED, checkPoint: FABRICATED }],
    }, known);
    const { title, summary, checkPoint } = symptoms[0]!;
    for (const text of [conversationTitle, heading, intro, title, summary, checkPoint]) {
      expect(text).not.toContain('41.9');
      expect(text.trim()).not.toBe('');
    }
  });

  it('removes every number from the conversation title', () => {
    expect(checkAnalysis({ ...analysis, conversationTitle: '앞목 7mm 올리기' }, known).conversationTitle).toBe('앞목 올리기');
  });
});

describe('checkAdvice', () => {
  it('never shows an unknown number or an empty text, whichever field holds it', () => {
    const { summary, proposals } = checkAdvice({
      ...advice, summary: FABRICATED,
      proposals: [{ ...proposal, title: FABRICATED, guide: FABRICATED, description: [FABRICATED, FABRICATED], appliedSummary: FABRICATED, reason: FABRICATED }],
    }, known);
    const { title, guide, description, appliedSummary, reason } = proposals[0]!;
    expect(description).toHaveLength(1);
    expect(reason).toBe('');
    for (const text of [summary, title, guide, appliedSummary, ...description]) {
      expect(text).not.toContain('41.9');
      expect(text.trim()).not.toBe('');
    }
  });

  it('drops only the lines of the description that cannot be checked', () => {
    const description = ['앞목을 올립니다.', FABRICATED, '어깨선은 유지합니다.'];
    expect(checkAdvice({ ...advice, proposals: [{ ...proposal, description }] }, known).proposals[0]?.description)
      .toEqual(['앞목을 올립니다.', '어깨선은 유지합니다.']);
  });

  it('keeps the amount of the proposal itself, in any unit', () => {
    const reply: SolutionAdvice = {
      ...advice, summary: '앞목 5mm를 권합니다.',
      proposals: [{
        ...proposal, title: '앞목 5mm 올리기', guide: '앞목을 0.5cm 올립니다.', description: ['앞중심을 5mm 올립니다.'],
        appliedSummary: '5mm 올렸습니다.', reason: '5mm가 적당합니다.',
      }],
    };
    expect(checkAdvice(reply, known)).toEqual(reply);
  });

  it('may compare the amounts of the proposals in a reason, but not in what the proposal itself does', () => {
    const reason = '6.5mm 안보다 변화가 작습니다.';
    const { proposals } = checkAdvice({ ...advice, proposals: [narrow(6.5, '안내'), { ...narrow(3, '안내'), reason, title: '목너비 6.5mm 줄이기' }] }, known);
    expect(proposals[1]).toMatchObject({ reason, title: '목너비 (수치 미확인) 줄이기' });
  });

  it('does not accept the amount of another proposal', () => {
    const { proposals } = checkAdvice({ ...advice, proposals: [proposal, narrow(3, '목너비를 5mm 줄입니다.')] }, known);
    expect(proposals[1]?.guide).toBe('목너비를 (수치 미확인) 줄입니다.');
  });

  it('may state the total of a neck that is narrowed on both sides', () => {
    const guide = '좌우 5mm씩 모두 10mm 줄입니다.';
    expect(checkAdvice({ ...advice, proposals: [narrow(5, guide)] }, known).proposals[0]?.guide).toBe(guide);
  });

  it('accepts an advice without proposals', () => {
    const empty: SolutionAdvice = { ...advice, proposals: [] };
    expect(checkAdvice(empty, known)).toEqual(empty);
  });
});

describe('the question of an unclear diagnosis', () => {
  const symptom = { id: 'a', title: '암홀', summary: '요약', checkPoint: '확인', canModify: false };
  const checked = (question: string, options: readonly string[]) => checkAnalysis({
    conversationTitle: '암홀', heading: '암홀', intro: '요약', evidence: [], symptoms: [{ ...symptom, clarification: { question, options } }],
  }, readKnownNumbers('22mm')).symptoms[0]!.clarification;

  it('keeps answers with known numbers and drops the others', () => {
    expect(checked('무엇을 줄일까요?', ['둘레 22mm', '깊이 2.2cm', '깊이 37mm'])).toEqual({ question: '무엇을 줄일까요?', options: ['둘레 22mm', '깊이 2.2cm'] });
  });

  it('is left out when fewer than two answers or no question remain', () => {
    expect(checked('무엇을 줄일까요?', ['둘레 22mm', '깊이 37mm'])).toBeUndefined();
    expect(checked('37mm로 줄일까요?', ['예', '아니요'])).toBeUndefined();
  });
});

it('knows the whole and the single amount of a width change', () => {
  const pieces = [{ pieceName: 'F', copies: 2 }, { pieceName: 'B', copies: 2 }];
  expect(amountsOf({ kind: 'change-width', part: 'body', basis: 'girth', mm: 40, pieces })).toBe('40mm 10mm');
  expect(amountsOf({ kind: 'change-width', part: 'body', basis: 'piece', mm: -10, pieces })).toBe('10mm 40mm');
  expect(amountsOf({ kind: 'change-armhole', basis: 'girth', mm: -20 })).toBe('20mm');
});

it('accepts the amounts of each fit step without inventing a sum', () => {
  const adjustment = {
    kind: 'compound' as const,
    steps: [
      { kind: 'change-shoulder-slope' as const, mm: -4, pieceNames: ['FRONT'] },
      { kind: 'shift-shoulder-seam' as const, mm: 5, pieceNames: ['FRONT', 'BACK'] },
      { kind: 'change-body-balance' as const, mm: 7, pieceNames: ['BACK'] },
      { kind: 'change-sleeve-cap' as const, mm: -3, pieceNames: ['SLEEVE'] },
    ],
  };
  expect(amountsOf(adjustment)).toBe('4mm 5mm 7mm 3mm');
  const guide = '앞 어깨를 4mm 내리고 어깨선을 5mm 앞으로 이동합니다.';
  const { proposals } = checkAdvice({ ...advice, proposals: [{ ...proposal, adjustment, guide, description: ['모두 19mm 바꿉니다.', '뒤 기장은 7mm, 소매산은 3mm 조정합니다.'] }] }, known);
  expect(proposals[0]).toMatchObject({ guide, description: ['뒤 기장은 7mm, 소매산은 3mm 조정합니다.'] });
});
