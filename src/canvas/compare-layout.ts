import { formatCm, formatNeckCollarDifference } from '../shared/measure';
import type { LengthComparison, Measurements, PatternPiece, Point, Rect, SeamKind, SolutionPreview } from '../shared/pattern';
import type { SolutionCard } from '../shared/ui';
import { computePieceDiff, diffPolyline, type PieceDiff } from './preview-diff';

interface Entry { card: SolutionCard; index: number }
interface Group { title: string; entries: readonly Entry[] }

/** Keep the target, operation, and order of bundled adjustments; ignore the magnitude of each adjustment. */
function methodKey(adjustment: SolutionPreview['adjustment']): string {
  return JSON.stringify(adjustment, (key, value: unknown) => {
    if (key === 'mm' && typeof value === 'number') return Math.sign(value);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
    }
    return value;
  });
}

export function compareGroups(cards: readonly SolutionCard[]): readonly Group[] {
  const groups = new Map<string, Entry[]>();
  cards.forEach((card, index) => {
    const key = methodKey(card.preview.adjustment);
    const entry = { card, index };
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  });
  return [...groups.values()].map(entries => {
    const title = entries[0]!.card.title;
    const method = title.replace(/[+−-]?\d+(?:\.\d+)?\s*(?:mm|cm|㎜|㎝)(?=\s|[가-힣]|$)/gi, '').replace(/\s+/g, ' ').trim();
    return { entries, title: entries.length === 1 ? title : `${method || title} · ${entries.length}개 조정량` };
  });
}

interface ComparedRow { label: string; before: string; after: string }
const compared = (label: string, values: LengthComparison): ComparedRow => ({ label, before: formatCm(values.before), after: formatCm(values.after) });

const dimensions: readonly (readonly [keyof Measurements, string])[] = [
  ['neckTotal', '목둘레 전체'], ['collarLength', '카라 길이'], ['frontNeckDepth', '앞목 깊이'],
  ['frontNeckWidth', '앞목너비 (반쪽)'], ['backNeckWidth', '뒤목너비 (반쪽)'],
  ['frontShoulder', '앞어깨선'], ['backShoulder', '뒤어깨선'], ['armholeTotal', '암홀 전체'],
  ['frontNeckHalf', '앞목둘레 (반쪽)'], ['backNeckHalf', '뒤목둘레 (반쪽)'],
];

function neckRows(before: Measurements | null, after: Measurements | null): ComparedRow[] {
  if (!before || !after) return [];
  return [{ label: '목둘레와 카라의 차이', before: formatNeckCollarDifference(before), after: formatNeckCollarDifference(after) },
    ...dimensions.map(([key, label]) => compared(label, { before: before[key], after: after[key] }))];
}

function armholeRows(armhole: NonNullable<SolutionPreview['armhole']>): ComparedRow[] {
  const rows = [compared('암홀 전체', armhole.girth)];
  if (armhole.sleeveCap) {
    const { sleeveCap, girth } = armhole;
    rows.push(compared('소매산 전체', sleeveCap), compared('이세 분량', {
      before: sleeveCap.before - girth.before, after: sleeveCap.after - girth.after,
    }));
  }
  for (const piece of armhole.pieces) {
    if (piece.depth) rows.push(compared(`${piece.name} 암홀 깊이`, piece.depth));
    rows.push(compared(`${piece.name} 암홀 길이`, piece.curve));
    rows.push(...piece.sideSeams.map((seam, index) => compared(`${piece.name} 옆선 ${index + 1}`, seam)));
  }
  return rows;
}

const seamLabels: Record<SeamKind, string> = {
  side: '옆선', shoulder: '어깨선', 'armhole-cap': '암홀과 소매산', 'neck-collar': '목둘레와 카라',
  underarm: '소매 밑선', inseam: '인심', outseam: '아웃심',
};

function seamRows(seams: NonNullable<SolutionPreview['seams']>): ComparedRow[] {
  return seams.flatMap(({ pair, before, after }) => {
    const names = (side: typeof pair.a) => [...new Set(side.map(part => part.pieceName))].join('·');
    const a = names(pair.a), b = names(pair.b);
    const label = seamLabels[pair.kind];
    return [compared(`${label} (${a})`, { before: before.a, after: after.a }),
      compared(`${label} (${b})`, { before: before.b, after: after.b }),
      compared(`${label} 차이 (${a} / ${b})`, { before: before.difference, after: after.difference })];
  });
}

/** Prefer whole-garment and operation-specific dimensions over subsidiary values. */
export function compareMeasurements(preview: SolutionPreview): readonly ComparedRow[] {
  const rows = preview.pieceLengths.map(length => compared(`${length.name} 기장`, length));
  if (preview.width) {
    if (preview.width.girth) rows.push(compared('전체 둘레', preview.width.girth));
    rows.push(...preview.width.pieces.map(piece => compared(`${piece.name} ${piece.part === 'sleeve' ? '소매통' : '품'} 너비`, piece)));
  }
  if (preview.armhole) rows.push(...armholeRows(preview.armhole));
  rows.push(...neckRows(preview.measurementsBefore, preview.measurementsAfter));
  if (preview.seams) rows.push(...seamRows(preview.seams));
  const seen = new Set<string>();
  return rows.filter(row => {
    if (row.before === row.after || seen.has(row.label)) return false;
    seen.add(row.label);
    return true;
  });
}

export interface ComparePiece { before?: PatternPiece; after: PatternPiece; diff: PieceDiff }

function piecesOf(preview: SolutionPreview): readonly ComparePiece[] {
  const base = new Map(preview.before.pattern.pieces.map(piece => [piece.id, piece]));
  return preview.after.pattern.pieces.flatMap(after => {
    const before = base.get(after.id);
    if (before === after) return [];
    const diff = computePieceDiff(before, after);
    return diff ? [{ before, after, diff }] : [];
  });
}

function changedPoints({ diff, after }: ComparePiece): readonly Point[] {
  const removedOutline = diff.diffFill ? diffPolyline(diff.diffFill.after, diff.diffFill.before, true, true) : [];
  const points = [...diff.outlinePaths, ...removedOutline, ...diff.internalPaths, ...diff.seamPaths].flat();
  points.push(...(diff.grainline ?? []), ...diff.notches.map(mark => mark.point));
  return points.length ? points : after.outline;
}

function windowOf(points: readonly Point[]): Rect {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x); minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y);
  }
  if (!Number.isFinite(minX)) return { x: -50, y: -50, width: 100, height: 100 };
  const size = Math.max(60, maxX - minX, maxY - minY) * 1.25;
  return { x: (minX + maxX - size) / 2, y: (minY + maxY - size) / 2, width: size, height: size };
}

/** A piece's window is the union of its changed areas across every solution, in its original local coordinates. */
export function compareDrawings(cards: readonly SolutionCard[]) {
  const drawings = cards.map(card => piecesOf(card.preview));
  const pointsByPiece = new Map<string, Point[]>();
  for (const drawing of drawings) {
    for (const piece of drawing) {
      const id = piece.diff.pieceId;
      const points = pointsByPiece.get(id) ?? [];
      for (const point of changedPoints(piece)) points.push(point);
      pointsByPiece.set(id, points);
    }
  }
  return { drawings, windows: new Map([...pointsByPiece].map(([id, points]) => [id, windowOf(points)])) };
}
