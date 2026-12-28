import { describeMeasurements } from '../src/ai/prompt';
import { patternEngine } from '../src/core';
import type { OpenOptions, PatternSession } from '../src/shared/pattern';
import { err, ok } from '../src/shared/result';
import type { Result } from '../src/shared/result';

interface Opened { session: PatternSession; assumptions: readonly string[] }

/** Fills in what the file leaves open, so that at least its pieces can be listed. */
const openWithAssumptions = (source: string, options: OpenOptions = {}, assumptions: readonly string[] = []): Result<Opened, string> => {
  const result = patternEngine.open(source, options);
  if (result.ok) return ok({ session: result.value, assumptions });
  const { code, message, sizes } = result.error;
  if (code === 'unknown-units' && options.units === undefined) {
    return openWithAssumptions(source, { ...options, units: 'mm' }, [...assumptions, '파일에 길이 단위가 없습니다.']);
  }
  const [size] = sizes ?? [];
  if (code === 'size-required' && options.size === undefined && size !== undefined) {
    return openWithAssumptions(source, { ...options, size }, [...assumptions, '파일에 기준 사이즈가 없습니다.']);
  }
  return err(message);
};

/** The text that is sent to the AI in place of a DXF attachment. The error is Korean copy. */
export const summarizeDxf = (source: string): Result<string, string> => {
  const opened = openWithAssumptions(source);
  if (!opened.ok) return opened;
  const { session: { pattern, measurements }, assumptions } = opened.value;
  const reason = assumptions.length > 0 ? assumptions.join(' ') : measurements.ok ? null : measurements.error.message;
  return ok(JSON.stringify({
    스타일: pattern.styleName,
    ...(assumptions.length === 0 ? { 사이즈: pattern.size } : {}),
    '파일에 있는 사이즈': pattern.sizes,
    조각: pattern.pieces.map(({ name }) => name),
    치수: measurements.ok && reason === null ? describeMeasurements(measurements.value) : `치수를 구하지 못했습니다. ${reason}`,
  }, null, 1));
};
