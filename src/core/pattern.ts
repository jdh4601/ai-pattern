import type { Block, DxfDocument } from './dxf/document';
import type { OpenOptions, Pattern, PatternError, PatternPiece, PieceKind, PieceRole, PiecePlacement } from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import { contour, dot, factorFor, last, notchLayers, paths, splitEdges } from './geometry';
import { lengthProblem } from './hem';
import { recognize, upDirection } from './neck';
import { orient } from './orientation';
import { directionsFor, withCategory } from './other-sizes';
import { attachedPart, kindsOf } from './piece-kind';

const roleOf = (kind: PieceKind | null): PieceRole | null => kind === 'front' || kind === 'back' || kind === 'collar' ? kind : null;

function pieceRoles(blocks: Block[], kinds: readonly (PieceKind | null)[], options: OpenOptions) {
  const manual = blocks.map(b => options.pieceRoles?.[b.id]);
  const guess = blocks.map((_, i) => manual[i] ?? roleOf(kinds[i]!));
  const roles = guess.map((role, i) =>
    manual[i] ?? (guess.indexOf(role) === guess.lastIndexOf(role) ? role : null));
  const complete = roles.includes('front') && roles.includes('back') && roles.includes('collar');
  return roles.map(role => role ?? (complete ? 'other' : null));
}

function makePiece(block: Block, role: PieceRole | null, kind: PieceKind | null, factor: number): PatternPiece | null {
  const outline = contour(block, 1, factor);
  if (!outline) return null;
  const grain = paths(block, 7, factor)[0];
  const internal = paths(block, 8, factor);
  const seams = paths(block, 14, factor);
  // Show the cut contour, but only expose stitching lines for length selection.
  const closed = seams.length ? contour(block, 14, factor) : outline;
  const edges = closed ? splitEdges(closed) : seams.map((points, i) => ({
    points, id: 'seam-' + i, role: 'other' as const,
  }));
  return {
    id: block.id, name: block.name, role, kind, outline, edges,
    grainline: grain && grain.length >= 2 ? [grain[0]!, last(grain)] : null,
    internalLines: [...(internal.length ? internal : paths(block, 85, factor)), ...seams],
    notches: notchLayers.flatMap(layer => paths(block, layer, factor).flat()),
  };
}

function orientedBounds(piece: PatternPiece) {
  // upDirection points outwards from the collar attachment edge.
  const up = upDirection(piece);
  const right = piece.role === 'collar' ? up : { x: up.y, y: -up.x };
  const down = { x: right.y, y: -right.x };
  const xs = piece.outline.map(p => dot(p, right));
  const ys = piece.outline.map(p => dot(p, down));
  const left = Math.min(...xs), top = Math.min(...ys);
  return {
    piece, left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top,
    axes: { a: right.x, b: down.x, c: right.y, d: down.y },
  };
}

function place(pieces: PatternPiece[]): PiecePlacement[] {
  const rank = (piece: PatternPiece) => ({ front: 0, back: 1, collar: 2, other: 3 })[piece.role ?? 'other'];
  const boxes = [...pieces].sort((p, q) => rank(p) - rank(q)).map(orientedBounds);
  const back = boxes.find(box => box.piece.role === 'back');
  let right = 0;
  return boxes.map(({ piece, axes, left, top, width, height }, i) => {
    const previous = boxes[i - 1]?.piece.role;
    let gap = i === 0 ? 0 : 30;
    if (previous === 'front' && piece.role === 'back') gap = 53.4;
    if (previous === 'back' && piece.role === 'collar') gap = 58.3;
    // Keeps the small parts out of the opening view, which shows the front, back and collar.
    if (previous === 'collar') gap = 100;
    const x = right + gap;
    let y = 0;
    if (piece.role === 'front' && back) y = back.height - height;
    if (piece.role === 'collar') y = 58.3;
    right = x + width;
    return { pieceId: piece.id, matrix: { ...axes, e: x - left, f: y - top } };
  });
}

/** No garment has only pieces shorter than this, in millimetres. */
const SMALLEST_GARMENT = 150;

function longestSide({ outline }: PatternPiece): number {
  const xs = outline.map(({ x }) => x), ys = outline.map(({ y }) => y);
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

/** METRIC should mean millimetres, but some programs write centimetres under the same label. */
const unitsInDoubt = (longest: number) => err({ code: 'unknown-units',
  message: `밀리미터로 읽으면 가장 큰 조각의 길이가 ${longest.toFixed(0)}mm밖에 되지 않습니다. 파일의 실제 단위를 선택해 주세요. ` +
    `cm이면 ${(longest * factorFor('cm')).toFixed(0)}mm, 인치이면 ${(longest * factorFor('inch')).toFixed(0)}mm입니다.` } as const);

const OPEN_OUTLINE = '외곽선이 끊어져 있거나 닫혀 있지 않아 도면에 표시하지 않았습니다. 원본 CAD에서 외곽선을 이어 주세요.';
const REPEATED = '같은 이름의 조각이 둘 이상 있어 구분할 수 없습니다. 원본 CAD에서 이름을 다르게 바꿔 주세요.';

export function readPattern(doc: DxfDocument, options: OpenOptions = {}): Result<Pattern, PatternError> {
  const units = options.units ?? ({ METRIC: 'mm', MM: 'mm', ENGLISH: 'inch', INCH: 'inch' } as
    Record<string, Pattern['units']>)[doc.units];
  if (!units) return err({ code: 'unknown-units', message: '파일의 길이 단위를 선택해 주세요.' });
  const sizes = [...new Set(doc.blocks.map(b => b.size).filter(Boolean))];
  const size = options.size ?? doc.sampleSize;
  if (!size) return err({ code: 'size-required', message: '열 사이즈를 선택해 주세요.', sizes });
  const blocks = doc.blocks.filter(b => b.size === size);
  if (!blocks.length) return err({ code: 'size-not-found', message: '해당 사이즈가 없습니다.', sizes });
  const kinds = kindsOf(blocks.map((block) => withCategory(block, doc)));
  const roles = pieceRoles(blocks, kinds, options);
  const pieces: PatternPiece[] = [];
  const unreadable = new Map<string, string>();
  const sources: Block[] = [];
  const invalid = (block: Block) => err({ code: 'invalid-geometry',
    message: '조각 ‘' + block.name + '’의 이름이나 외곽선 연결을 확인해 주세요.' } as const);
  for (const [i, block] of blocks.entries()) {
    const role = roles[i]!;
    const piece = makePiece(block, role, kinds[i]!, factorFor(units));
    const isRepeated = blocks.some(b => b !== block && b.id === block.id);
    if (!piece || isRepeated) {
      if (role && role !== 'other') return invalid(block);
      // A block without any outline holds notes and is no piece.
      if (block.paths.some(({ layer }) => layer === 1)) unreadable.set(block.name, isRepeated ? REPEATED : OPEN_OUTLINE);
      continue;
    }
    const recognized = block.paths.some(p => p.layer === 14)
      ? piece : recognize(piece, paths(block, 6, factorFor(units)), options);
    const attached = kinds[i] === 'auxiliary' ? attachedPart(withCategory(block, doc)) : undefined;
    const isShortSleeve = options.shortSleeves?.includes(block.id);
    pieces.push({ ...recognized, ...(attached ? { attached } : {}), ...(isShortSleeve ? { isShortSleeve } : {}) });
    sources.push(block);
  }
  if (!pieces.length) return invalid(blocks[0]!);
  const longest = Math.max(...pieces.map(longestSide));
  if (!options.units && doc.units === 'METRIC' && longest < SMALLEST_GARMENT) return unitsInDoubt(longest);
  const oriented = orient(pieces, directionsFor(blocks, doc, options)).map((piece, i): PatternPiece => {
    const blocked = lengthProblem(piece, sources[i]!); // one source was kept for every piece
    return blocked ? { ...piece, blocked } : { ...piece, canChangeLength: true };
  });
  return ok({ styleName: doc.styleName, units, sizes, size, pieces: oriented, placements: place(oriented),
    ...(unreadable.size ? { unreadable: [...unreadable].map(([name, message]) => ({ name, message })) } : {}) });
}
