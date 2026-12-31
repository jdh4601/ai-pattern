import { patternEngine as engine, seamEngine } from '../core';
import { unwrap } from '../core/sample';
import type { Adjustment, Point, SeamPair, SeamPart } from '../shared/pattern';
import { BODIES, compound, dist, GMX, indicesOf, opened, outlineOf, POLO, sampled } from './m1f-r5-helpers';

/** The angle of an outline at a vertex, without repeated points. */
function angleAt(all: readonly Point[], at: Point): number {
  const ring = all.filter((p, i) => i === 0 || dist(p, all[i - 1]!) > 0.01);
  if (dist(ring[0]!, ring.at(-1)!) < 0.01) ring.pop();
  const i = ring.reduce((best, p, j) => (dist(p, at) < dist(ring[best]!, at) ? j : best), 0), n = ring.length;
  const a = ring[(i - 1 + n) % n]!, b = ring[(i + 1) % n]!, c = ring[i]!;
  const u = { x: a.x - c.x, y: a.y - c.y }, v = { x: b.x - c.x, y: b.y - c.y };
  return Math.abs(Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y)) * 180 / Math.PI;
}
/** Sum of both corners at each end of a seam. `source` tells which vertex is which. */
function jointsIn(text: string, source: string, pair: SeamPair): number[] {
  const corner = (part: SeamPart, end: 0 | -1) => { const all = outlineOf(text, part.pieceId); return angleAt(all, all[indicesOf(source, part).at(end)!]!); };
  return ([0, -1] as const).map(end => corner(pair.a[0]!, end) + corner(pair.b[0]!, end));
}

test.each([POLO, GMX] as const)('%s 어깨선을 옮긴 뒤 경사 수정: 묶음과 차례 적용이 같고 어깨 이음각은 옮긴 도면에서 5° 안이다', (file) => {
  const names = [...BODIES[file]], problems: string[] = [];
  let applied = 0, refused = 0;
  for (const size of sampled(file)) {
    const { session } = opened(file, size);
    for (const shift of [5, -5, 10, -10]) {
      const moved = engine.preview(session, { kind: 'shift-shoulder-seam', mm: shift, pieceNames: names });
      if (!moved.ok) continue;
      const shifted = unwrap(engine.exportDxf(moved.value.after));
      const pairs = seamEngine.measureSeams(moved.value.after).seams.map(s => s.pair).filter(p => p.kind === 'shoulder');
      for (const mm of [3, -3, 5, -5]) {
        const slope: Adjustment = { kind: 'change-shoulder-slope', mm, pieceNames: names };
        const one = engine.preview(moved.value.after, slope);
        const both = engine.preview(session, compound({ kind: 'shift-shoulder-seam', mm: shift, pieceNames: names }, slope));
        const tag = `${size} 이동${shift} 경사${mm}`;
        if (one.ok !== both.ok) problems.push(`${tag} 차례 ${one.ok} 묶음 ${both.ok}: ${(one.ok ? both : one as typeof both).ok ? '' : ((one.ok ? both : one) as { error: { message: string } }).error.message}`);
        if (!one.ok) { refused += 1; continue; }
        applied += 1;
        const out = unwrap(engine.exportDxf(one.value.after));
        if (both.ok && unwrap(engine.exportDxf(both.value.after)) !== out) problems.push(`${tag} 좌표가 다름`);
        for (const pair of pairs) {
          const before = jointsIn(shifted, shifted, pair), after = jointsIn(out, shifted, pair);
          before.forEach((angle, i) => {
            const [from, to] = [angle - 180, after[i]! - 180];
            const eased = Math.abs(to) <= 3.005 || (from * to >= 0 && Math.abs(to) < Math.abs(from));
            if (Math.abs(to - from) > 5.005 && !eased) problems.push(`${tag} 이음각 ${angle.toFixed(1)}→${after[i]!.toFixed(1)}`);
          });
        }
      }
    }
  }
  process.stderr.write(`SHOULDER ${file} 적용 ${applied} 거절 ${refused}\n`);
  expect(problems.slice(0, 8)).toEqual([]);
}, 120_000);
