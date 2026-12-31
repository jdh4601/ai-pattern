import { patternEngine } from '../core';
import { garment, unwrap } from '../core/sample';
import type { SolutionAdvice } from '../shared/ai';
import type { Adjustment, PatternSession, SolutionPreview } from '../shared/pattern';
import { err, ok } from '../shared/result';
import { toSolutionCards } from './solutions';

const session = {} as PatternSession;
const proposal = (adjustment: Adjustment, reason = '이유') =>
  ({ adjustment, title: adjustment.kind, guide: '안내', description: ['설명'], appliedSummary: '적용', reason });
const advise = (...proposals: SolutionAdvice['proposals']): SolutionAdvice => ({ summary: '', evidence: [], proposals });
const engineRefusing = (...kinds: readonly Adjustment['kind'][]) => ({
  preview: (_: PatternSession, adjustment: Adjustment) => kinds.includes(adjustment.kind)
    ? err({ code: 'invalid-geometry', message: '조정량을 줄여 주세요.' } as const) : ok({ adjustment } as SolutionPreview),
});
const ALL = [proposal({ kind: 'raise-front-neck', mm: 5 }), proposal({ kind: 'narrow-neck', mm: 5 }), proposal({ kind: 'match-collar' })];

test('no proposal gives no card and rejects nothing', () => {
  expect(toSolutionCards(engineRefusing(), session, advise())).toEqual({ cards: [], rejected: 0, refusal: '', skipped: [] });
});

test('keeps the order of the proposals and counts those that break the outline', () => {
  const { cards, rejected } = toSolutionCards(engineRefusing('narrow-neck'), session, advise(...ALL));
  expect(cards.map(({ title }) => title)).toEqual(['raise-front-neck', 'match-collar']);
  expect(rejected).toBe(1);
});

test('counts every proposal when none fits', () => {
  const engine = engineRefusing('raise-front-neck', 'narrow-neck', 'match-collar');
  const skipped = ALL.map(({ title }) => ({ title, reason: '조정량을 줄여 주세요.' }));
  expect(toSolutionCards(engine, session, advise(...ALL))).toEqual({ cards: [], rejected: 3, refusal: '조정량을 줄여 주세요.', skipped });
});

test.each([['', null], ['  \n', null], ['넓습니다.', '넓습니다.']])('turns the reason %j into %j', (reason, expected) => {
  expect(toSolutionCards(engineRefusing(), session, advise(proposal({ kind: 'match-collar' }, reason))).cards[0]?.reason).toBe(expected);
});

test('builds cards for 10 valid proposals and drops only those that fail geometry', () => {
  const ten = Array.from({ length: 10 }, (_, i) => proposal({ kind: 'raise-front-neck', mm: i + 1 }));
  const mixed = [...ten, proposal({ kind: 'narrow-neck', mm: 5 })];
  const { cards, rejected } = toSolutionCards(engineRefusing('narrow-neck'), session, advise(...mixed));
  expect(cards).toHaveLength(10);
  expect(rejected).toBe(1);
});

test('all 10 neck/collar proposals succeed on the demo garment pattern', () => {
  const demo = unwrap(patternEngine.open(garment()));
  const ten: Adjustment[] = [
    { kind: 'match-collar' },
    ...[2, 3, 4, 5, 6].map((mm) => ({ kind: 'raise-front-neck' as const, mm })),
    ...[2, 3, 4, 5].map((mm) => ({ kind: 'narrow-neck' as const, mm })),
  ];
  const { cards, rejected } = toSolutionCards(patternEngine, demo, advise(...ten.map((a) => proposal(a))));
  expect(rejected).toBe(0);
  expect(cards).toHaveLength(10);
});

test('each proposal that was left out is told with its reason', () => {
  const { skipped } = toSolutionCards(engineRefusing('narrow-neck'), session, advise(...ALL));
  expect(skipped).toEqual([{ title: expect.any(String), reason: expect.any(String) }]);
});
