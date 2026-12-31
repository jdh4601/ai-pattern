import type { SolutionAdvice } from '../shared/ai';
import type { PatternEngine, PatternSession } from '../shared/pattern';
import type { SolutionCard } from '../shared/ui';

/** Every number in the table comes from the engine. Proposals that break the outline are dropped and counted. `refusal` tells why the first one was. */
export function toSolutionCards(
  engine: Pick<PatternEngine, 'preview'>, session: PatternSession, advice: SolutionAdvice,
): { cards: readonly SolutionCard[]; rejected: number; refusal: string; skipped: readonly { title: string; reason: string }[] } {
  const previews = advice.proposals.map(({ adjustment }) => engine.preview(session, adjustment));
  const cards = advice.proposals.flatMap(({ title, guide, description, appliedSummary, reason }, i): SolutionCard[] => {
    const preview = previews[i];
    if (!preview?.ok) return [];
    return [{
      preview: preview.value,
      title,
      guide,
      description,
      appliedSummary,
      reason: reason.trim() || null,
    }];
  });
  const skipped = advice.proposals.flatMap(({ title }, i) => {
    const preview = previews[i];
    return preview && !preview.ok ? [{ title, reason: preview.error.message }] : [];
  });
  return { cards, skipped, rejected: advice.proposals.length - cards.length, refusal: previews.flatMap((preview) => (preview.ok ? [] : [preview.error.message]))[0] ?? '' };
}
