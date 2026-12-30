import type { SolutionProposal as Proposal } from '../shared/ai';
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
    ['duplicate symptom ids', json({
      ...analysisReply,
      symptoms: [analysisReply.symptoms[0]!, analysisReply.symptoms[0]!],
    })],
    ['a blank title', json({ ...analysisReply, conversationTitle: ' ' })],
    ['a blank heading', json({ ...analysisReply, heading: '' })],
  ])('rejects %s', (_name, text) => {
    expect(parseAnalysis(text, []).ok).toBe(false);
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
  it('accepts zero, one, three, or ten unique proposals without capping the count', () => {
    expect(parseAdvice(json(adviceReply), [])).toEqual({ ok: true, value: adviceReply });
    expect(parseAdvice(json({ ...adviceReply, proposals: [] }), []).ok).toBe(true);
    expect(parseAdvice(json({ ...adviceReply, proposals: [adviceReply.proposals[2]!] }), []).ok).toBe(true);

    const ten = Array.from({ length: 10 }, (_, i) => ({
      ...adviceReply.proposals[0]!,
      adjustment: { kind: 'raise-front-neck' as const, mm: i + 1 },
      title: `수정안 ${i + 1}`,
    }));
    const parsed = parseAdvice(json({ ...adviceReply, proposals: ten }), []);
    expect(parsed.ok && parsed.value.proposals).toHaveLength(10);
    expect(parsed.ok && parsed.value.proposals.map(({ title }) => title)).toEqual(ten.map(({ title }) => title));
  });

  it.each([0.1, 7, 500])('accepts positive mm amount %s', (mm) => {
    expect(parseAdvice(json(withFirstAmount(mm)), []).ok).toBe(true);
  });

  it.each([
    ['zero', json(withFirstAmount(0))],
    ['a negative amount', json(withFirstAmount(-3))],
    ['a text amount', json(withFirstAmount('7mm'))],
    ['an infinite amount', json(withFirstAmount(12345)).replace('12345', '1e999')],
    ['blank summary', json({ ...adviceReply, summary: ' ' })],
  ])('rejects %s', (_name, text) => {
    expect(parseAdvice(text, []).ok).toBe(false);
  });
});

describe('a usable reply that offers too much', () => {
  const [raise, narrow, match] = adviceReply.proposals as [Proposal, Proposal, Proposal];
  const withAmount = (mm: number) => ({ ...narrow, adjustment: { kind: 'narrow-neck' as const, mm } });
  const adjustmentsOf = (...proposals: readonly Proposal[]) => {
    const reply = parseAdvice(json({ ...adviceReply, proposals }), []);
    return reply.ok ? reply.value.proposals.map(({ adjustment }) => adjustment) : reply.error;
  };

  it('may offer one kind with different amounts, to compare them', () => {
    expect(adjustmentsOf(withAmount(3), withAmount(2), match)).toEqual([
      { kind: 'narrow-neck', mm: 3 }, { kind: 'narrow-neck', mm: 2 }, { kind: 'match-collar', ratio: 1 },
    ]);
  });

  it('drops a proposal that repeats an earlier one', () => {
    expect(adjustmentsOf(withAmount(3), match, withAmount(3), match)).toEqual([{ kind: 'narrow-neck', mm: 3 }, { kind: 'match-collar', ratio: 1 }]);
  });

  it('drops repeated proposals across more than three options while keeping every unique proposal', () => {
    const distinct = [
      match,
      ...([1, 2, 3, 4, 5].map((mm) => ({ ...raise, adjustment: { kind: 'raise-front-neck' as const, mm } }))),
      ...([1, 2, 3, 4].map((mm) => withAmount(mm))),
    ];
    const withDupes = [...distinct, withAmount(2), match, { ...raise, adjustment: { kind: 'raise-front-neck' as const, mm: 3 } }];
    expect(adjustmentsOf(...withDupes)).toEqual(distinct.map(({ adjustment }) => adjustment));
  });

  it('keeps all distinct solutions without an upper limit while keeping the best five diagnoses', () => {
    expect(adjustmentsOf(raise, narrow, match, withAmount(2))).toEqual([raise, narrow, match, withAmount(2)].map(({ adjustment }) => adjustment));
    const symptoms = Array.from({ length: 7 }, (_, i) => ({ ...analysisReply.symptoms[0]!, id: `s-${i}` }));
    const reply = parseAnalysis(json({ ...analysisReply, symptoms }), []);
    expect(reply.ok && reply.value.symptoms.map(({ id }) => id)).toEqual(['s-0', 's-1', 's-2', 's-3', 's-4']);
  });
});

describe('limits of the schema', () => {
  const symptoms = (count: number) => Array.from({ length: count }, (_, i) => ({ ...analysisReply.symptoms[0]!, id: `s-${i}` }));
  const describedBy = (description: readonly string[]) =>
    json({ ...adviceReply, proposals: [{ ...adviceReply.proposals[0]!, description }] });

  it.each([[0, true], [1, true], [5, true]])('with %i diagnoses is accepted: %s', (count, accepted) => {
    expect(parseAnalysis(json({ ...analysisReply, symptoms: symptoms(count) }), []).ok).toBe(accepted);
  });

  it.each([[[], false], [['가'], true], [['가', '나', '다'], true], [['가', '나', '다', '라'], false], [['가', '  '], false]])(
    'with the description %j is accepted: %s', (lines, accepted) => {
      expect(parseAdvice(describedBy(lines), []).ok).toBe(accepted);
    });

  it('compares ids after trimming them', () => {
    const [first, second] = symptoms(2);
    expect(parseAnalysis(json({ ...analysisReply, symptoms: [{ ...first!, id: 'neck' }, { ...second!, id: ' neck ' }] }), []).ok).toBe(false);
  });

  it.each(['"text"', '123', 'null', '[]', ''])('explains in Korean that %s is not an answer', (text) => {
    const result = parseAnalysis(text, []);
    expect(!result.ok && result.error).toBe('JSON 형식이 아닙니다');
  });

  it.each([
    ['an unknown kind', { kind: 'widen-neck', mm: 5 }],
    ['a missing amount', { kind: 'narrow-neck' }],
  ])('rejects %s', (_name, adjustment) => {
    expect(parseAdvice(json({ ...adviceReply, proposals: [{ ...adviceReply.proposals[0]!, adjustment }] }), []).ok).toBe(false);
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

describe('the question of an unclear diagnosis', () => {
  const symptom = { id: 'a', title: '암홀', summary: '요약', checkPoint: '확인', canModify: false };
  const read = (clarification: unknown) => {
    const reply = parseAnalysis(JSON.stringify({ conversationTitle: 't', heading: 'h', intro: 'i', evidence: [], symptoms: [{ ...symptom, clarification }] }), []);
    return reply.ok ? reply.value.symptoms[0] : reply.error;
  };

  it('offers two to four different answers', () => {
    expect(read({ question: '무엇을?', options: ['가', '나', '가', '다', '라', '마'] })).toEqual({ ...symptom, clarification: { question: '무엇을?', options: ['가', '나', '다', '라'] } });
  });

  it.each([[null], [undefined], [{ question: '무엇을?', options: ['가'] }]])('is left out for %j, because the diagnosis itself is still useful', (clarification) => {
    expect(read(clarification)).toEqual(symptom);
  });
});

describe('armhole and width proposals', () => {
  const copy = { title: 't', guide: 'g', description: ['d'], appliedSummary: 'a', reason: 'r' };
  const reply = (adjustment: object) => parseAdvice(JSON.stringify({ summary: 's', proposals: [{ adjustment, ...copy }], evidence: [] }), []);
  const width = { kind: 'change-width', part: 'body', basis: 'girth', mm: 40, pieces: [{ pieceName: 'Body_Front', copies: 2 }] };

  it.each([{ kind: 'change-armhole', basis: 'depth', mm: -10 }, width])('accepts $kind', (adjustment) => {
    expect(reply(adjustment)).toMatchObject({ ok: true, value: { proposals: [{ adjustment }] } });
  });

  it.each([
    { kind: 'change-armhole', basis: 'depth', mm: 0 }, { kind: 'change-armhole', mm: 5 },
    { ...width, pieces: [] }, { ...width, pieces: [...width.pieces, ...width.pieces] }, { ...width, pieces: [{ pieceName: 'Body_Front', copies: 0.5 }] },
  ])('refuses an incomplete change %#', (adjustment) => { expect(reply(adjustment).ok).toBe(false); });
});

it('discards invented evidence when there were no attachments, keeping the valid reply', () => {
  const evidence = [{ attachmentId: 'imaginary', note: '사진이 있습니다.' }];
  expect(parseAnalysis(json({ ...analysisReply, evidence }), [])).toEqual({ ok: true, value: analysisReply });
  expect(parseAdvice(json({ ...adviceReply, evidence }), [])).toEqual({ ok: true, value: adviceReply });
  expect(parseAdvice(json({ ...adviceReply, evidence }), ['real']).ok).toBe(false);
});

describe('fit and compound proposals', () => {
  const proposal = { ...adviceReply.proposals[0]! };
  const read = (adjustment: object) => parseAdvice(json({ ...adviceReply, proposals: [{ ...proposal, adjustment }] }), []);
  const slope = { kind: 'change-shoulder-slope', mm: -4, pieceNames: ['FRONT'] };
  const shift = { kind: 'shift-shoulder-seam', mm: 5, pieceNames: ['FRONT', 'BACK'] };
  const balance = { kind: 'change-body-balance', mm: 7, pieceNames: ['BACK'] };
  const cap = { kind: 'change-sleeve-cap', mm: -3, pieceNames: ['SLEEVE'] };

  it.each([slope, shift, balance, cap, { kind: 'compound', steps: [slope, shift, balance, cap] }])('accepts $kind', (adjustment) => {
    expect(read(adjustment)).toMatchObject({ ok: true, value: { proposals: [{ adjustment }] } });
  });

  it.each([
    { ...slope, mm: 0 }, { ...slope, pieceNames: [] }, { ...slope, pieceNames: ['FRONT', 'FRONT'] },
    { ...shift, pieceNames: ['FRONT'] }, { ...shift, pieceNames: ['FRONT', 'BACK', 'SIDE'] },
    { ...balance, pieceNames: [''] }, { ...cap, mm: '3' },
    { kind: 'compound', steps: [slope] }, { kind: 'compound', steps: [slope, shift, balance, cap, slope] },
    { kind: 'compound', steps: [slope, { kind: 'compound', steps: [balance, cap] }] },
    { kind: 'compound', steps: [slope, { ...cap, mm: 0 }] },
  ])('rejects an invalid change %#', (adjustment) => {
    expect(read(adjustment).ok).toBe(false);
  });
});
