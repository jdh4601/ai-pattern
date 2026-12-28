import type { Pattern, Point } from '../shared/pattern';
import { movePoints, type DxfDocument } from './dxf/document';
import {
  add, blockFor, cross, distance, dot, factorFor, joinTolerance, last, length, notchLayers, scale, span, sub, unit,
} from './geometry';
import type { Body, Garment } from './neck';
import { segmentIndex } from './segments';

type Shift = (point: Point, layer: number) => Point;
const editable = new Set([1, 84, 2, 3, ...notchLayers, 6, 8, 85]);

export function transform(doc: DxfDocument, id: string, pattern: Pattern, shift: Shift) {
  const factor = factorFor(pattern.units);
  const block = blockFor(doc, pattern, id)!;
  return movePoints(doc, block, (p, path) => {
    if (!editable.has(path.layer)) return p;
    return scale(shift(scale(p, factor), path.layer), 1 / factor);
  }, pattern.units === 'inch' ? 5 : 4);
}

// Project onto the measured curve so points shared by sparse and dense copies
// receive the same displacement, independent of their vertex indices.
function neckProjection(neck: readonly Point[]) {
  const search = segmentIndex(neck);
  const offsets = [0];
  for (let i = 1; i < neck.length; i++) {
    offsets.push(last(offsets) + distance(neck[i - 1]!, neck[i]!));
  }
  return (p: Point, radius: number) => {
    const total = last(offsets);
    if (total <= 0) return null;
    let along = 0, best = Infinity;
    search(p, p, radius, i => {
      const a = neck[i]!, b = neck[i + 1]!;
      const segment = sub(b, a);
      const lenSq = dot(segment, segment);
      const t = lenSq > 0 ? Math.min(1, Math.max(0, dot(sub(p, a), segment) / lenSq)) : 0;
      const gap = distance(p, add(a, scale(segment, t)));
      if (gap < best) {
        along = offsets[i]! + t * distance(a, b);
        best = gap;
      }
      return best === 0;
    });
    return best <= radius ? along / total : null;
  };
}

export function shiftNeck(doc: DxfDocument, pattern: Pattern, body: Body, mm: number, raise: boolean) {
  const { neck, shoulder, up } = body;
  const project = neckProjection(neck);
  const inward = scale(span(shoulder), -1);
  const delta = raise ? scale(up, mm) : scale(inward, mm / Math.abs(cross(up, inward)));
  return transform(doc, body.piece.id, pattern, (point, layer) => {
    const fraction = project(point, layer === 1 ? joinTolerance : 2 + 1e-9);
    if (fraction === null) return point;
    const t = raise ? 1 - fraction : fraction;
    return add(point, scale(delta, t * t * (3 - 2 * t)));
  });
}

export function resizeCollar(doc: DxfDocument, pattern: Pattern, garment: Garment, target: number) {
  const { attach, collar, collarFold } = garment;
  const axis = unit(span(attach));
  const center = collarFold ?? scale(add(attach[0]!, last(attach)), 0.5);
  const change = target / ((collarFold ? 2 : 1) * length(attach)) - 1;
  return transform(doc, collar.id, pattern, (p, layer) => {
    const projection = dot(sub(p, center), axis);
    if (collarFold && (layer === 6 || Math.abs(projection) <= 0.01)) return p;
    return add(p, scale(axis, change * projection));
  });
}
