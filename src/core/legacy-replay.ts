import type { Adjustment, PatternSession } from '../shared/pattern';
import { ok } from '../shared/result';
import { open } from './legacy-v1/open';
import { preview } from './legacy-v1/solutions';
import { preview as previewNow } from './solutions';

/** Version 2 differs from today only by the rules in `rules.ts`. */
function replaySecond(before: PatternSession, adjustment: Adjustment) {
  // With its own baseline, the marked copy of the drawing does not become the one that later changes are compared with.
  const result = previewNow({ ...before, baseline: before.baseline ?? { original: before, shoulder: before }, calculation: 2 }, adjustment);
  if (!result.ok) return result;
  const { calculation: _, ...after } = result.value.after;
  return ok({ ...result.value, before, after });
}

/** Without a version, replays the calculation that was shipped before seam and sleeve-width checks changed. */
export function replayLegacy(before: PatternSession, adjustment: Adjustment, version?: 2) {
  if (version === 2) return replaySecond(before, adjustment);
  const opened = open(before.source, before.options);
  if (!opened.ok) return opened;
  const result = preview(opened.value, adjustment);
  if (!result.ok) return result;
  const after = result.value.after;
  return ok({ ...result.value, before, after: {
    ...after, pattern: { ...after.pattern, placements: before.pattern.placements },
    baseline: before.baseline ?? { original: before, shoulder: before },
  }, warnings: [...result.value.warnings, '이 수정은 이전 계산 방식으로 복원했습니다. 재단 전에 현재 봉제선 길이와 이음각, 꺾임을 확인해 주세요.'] });
}
