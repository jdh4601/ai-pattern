import type { Pattern, PatternPiece } from '../shared/pattern';
import type { DxfDocument } from './dxf/document';
import { blockFor, distance } from './geometry';
import { crossingOf } from './outline';
import { readSeams, type SeamLine } from './seams/shape';

function placeOf(piece: PatternPiece, start: number, end: number): string {
  const shape = readSeams(piece);
  if (!shape) return '';
  const places: readonly (readonly [string, readonly SeamLine[]])[] = [
    [shape.part === 'sleeve' ? '소매 옆선' : '옆선', shape.sides], ['어깨선', shape.shoulders], ['암홀', shape.armholes],
    ['목선', shape.neck ? [shape.neck] : []], ['소매산', shape.cap ? [shape.cap] : []],
  ];
  const points = piece.outline.slice(start + 1, end + 1);
  return places.find(([, lines]) => lines.some((line) => points.every((point) => line.points.includes(point))))?.[0] ?? '';
}

/** Why the lines of this piece cannot be changed safely, or null. Has the same limits as `safePiece`. */
export function unsafeReason(doc: DxfDocument, pattern: Pattern, piece: PatternPiece): string | null {
  const block = blockFor(doc, pattern, piece.id);
  if (!block) return `‘${piece.name}’ 조각을 도면에서 찾을 수 없습니다.`;
  if (block.paths.some(({ layer }) => layer === 14)) return `‘${piece.name}’ 조각은 완성선이 따로 있어 시접을 유지하며 고칠 수 없습니다.`;
  const crossing = crossingOf(piece.outline);
  if (!crossing) return null;
  const cleanUp = '원본 CAD에서 이 부분을 정리한 뒤 다시 열어 주세요.';
  if (crossing === 'open') return `‘${piece.name}’ 조각은 외곽선이 닫혀 있지 않아 수정할 수 없습니다. ${cleanUp}`;
  const [i, j] = crossing, sizeOf = (at: number) => `${distance(piece.outline[at]!, piece.outline[at + 1]!).toFixed(1)}mm`;
  const isJoined = j - i <= 2, place = isJoined ? placeOf(piece, i, j) : '';
  const lines = isJoined ? `이어진 선 ${Array.from({ length: j - i + 1 }, (_, k) => sizeOf(i + k)).join(', ')}` : `떨어진 두 선 ${sizeOf(i)}, ${sizeOf(j)}`;
  return `‘${piece.name}’ 조각은 외곽선의 ${place ? `${place}에서 ` : ''}${lines}가 서로 겹치거나 되돌아가 수정할 수 없습니다. ${cleanUp}`;
}
