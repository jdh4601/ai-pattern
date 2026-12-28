import { parseAnalysis, parseAdvice, ANALYSIS_FORMAT, ADVICE_FORMAT } from './contract';
import { adviceReply, analysisReply } from './testing';

const json = (value: unknown): string => JSON.stringify(value);
const withFirstAmount = (mm: number | string): unknown => ({
  ...adviceReply,
  proposals: [{ ...adviceReply.proposals[0], adjustment: { kind: 'raise-front-neck', mm } }, ...adviceReply.proposals.slice(1)],
});

describe('parseAnalysis', () => {
  it('accepts dynamic diagnoses with arbitrary ids and counts between 1 and 5', () => {
    expect(parseAnalysis(json(analysisReply), [])).toEqual({ ok: true, value: analysisReply });
    const single = { ...analysisReply, symptoms: [analysisReply.symptoms[0]!] };
    expect(parseAnalysis(json(single), []).ok).toBe(true);
  });

  it.each([
    ['text that is not JSON', '{"conversationTitle": "카'],
    ['empty symptoms', json({ ...analysisReply, symptoms: [] })],
    ['more than 5 symptoms', json({
      ...analysisReply,
      symptoms: Array.from({ length: 6 }, (_, i) => ({ ...analysisReply.symptoms[0]!, id: `s-${i}` })),
    })],
    ['duplicate symptom ids', json({
      ...analysisReply,
      symptoms: [analysisReply.symptoms[0]!, analysisReply.symptoms[0]!],
    })],
    ['a blank title', json({ ...analysisReply, conversationTitle: ' ' })],
    ['a blank heading', json({ ...analysisReply, heading: '' })],
  ])('rejects %s', (_name, text) => {
    expect(parseAnalysis(text, []).ok).toBe(false);
  });

  it('keeps measured numbers from knownSource and hides unverified fabricated numbers', () => {
    const symptoms = [{
      ...analysisReply.symptoms[0]!,
      summary: '현재 목둘레는 46.2cm입니다. 수정하면 41.9cm가 됩니다.',
    }];
    const result = parseAnalysis(json({ ...analysisReply, symptoms }), [], '462.0mm (46.2cm)');
    expect(result.ok && result.value.symptoms[0]?.summary).toBe('현재 목둘레는 46.2cm입니다.');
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
  it('accepts 0 to 3 unique proposals in any order', () => {
    expect(parseAdvice(json(adviceReply), [])).toEqual({ ok: true, value: adviceReply });
    expect(parseAdvice(json({ ...adviceReply, proposals: [] }), []).ok).toBe(true);
    expect(parseAdvice(json({ ...adviceReply, proposals: [adviceReply.proposals[2]!] }), []).ok).toBe(true);
  });

  it.each([0.1, 7, 500])('accepts positive mm amount %s', (mm) => {
    expect(parseAdvice(json(withFirstAmount(mm)), []).ok).toBe(true);
  });

  it.each([
    ['zero', json(withFirstAmount(0))],
    ['a negative amount', json(withFirstAmount(-3))],
    ['a text amount', json(withFirstAmount('7mm'))],
    ['an infinite amount', json(withFirstAmount(12345)).replace('12345', '1e999')],
    ['a repeated kind', json({ ...adviceReply, proposals: [adviceReply.proposals[0]!, adviceReply.proposals[0]!] })],
    ['blank summary', json({ ...adviceReply, summary: ' ' })],
  ])('rejects %s', (_name, text) => {
    expect(parseAdvice(text, []).ok).toBe(false);
  });

  it('keeps the proposal while hiding fabricated numbers in reason when knownSource is supplied', () => {
    const proposals = [{ ...adviceReply.proposals[0]!, reason: '목둘레가 45.5cm가 됩니다.' }];
    const result = parseAdvice(json({ ...adviceReply, proposals }), [], '462.0mm (46.2cm)');
    expect(result.ok && result.value.proposals[0]?.reason).toBe('');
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
