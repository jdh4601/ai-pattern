import { formatNeckCollarDifference } from '../shared/measure';
import type {
  Adjustment, EdgeRef, Measurements, Pattern, PatternError, PatternSession, SolutionPreview,
} from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import { parseDxf, serializeDxf, type DxfDocument } from './dxf/document';
import { distance, last, length } from './geometry';
import { garmentOf, measureGarment, type Garment } from './neck';
import { readPattern } from './pattern';
import { resizeCollar, shiftNeck } from './transform';
import { near, outlineError } from './validation';

const invalid = err({ code: 'invalid-geometry',
  message: '수정 후 외곽선이 뒤집히거나 끊어지거나 유지해야 할 치수가 바뀝니다.' } as const);

function adjusted(doc: DxfDocument, session: PatternSession, g: Garment,
  a: Adjustment, m: Measurements): Result<DxfDocument, PatternError> {
  if (a.kind === 'match-collar') return ok(resizeCollar(doc, session.pattern, g, m.neckTotal));
  if (a.kind === 'narrow-neck') {
    if (a.mm >= Math.min(g.front.width, g.back.width)) return invalid;
    const front = shiftNeck(doc, session.pattern, g.front, a.mm, false);
    return ok(shiftNeck(front, session.pattern, g.back, a.mm, false));
  }
  if (a.mm >= g.front.depth) return invalid;
  const raised = shiftNeck(doc, session.pattern, g.front, a.mm, true);
  const pattern = readPattern(raised, session.options);
  if (!pattern.ok) return pattern;
  const measured = measureGarment(pattern.value, raised);
  if (!measured.ok) return invalid;
  const target = m.collarLength + measured.value.neckTotal - m.neckTotal;
  return target > 0 ? ok(resizeCollar(raised, session.pattern, g, target)) : invalid;
}

function preserved(a: Adjustment, before: Measurements, after: Measurements, g: Garment, next: Garment) {
  for (const side of ['front', 'back'] as const) {
    if (!near(length(g[side].armhole), length(next[side].armhole)) ||
      distance(last(g[side].shoulder), last(next[side].shoulder)) > 0.1) return false;
    const reduction = a.kind === 'narrow-neck' ? a.mm : 0;
    if (!near(next[side].width, g[side].width - reduction)) return false;
  }
  if (a.kind === 'narrow-neck') return near(before.collarLength, after.collarLength);
  if (!near(before.frontShoulder, after.frontShoulder) ||
      !near(before.backShoulder, after.backShoulder)) return false;
  if (a.kind === 'match-collar') {
    return near(before.neckTotal, after.neckTotal) && near(after.neckTotal, after.collarLength);
  }
  return near(after.frontNeckDepth, before.frontNeckDepth - a.mm) &&
    near(before.neckTotal - before.collarLength, after.neckTotal - after.collarLength);
}

export function mismatchWarning(before: Measurements, after: Measurements): string | null {
  const beforeGap = Math.abs(before.neckTotal - before.collarLength);
  const afterGap = Math.abs(after.neckTotal - after.collarLength);
  if (afterGap <= beforeGap + 0.1 + 1e-9) return null;
  const beforeText = `${formatNeckCollarDifference(before)}cm`;
  const afterText = `${formatNeckCollarDifference(after)}cm`;
  if (beforeText === afterText) return null;
  const hasExcess = after.collarLength > after.neckTotal;
  const hadExcess = before.collarLength > before.neckTotal;
  const direction = `${hasExcess === hadExcess ? '더 ' : ''}${hasExcess ? '남게' : '모자라게'} 됩니다`;
  return `수정 후 카라가 목둘레보다 ${direction} (목둘레-카라 차이: ${beforeText} → ${afterText}).`;
}

export function changes(before: Pattern, after: Pattern): EdgeRef[] {
  const afterById = new Map(after.pieces.map((piece) => [piece.id, piece]));
  return before.pieces.flatMap((piece) => {
    const afterPiece = afterById.get(piece.id);
    return piece.edges.flatMap((edge) => {
      const other = afterPiece?.edges.find((e) => e.id === edge.id);
      if (other && edge.points.length === other.points.length &&
        edge.points.every((p, j) => distance(p, other.points[j]!) < 1e-6)) return [];
      return [{ pieceId: piece.id, edgeId: edge.id }];
    });
  });
}

function notchesMoved(before: Pattern, after: Pattern): boolean {
  const afterById = new Map(after.pieces.map((piece) => [piece.id, piece]));
  return before.pieces.some((piece) => {
    const afterPiece = afterById.get(piece.id);
    if (!afterPiece) return piece.notches.length > 0;
    if (piece.notches.length !== afterPiece.notches.length) return true;
    return piece.notches.some((p, j) => distance(p, afterPiece.notches[j]!) > 1e-6);
  });
}

function notes(
  a: Adjustment, before: Pattern, after: Pattern,
  measurementsBefore: Measurements, measurementsAfter: Measurements,
) {
  const warnings = ['수정한 선의 시접을 확인해 주세요.'];
  if (a.kind === 'raise-front-neck') {
    warnings.push('앞트임이 있는 디자인이라면 트임 길이와 위치를 확인해 주세요.');
  }
  const mismatch = mismatchWarning(measurementsBefore, measurementsAfter);
  if (mismatch) warnings.push(mismatch);
  if (notchesMoved(before, after)) {
    warnings.push('함께 이동한 노치의 위치를 확인해 주세요.');
  }
  return warnings;
}

export function preview(before: PatternSession, adjustment: Adjustment): Result<SolutionPreview, PatternError> {
  if (!adjustment || (adjustment.kind !== 'match-collar' &&
    ((adjustment.kind !== 'raise-front-neck' && adjustment.kind !== 'narrow-neck') ||
     !Number.isFinite(adjustment.mm) || adjustment.mm <= 0))) {
    return err({ code: 'invalid-adjustment', message: '수정 종류와 조정량을 확인해 주세요.' });
  }
  if (!before.measurements.ok) return before.measurements;
  const measurementsBefore = before.measurements.value;
  const doc = parseDxf(before.source);
  if (!doc.ok) return doc;
  const garment = garmentOf(before.pattern, doc.value);
  if (!garment.ok) return garment;
  const beforeError = outlineError(doc.value, before.pattern);
  if (beforeError) return err({ code: 'invalid-geometry', message: beforeError });
  const result = adjusted(doc.value, before, garment.value, adjustment, measurementsBefore);
  if (!result.ok) return result;
  const pattern = readPattern(result.value, before.options);
  if (!pattern.ok) return pattern;
  const afterError = outlineError(result.value, pattern.value);
  if (afterError) return err({ code: 'invalid-geometry', message: afterError });
  const next = garmentOf(pattern.value, result.value);
  const measurements = measureGarment(pattern.value, result.value);
  if (!next.ok || !measurements.ok ||
      !preserved(adjustment, measurementsBefore, measurements.value, garment.value, next.value)) return invalid;
  // Keep unchanged hems and the collar centre fixed when overlaying the two versions.
  const after = {
    source: serializeDxf(result.value), options: before.options, measurements,
    pattern: { ...pattern.value, placements: before.pattern.placements },
  };
  return ok({
    adjustment, before, after, measurementsBefore, measurementsAfter: measurements.value,
    changedEdges: changes(before.pattern, after.pattern),
    warnings: notes(adjustment, before.pattern, after.pattern, measurementsBefore, measurements.value),
  });
}
