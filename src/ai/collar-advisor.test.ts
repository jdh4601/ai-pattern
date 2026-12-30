import type { PatternContext } from '../shared/ai';
import { createAdvisor } from './advisor';
import { adviceReply, analysisReply, context, createFakeClient, replyWith, solutionRequest } from './testing';

const measurements = { ...context.measurements!, neckTotal: 461.532, collarLength: 439.818 };
const short: PatternContext = { ...context, measurements, question: '카라가 짧아 보여요', history: [] };
const collarSymptom = { ...analysisReply.symptoms[0]!, asksCollarTarget: true };

const analyze = async (patternContext: PatternContext) => {
  const reply = { ...analysisReply, symptoms: [collarSymptom] };
  const { client } = createFakeClient(() => replyWith({ text: JSON.stringify(reply) }));
  const advisor = createAdvisor({ client, readAttachment: async () => { throw new Error('첨부 없음'); } });
  const result = await advisor.analyze(patternContext);
  if (!result.ok) throw new Error(result.error.message);
  return result.value.symptoms[0];
};

describe('collar target question', () => {
  it('replaces the question of the model with the measured one', async () => {
    const symptom = await analyze(short);

    expect(symptom?.clarification?.question).toContain('95.3%입니다(439.8mm / 461.5mm)');
    expect(symptom?.clarification?.options).toHaveLength(4);
    expect(symptom).not.toHaveProperty('asksCollarTarget');
  });

  it('does not ask again once the user named a target', async () => {
    const symptom = await analyze({ ...short, question: '카라를 96%로 맞춰 주세요' });

    expect(symptom?.clarification).toBeUndefined();
    expect(symptom?.canModify).toBe(true);
  });

  it('offers no card when the user keeps the ratio', async () => {
    const symptom = await analyze({ ...short, question: '질문\n→ 지금 비율 유지 (늘려 다는 카라입니다)' });

    expect(symptom).toBeUndefined();
  });
});

const collarProposal = (ratio: number) => ({ ...adviceReply.proposals[0]!, adjustment: { kind: 'match-collar', ratio }, description: ['카라 길이를 바꿉니다.'] });

const propose = async (question: string, ratio: number) => {
  const reply = { ...adviceReply, proposals: [collarProposal(ratio)] };
  const { client } = createFakeClient(() => replyWith({ text: JSON.stringify(reply) }));
  const advisor = createAdvisor({ client, readAttachment: async () => { throw new Error('첨부 없음'); } });
  const result = await advisor.propose({ ...solutionRequest, ...short, question });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

describe('collar proposals', () => {
  it('states the target ratio and lengths that the app computed', async () => {
    const { proposals } = await propose('카라를 96%로 맞춰 주세요', 0.96);

    expect(proposals[0]?.description).toContain('목표는 목둘레의 96%입니다(카라 439.8mm → 443.1mm). 재단선 기준이니 시접과 노치를 확인해 주세요.');
  });

  it('asks for a fitting check when only half the difference is changed', async () => {
    const { proposals } = await propose('가봉용으로 차이의 절반만', (1 + 439.818 / 461.532) / 2);

    expect(proposals[0]?.description.at(-1)).toContain('본재단 전에 가봉으로 확인해 주세요.');
  });

  it.each([['카라가 짧아 보여요', 1], ['카라를 96%로 맞춰 주세요', 1], ['지금 비율 유지', 1]])(
    'drops a card whose target the user did not name: %s', async (question, ratio) => {
      const { proposals, summary } = await propose(question, ratio);

      expect(proposals).toEqual([]);
      expect(summary).toContain('목표 길이를 알려 주시면');
    });
});
