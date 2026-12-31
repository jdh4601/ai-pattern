import type { OpenOptions, PatternError, PatternSession } from '../shared/pattern';
import { ok, type Result } from '../shared/result';
import { parseDxf } from './dxf/document';
import { seamsFor } from './other-sizes';
import { readPattern } from './pattern';
import { measureGarment } from './neck';

export function open(source: string, options: OpenOptions = {}): Result<PatternSession, PatternError> {
  const doc = parseDxf(source);
  if (!doc.ok) return doc;
  const result = readPattern(doc.value, options);
  if (!result.ok) return result;
  const pattern = result.value;
  const read = options.seamPairs ? { ...options, seamPairs: seamsFor(pattern, doc.value, options.seamPairs) } : options;
  return ok({ source, options: read, pattern, measurements: measureGarment(pattern, doc.value) });
}
