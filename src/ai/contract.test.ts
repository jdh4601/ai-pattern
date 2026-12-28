import { parseAnalysis, parseAdvice, ANALYSIS_FORMAT, ADVICE_FORMAT } from './contract';
import { adviceReply, analysisReply } from './testing';

const json = (value: unknown): string => JSON.stringify(value);
const withFirstAmount = (mm: number | string): unknown => ({
  ...adviceReply,
  proposals: [{ ...adviceReply.proposals[0], adjustment: { kind: 'raise-front-neck', mm } }, ...adviceReply.proposals.slice(1)],
});

describe('parseAnalysis', () => {
  it('returns the analysis in the order given by the model', () => {
    expect(parseAnalysis(json(analysisReply), [])).toEqual({ ok: true, value: analysisReply });
  });

  it.each([
    ['text that is not JSON', '{"conversationTitle": "카'],
    ['a missing symptom', json({ ...analysisReply, symptoms: analysisReply.symptoms.slice(1) })],
    ['a repeated symptom', json({
      ...analysisReply,
      symptoms: [...analysisReply.symptoms.slice(0, 3), analysisReply.symptoms[0]],
    })],
    ['an unknown symptom', json({
      ...analysisReply,
      symptoms: [...analysisReply.symptoms.slice(0, 3), { id: 'other', reason: '이유' }],
    })],
    ['a blank title', json({ ...analysisReply, conversationTitle: ' ' })],
  ])('rejects %s', (_name, text) => {
    expect(parseAnalysis(text, []).ok).toBe(false);
  });

  it('hides measurements written in a symptom reason', () => {
    const symptoms = [{ id: 'seam-wavy', reason: '목둘레가 깁니다. 차이는 9.9cm입니다.' }, ...analysisReply.symptoms.slice(1)];
    const result = parseAnalysis(json({ ...analysisReply, symptoms }), []);
    expect(result.ok && result.value.symptoms[0]?.reason).toBe('목둘레가 깁니다.');
  });
});

describe('evidence', () => {
  const evidence = (...ids: string[]): string =>
    json({ ...analysisReply, evidence: ids.map((attachmentId) => ({ attachmentId, note: '사진에서 주름을 확인했습니다.' })) });

  it('accepts every attachment exactly once in any order', () => {
    expect(parseAnalysis(evidence('b', 'a'), ['a', 'b']).ok).toBe(true);
  });

  it.each([
    ['a missing attachment', ['a']],
    ['a repeated attachment', ['a', 'a', 'b']],
    ['a repeated attachment in place of another', ['a', 'a']],
    ['an unknown attachment', ['a', 'c']],
  ])('rejects %s', (_name, ids) => {
    expect(parseAnalysis(evidence(...ids), ['a', 'b']).ok).toBe(false);
  });

  it('applies to solution advice as well', () => {
    expect(parseAdvice(json(adviceReply), ['a']).ok).toBe(false);
  });
});

describe('parseAdvice', () => {
  it('returns one proposal of each kind in the order given by the model', () => {
    expect(parseAdvice(json(adviceReply), [])).toEqual({ ok: true, value: adviceReply });
  });

  it.each([0.1, 7, 500])('accepts %s mm because there is no upper limit', (mm) => {
    expect(parseAdvice(json(withFirstAmount(mm)), []).ok).toBe(true);
  });

  it.each([
    ['zero', json(withFirstAmount(0))],
    ['a negative amount', json(withFirstAmount(-3))],
    ['a text amount', json(withFirstAmount('7mm'))],
    ['an infinite amount', json(withFirstAmount(12345)).replace('12345', '1e999')],
    ['a missing kind', json({ ...adviceReply, proposals: adviceReply.proposals.slice(1) })],
    ['a repeated kind', json({ ...adviceReply, proposals: [...adviceReply.proposals.slice(0, 2), adviceReply.proposals[0]] })],
  ])('rejects %s', (_name, text) => {
    expect(parseAdvice(text, []).ok).toBe(false);
  });

  it('keeps the proposal when its whole reason is hidden', () => {
    const proposals = [{ ...adviceReply.proposals[0], reason: '목둘레가 45.5cm가 됩니다.' }, ...adviceReply.proposals.slice(1)];
    const result = parseAdvice(json({ ...adviceReply, proposals }), []);
    expect(result.ok && result.value.proposals[0]).toEqual({ ...adviceReply.proposals[0], reason: '' });
  });
});

describe('output formats', () => {
  const UNSUPPORTED = ['oneOf', 'minimum', 'exclusiveMinimum', 'maxItems', 'minLength'];
  const keysOf = (value: unknown): string[] =>
    value !== null && typeof value === 'object'
      ? Object.entries(value).flatMap(([key, child]) => [key, ...keysOf(child)])
      : [];

  it.each([['analysis', ANALYSIS_FORMAT], ['advice', ADVICE_FORMAT]])(
    'sends the %s schema without keywords the API rejects', (_name, format) => {
      expect(format.type).toBe('json_schema');
      expect(keysOf(format.schema).filter((key) => UNSUPPORTED.includes(key))).toEqual([]);
    });
});

it('removes numbers from the conversation title', () => {
  const reply = parseAnalysis(JSON.stringify({ ...analysisReply, conversationTitle: '앞목 7mm 올리기' }), []);
  expect(reply).toMatchObject({ value: { conversationTitle: '앞목 올리기' } });
});
