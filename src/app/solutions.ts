import type { SolutionAdvice } from '../shared/ai';
import type { PatternEngine, PatternSession } from '../shared/pattern';
import type { SolutionCard } from '../shared/ui';

/** Every number in the table comes from the engine. Proposals that break the outline are dropped and counted. */
export function toSolutionCards(
  engine: Pick<PatternEngine, 'preview'>, session: PatternSession, advice: SolutionAdvice,
): { cards: readonly SolutionCard[]; rejected: number } {
  const cards = advice.proposals.flatMap(({ adjustment, title, guide, description, appliedSummary, reason }): SolutionCard[] => {
    const preview = engine.preview(session, adjustment);
    if (!preview.ok) return [];
    return [{
      preview: preview.value,
      title,
      guide,
      description,
      appliedSummary,
      reason: reason.trim() || null,
    }];
  });
  return { cards, rejected: advice.proposals.length - cards.length };
}
