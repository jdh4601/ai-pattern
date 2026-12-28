import type { Block, DxfDocument } from './dxf/document';
import type { OpenOptions, Pattern, PatternError, PatternPiece, PieceRole, PiecePlacement } from '../shared/pattern';
import { err, ok, type Result } from '../shared/result';
import { contour, dot, last, paths, splitEdges } from './geometry';
import { recognize, upDirection } from './neck';

export const factorFor = (units: Pattern['units']) => units === 'inch' ? 25.4 : 1;

function identify(name: string): PieceRole | null {
  if (/FR$|\bFRONT$/i.test(name)) return 'front';
  if (/BK$|\bBACK$/i.test(name)) return 'back';
  if (/CO$|\bCOLLAR$/i.test(name)) return 'collar';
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
  return {
    id: block.id, name: block.name, role, outline, edges: splitEdges(outline),
    grainline: grain && grain.length >= 2 ? [grain[0]!, last(grain)] : null,
    internalLines: internal.length ? internal : paths(block, 85, factor),
    notches: paths(block, 4, factor).flat(),
  };
}

function place(pieces: PatternPiece[]): PiecePlacement[] {
  const rank = (piece: PatternPiece) => ({ front: 0, back: 1, collar: 2, other: 3 })[piece.role ?? 'other'];
  let left = 0;
  return [...pieces].sort((p, q) => rank(p) - rank(q)).map(p => {
    const up = upDirection(p);
    const right = { x: up.y, y: -up.x };
    const xs = p.outline.map(point => dot(point, right));
    const top = Math.max(...p.outline.map(point => dot(point, up)));
    const matrix = { a: right.x, b: -up.x, c: right.y, d: -up.y, e: left - Math.min(...xs), f: top };
    left = Math.max(...xs) + matrix.e + 30;
    return { pieceId: p.id, matrix };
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
  for (const [i, block] of blocks.entries()) {
    const piece = makePiece(block, roles[i]!, factorFor(units));
    if (!piece || pieces.some(p => p.id === piece.id)) {
      return err({ code: 'invalid-geometry', message: '조각 이름이나 외곽선 연결을 확인해 주세요.' });
    }
    pieces.push(recognize(piece, paths(block, 6, factorFor(units)), options));
  }
  return ok({ styleName: doc.styleName, units, sizes, size, pieces, placements: place(pieces) });
}
