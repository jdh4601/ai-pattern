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
  expect(toSolutionCards(engineRefusing(), session, advise())).toEqual({ cards: [], rejected: 0, refusal: '' });
});

test('keeps the order of the proposals and counts those that break the outline', () => {
  const { cards, rejected } = toSolutionCards(engineRefusing('narrow-neck'), session, advise(...ALL));
  expect(cards.map(({ title }) => title)).toEqual(['raise-front-neck', 'match-collar']);
  expect(rejected).toBe(1);
});

test('counts every proposal when none fits', () => {
  const engine = engineRefusing('raise-front-neck', 'narrow-neck', 'match-collar');
  expect(toSolutionCards(engine, session, advise(...ALL))).toEqual({ cards: [], rejected: 3, refusal: '조정량을 줄여 주세요.' });
});

test.each([['', null], ['  \n', null], ['넓습니다.', '넓습니다.']])('turns the reason %j into %j', (reason, expected) => {
  expect(toSolutionCards(engineRefusing(), session, advise(proposal({ kind: 'match-collar' }, reason))).cards[0]?.reason).toBe(expected);
});
