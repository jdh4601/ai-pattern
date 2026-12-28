import type { SolutionAdvice } from '../shared/ai';
import type { PatternEngine, PatternSession } from '../shared/pattern';
import type { SolutionCard } from '../shared/ui';

/** Every number on a card comes from the engine. Proposals that break the outline are dropped and counted. */
export function toSolutionCards(
  engine: Pick<PatternEngine, 'preview'>, session: PatternSession, advice: SolutionAdvice,
): { cards: readonly SolutionCard[]; rejected: number } {
  const cards = advice.proposals.flatMap(({ adjustment, reason }): SolutionCard[] => {
    const preview = engine.preview(session, adjustment);
    return preview.ok ? [{ preview: preview.value, reason: reason.trim() || null }] : [];
  });
  return { cards, rejected: advice.proposals.length - cards.length };
}
