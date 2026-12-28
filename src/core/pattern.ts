import type { Block, DxfDocument } from './dxf/document';
import type { OpenOptions, Pattern, PatternError, PatternPiece, PieceRole, PiecePlacement } from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import { contour, dot, factorFor, last, notchLayers, paths, splitEdges } from './geometry';
import { canChangeLength } from './hem';
import { recognize, upDirection } from './neck';

const SECONDARY_PART = /(?:^|[\s_-])(?:sleeves?|pocket|cuff|placket|yoke|facing|panel|tab|hood|stand)(?:$|[\s_-])/i;

function identify(name: string): PieceRole | null {
  const base = name.trim().replace(/(?:[\s_-]self(?:fabric)?)(?:[\s_-]\d+)?$/i, '');
  if (SECONDARY_PART.test(base)) return null;
  if (/(?:(?:^|[\s_\d-]|\d[A-Z])FR|(?:^|[\s_-])(?:FRONT(?:[\s_-](?:BODY|BODICE))?|앞판|앞몸판))$/i.test(base)) return 'front';
  if (/(?:(?:^|[\s_\d-]|\d[A-Z])BK|(?:^|[\s_-])(?:BACK(?:[\s_-](?:BODY|BODICE))?|뒤판|뒤몸판))$/i.test(base)) return 'back';
  if (/(?:(?:^|[\s_\d-]|\d[A-Z])CO|(?:^|[\s_-])(?:COLLAR|카라|칼라|에리))$/i.test(base)) return 'collar';
  return null;
}

function pieceRoles(blocks: Block[], options: OpenOptions) {
  const manual = blocks.map(b => options.pieceRoles?.[b.id]);
  const guess = blocks.map((b, i) => manual[i] ?? identify(b.name));
  const roles = guess.map((role, i) =>
    manual[i] ?? (guess.indexOf(role) === guess.lastIndexOf(role) ? role : null));
  const complete = roles.includes('front') && roles.includes('back') && roles.includes('collar');
  return roles.map(role => role ?? (complete ? 'other' : null));
}

function makePiece(block: Block, role: PieceRole | null, factor: number): PatternPiece | null {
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
    id: block.id, name: block.name, role, outline, edges,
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

export function readPattern(doc: DxfDocument, options: OpenOptions = {}): Result<Pattern, PatternError> {
  const units = options.units ?? ({ METRIC: 'mm', MM: 'mm', ENGLISH: 'inch', INCH: 'inch' } as
    Record<string, Pattern['units']>)[doc.units];
  if (!units) return err({ code: 'unknown-units', message: '파일의 길이 단위를 선택해 주세요.' });
  const sizes = [...new Set(doc.blocks.map(b => b.size).filter(Boolean))];
  const size = options.size ?? doc.sampleSize;
  if (!size) return err({ code: 'size-required', message: '열 사이즈를 선택해 주세요.', sizes });
  const blocks = doc.blocks.filter(b => b.size === size);
  if (!blocks.length) return err({ code: 'size-not-found', message: '해당 사이즈가 없습니다.', sizes });
  const roles = pieceRoles(blocks, options);
  const pieces: PatternPiece[] = [];
  const invalid = (block: Block) => err({ code: 'invalid-geometry',
    message: '조각 ‘' + block.name + '’의 이름이나 외곽선 연결을 확인해 주세요.' } as const);
  for (const [i, block] of blocks.entries()) {
    const role = roles[i]!;
    const piece = makePiece(block, role, factorFor(units));
    if (!piece || blocks.some(b => b !== block && b.id === block.id)) {
      if (role && role !== 'other') return invalid(block);
      continue;
    }
    const recognized = block.paths.some(p => p.layer === 14)
      ? piece : recognize(piece, paths(block, 6, factorFor(units)), options);
    pieces.push(canChangeLength(recognized, block) ? { ...recognized, canChangeLength: true } : recognized);
  }
  if (!pieces.length) return invalid(blocks[0]!);
  return ok({ styleName: doc.styleName, units, sizes, size, pieces, placements: place(pieces) });
}
