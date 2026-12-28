import type { Adjustment, Measurements, PatternEngine, PatternError, PatternSession, SolutionPreview } from '../shared/pattern';
import { ok, type Result } from '../shared/result';
import { patternEngine } from './index';

export interface MeasuredPreview extends SolutionPreview { measurementsBefore: Measurements; measurementsAfter: Measurements }
interface NeckEngine extends Omit<PatternEngine, 'preview'> {
  preview(session: PatternSession, adjustment: Adjustment): Result<MeasuredPreview, PatternError>;
}

/** The engine for tests of neck changes, which always have measurements. */
export const neckEngine: NeckEngine = {
  ...patternEngine,
  preview: (session, adjustment) => {
    const result = patternEngine.preview(session, adjustment);
    if (!result.ok) return result;
    const { measurementsBefore, measurementsAfter } = result.value;
    if (!measurementsBefore || !measurementsAfter) throw new Error('A neck change must have measurements');
    return ok({ ...result.value, measurementsBefore, measurementsAfter });
  },
};
