import { formatCm, formatNeckCollarDifference } from '../shared/measure';
import type { LengthComparison, Measurements, PatternPiece, Point, Rect, SeamKind, SolutionPreview } from '../shared/pattern';
import type { SolutionCard } from '../shared/ui';
import { computePieceDiff, diffPolyline, type PieceDiff } from './preview-diff';
import { IDENTITY_MATRIX, applyPlacement, piecePlacementMap, type Matrix } from './viewport';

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

export interface ComparedRow { label: string; before: string; after: string; change?: string }
/** `mm` is the unrounded change, kept to tell apart values that are shown with the same text. */
type MeasuredRow = ComparedRow & { mm: number };
const compared = (label: string, values: LengthComparison): MeasuredRow =>
  ({ label, before: formatCm(values.before), after: formatCm(values.after), mm: values.after - values.before });

const dimensions: readonly (readonly [keyof Measurements, string])[] = [
  ['neckTotal', '목둘레 전체'], ['collarLength', '카라 길이'], ['frontNeckDepth', '앞목 깊이'],
  ['frontNeckWidth', '앞목너비 (반쪽)'], ['backNeckWidth', '뒤목너비 (반쪽)'],
  ['frontShoulder', '앞어깨선'], ['backShoulder', '뒤어깨선'], ['armholeTotal', '암홀 전체'],
  ['frontNeckHalf', '앞목둘레 (반쪽)'], ['backNeckHalf', '뒤목둘레 (반쪽)'],
];

function neckRows(before: Measurements | null, after: Measurements | null): MeasuredRow[] {
  if (!before || !after) return [];
  const difference = (m: Measurements) => m.neckTotal - m.collarLength;
  return [{ label: '목둘레와 카라의 차이', before: formatNeckCollarDifference(before), after: formatNeckCollarDifference(after),
    mm: difference(after) - difference(before) },
    ...dimensions.map(([key, label]) => compared(label, { before: before[key], after: after[key] }))];
}

function armholeRows(armhole: NonNullable<SolutionPreview['armhole']>): MeasuredRow[] {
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

function seamRows(seams: NonNullable<SolutionPreview['seams']>): MeasuredRow[] {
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
function measuredRows(preview: SolutionPreview): readonly MeasuredRow[] {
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

const shown = ({ label, before, after }: MeasuredRow): ComparedRow => ({ label, before, after });

export const compareMeasurements = (preview: SolutionPreview): readonly ComparedRow[] => measuredRows(preview).map(shown);

/** Changes closer than this are the same value. */
const SAME_MM = 0.05;
const signedMm = (mm: number): string => `${mm < 0 ? '−' : '+'}${Math.abs(mm).toFixed(1)}mm`;

/** The rows of the cards of one group. A label whose rounded values hide a difference also states each change. */
export function compareGroupRows(cards: readonly SolutionCard[]): readonly (readonly ComparedRow[])[] {
  const rows = cards.map(card => measuredRows(card.preview));
  const all = rows.flat();
  const hidden = new Set(all.filter(row => all.some(other => other.label === row.label && other.before === row.before
    && other.after === row.after && Math.abs(other.mm - row.mm) > SAME_MM)).map(row => row.label));
  return rows.map(list => list.map(row => (hidden.has(row.label) ? { ...shown(row), change: signedMm(row.mm) } : shown(row))));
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

/** How much of its card a drawing takes. */
export type PieceSize = 'full' | 'half' | 'third';

function boundsOf(points: readonly Point[]): Rect | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x); minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y);
  }
  return Number.isFinite(minX) ? { x: minX, y: minY, width: maxX - minX, height: maxY - minY } : null;
}

/** A drawing on its own row may be wide, so that a flat piece such as a collar fills it. */
function windowOf(points: readonly Point[], size: PieceSize): Rect {
  const bounds = boundsOf(points);
  if (!bounds) return { x: -50, y: -50, width: 100, height: 100 };
  const aspect = size === 'full' ? Math.min(3, Math.max(1.5, bounds.width / Math.max(1, bounds.height))) : 1;
  const height = Math.max(60, bounds.height, bounds.width / aspect) * 1.25;
  const width = height * aspect;
  return { x: bounds.x + (bounds.width - width) / 2, y: bounds.y + (bounds.height - height) / 2, width, height };
}

const lengthOf = (line: readonly Point[]): number =>
  line.slice(1).reduce((sum, point, index) => sum + Math.hypot(point.x - line[index]!.x, point.y - line[index]!.y), 0);

const changeOf = ({ diff }: ComparePiece): number =>
  [...diff.outlinePaths, ...diff.internalPaths, ...diff.seamPaths].reduce((sum, line) => sum + lengthOf(line), 0);

/** One size per piece, taken from the fullest card that has it, so every card draws it at the same scale. */
function sizesOf(drawings: readonly (readonly ComparePiece[])[]): ReadonlyMap<string, PieceSize> {
  const counts = new Map<string, number>();
  const changes = new Map<string, number>();
  for (const drawing of drawings) {
    for (const piece of drawing) {
      const id = piece.diff.pieceId;
      counts.set(id, Math.max(counts.get(id) ?? 0, drawing.length));
      changes.set(id, (changes.get(id) ?? 0) + changeOf(piece));
    }
  }
  const crowded = [...counts].filter(([, count]) => count > 2).map(([id]) => id);
  const most = [...crowded].sort((a, b) => changes.get(b)! - changes.get(a)!)[0];
  return new Map([...counts].map(([id, count]) => [id, count === 1 || id === most ? 'full' : count === 2 ? 'half' : 'third']));
}

/**
 * How the drawing screen turns and flips each piece, without moving it on the sheet. Every card takes
 * it from the pattern before the change, so a piece faces the same way in all of them.
 */
function facingsOf(cards: readonly SolutionCard[]): ReadonlyMap<string, Matrix> {
  const facings = new Map<string, Matrix>();
  for (const { preview } of cards) {
    for (const [id, matrix] of [...piecePlacementMap(preview.before.pattern), ...piecePlacementMap(preview.after.pattern)]) {
      if (!facings.has(id)) facings.set(id, { ...matrix, e: 0, f: 0 });
    }
  }
  return facings;
}

/** A piece's window is the union of its changed areas across every solution, as the drawing screen shows them. */
export function compareDrawings(cards: readonly SolutionCard[]) {
  const drawings = cards.map(card => piecesOf(card.preview));
  const sizes = sizesOf(drawings);
  const facings = facingsOf(cards);
  const pointsByPiece = new Map<string, Point[]>();
  for (const drawing of drawings) {
    for (const piece of drawing) {
      const id = piece.diff.pieceId;
      const points = pointsByPiece.get(id) ?? [];
      const facing = facings.get(id) ?? IDENTITY_MATRIX;
      for (const point of changedPoints(piece)) points.push(applyPlacement(point, facing));
      pointsByPiece.set(id, points);
    }
  }
  const windows = new Map([...pointsByPiece].map(([id, points]) => [id, windowOf(points, sizes.get(id)!)]));
  return { drawings, sizes, windows, facings };
}
