import { patternEngine as engine, seamEngine } from '../core';
import { unwrap } from '../core/sample';
import { openConfirmed, templateText } from '../core/testing-templates';
import type { Adjustment, ConfirmedSeam, PatternSession, SeamPair, SeamPart, Point } from '../shared/pattern';

export const { measureSeams, confirmSeam } = seamEngine;
/** The clo2 file does not name its unit, so the user is asked first. */
const unitsOf = (file: string) => (file === 'clo2-pattern.dxf' ? { units: 'cm' as const } : {});
const length = (points: readonly Point[]) => points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0);
const side = (parts: readonly SeamPart[]) => parts.reduce((sum, p) => sum + p.copies * length(p.points), 0);
const pieceName = (parts: readonly SeamPart[]) => parts.map(p => p.pieceName).join('+');
export const describeSeam = ({ kind, a, b }: SeamPair) => `${kind} ${pieceName(a)}~${pieceName(b)}`;
export const confirmedOf = (session: PatternSession) => measureSeams(session).seams.filter(s => s.pair.isConfirmed).map(s => s.pair);

/** Every seam the app proves or offers, confirmed one at a time as the window does it. */
function answersOf(session: PatternSession): readonly { answer: readonly ConfirmedSeam[]; chosen: SeamPair }[] {
  const { seams, questions } = measureSeams(session);
  const chosen = [...seams.map(s => s.pair), ...questions.flatMap(q => (q.options ?? []).slice(0, 2))];
  return chosen.flatMap((pair) => {
    const result = confirmSeam(session, pair.kind, pair.a, pair.b);
    return result.ok ? [{ answer: result.value, chosen: pair }] : [];
  });
}

/** Whether a line starts and ends where edges of the drawing do. A line carried over to wrong points stops inside an edge. */
function endsAtCorners(session: PatternSession, part: SeamPart): boolean {
  const piece = session.pattern.pieces.find(p => p.id === part.pieceId)!;
  const corners = piece.edges.flatMap(e => [e.points[0]!, e.points.at(-1)!]);
  return [part.points[0]!, part.points.at(-1)!].every(end => corners.some(c => Math.hypot(c.x - end.x, c.y - end.y) < 0.5));
}

export function describeTemplates(files: readonly string[]): void {
describe.each(files)('M1 %s', (file) => {
  test('한 사이즈에서 확인한 짝은 다른 사이즈에서 같은 선으로 이어지거나 쓰이지 않는다', () => {
    const source = templateText(file), sample = openConfirmed(source, unitsOf(file)), problems: string[] = [];
    let carried = 0, dropped = 0;
    const others = sample.pattern.sizes.filter(size => size !== sample.pattern.size);
    const answers = answersOf(sample);
    for (const size of others) {
      const plain = openConfirmed(source, { ...unitsOf(file), size });
      const proven = measureSeams(plain).seams.map(s => s.pair);
      for (const { answer, chosen } of answers) {
        const session = openConfirmed(source, { ...unitsOf(file), size, seamPairs: answer });
        const found = confirmedOf(session);
        if (!found.length) { dropped += 1; continue; }
        carried += 1;
        for (const pair of found) {
          const where = `${size} ${describeSeam(chosen)}`;
          if ([...pair.a, ...pair.b].some(p => !endsAtCorners(session, p))) problems.push(`${where} 선이 변 중간에서 끝남`);
          // Where the app proves the same seam of this size by itself, the carried lines must be as long.
          const auto = proven.filter(p => p.kind === pair.kind && pieceName(p.a) === pieceName(pair.a) && pieceName(p.b) === pieceName(pair.b));
          const isProvenInSample = measureSeams(sample).seams.some(s => s.pair.id === chosen.id);
          if (isProvenInSample && auto.length && !auto.some(p => Math.abs(side(p.a) - side(pair.a)) < 1 && Math.abs(side(p.b) - side(pair.b)) < 1)) {
            problems.push(`${where} 그 사이즈에서 자동으로 찾은 선과 길이가 다름 ${side(pair.a).toFixed(1)}/${side(pair.b).toFixed(1)}`);
          }
        }
      }
    }
    process.stderr.write(`SIZES ${file} 답 ${answers.length} 이어짐 ${carried} 안 씀 ${dropped}\n`);
    expect(problems.slice(0, 8)).toEqual([]);
  });

  test('수정해 내보낸 파일에서 다시 읽은 확인한 짝은 수정 화면의 길이와 같다', () => {
    const source = templateText(file), sample = openConfirmed(source, unitsOf(file)), problems: string[] = [];
    // All proven and offered seams together, as after the user has answered everything.
    let session = sample;
    for (const { chosen } of answersOf(sample)) {
      const result = confirmSeam(session, chosen.kind, chosen.a, chosen.b);
      if (result.ok) session = unwrap(engine.open(source, { ...session.options, seamPairs: result.value }));
    }
    const total = confirmedOf(session).length;
    const names = session.pattern.pieces.map(p => p.name);
    const adjustments: Adjustment[] = [3, -3].flatMap((mm): Adjustment[] => [
      { kind: 'change-armhole', basis: 'depth', mm },
      { kind: 'change-length', mm: mm * 5, pieceNames: names },
      { kind: 'change-shoulder-slope', mm, pieceNames: names },
      { kind: 'shift-shoulder-seam', mm, pieceNames: names },
      { kind: 'change-body-balance', mm, pieceNames: names },
      ...session.pattern.pieces.flatMap((p): Adjustment[] => [
        { kind: 'change-sleeve-cap', mm, pieceNames: [p.name] },
        { kind: 'change-length', mm: mm * 5, pieceNames: [p.name] },
        { kind: 'change-shoulder-slope', mm, pieceNames: [p.name] },
        { kind: 'change-body-balance', mm, pieceNames: [p.name] },
      ]),
    ]);
    let applied = 0, lost = 0;
    for (const adjustment of adjustments) {
      const result = engine.preview(session, adjustment);
      if (!result.ok) continue;
      applied += 1;
      const tag = `${adjustment.kind} ${'mm' in adjustment ? adjustment.mm : ''}`;
      const reopened = unwrap(engine.open(unwrap(engine.exportDxf(result.value.after)), session.options));
      const again = measureSeams(reopened).seams.filter(s => s.pair.isConfirmed);
      lost += total - again.length;
      const shown = result.value.seams ?? [];
      for (const { pair } of again) {
        if ([...pair.a, ...pair.b].some(p => !endsAtCorners(reopened, p))) problems.push(`${tag} ${describeSeam(pair)} 선이 변 중간에서 끝남`);
        const before = shown.find(c => c.pair.id === pair.id);
        if (!before) { problems.push(`${tag} ${describeSeam(pair)} 수정 화면에 없던 짝`); continue; }
        if (Math.abs(before.after.a - side(pair.a)) > 0.1 || Math.abs(before.after.b - side(pair.b)) > 0.1) {
          problems.push(`${tag} ${describeSeam(pair)} 화면 ${before.after.a.toFixed(1)}/${before.after.b.toFixed(1)} 다시 읽기 ${side(pair.a).toFixed(1)}/${side(pair.b).toFixed(1)}`);
        }
      }
    }
    process.stderr.write(`EXPORT ${file} 짝 ${total} 적용 ${applied} 다시 물음 ${lost}\n`);
    expect(problems.slice(0, 8)).toEqual([]);
  });
});
}
