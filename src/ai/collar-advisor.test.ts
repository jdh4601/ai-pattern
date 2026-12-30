import type { PatternContext } from '../shared/ai';
import { createAdvisor } from './advisor';
import { analysisReply, context, createFakeClient, replyWith } from './testing';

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
