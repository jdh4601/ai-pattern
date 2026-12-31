import type { Adjustment, PatternSession } from '../shared/pattern';
import { ok } from '../shared/result';
import { open } from './legacy-v1/open';
import { preview } from './legacy-v1/solutions';

/** Replay the calculation that was shipped before seam and sleeve-width checks changed. */
export function replayLegacy(before: PatternSession, adjustment: Adjustment) {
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
