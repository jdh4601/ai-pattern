/** M1 round 5: a sleeve length that keeps the cuff width, or slides the cuff along the side seams, measured from the DXF. */
import { patternEngine as engine } from '../core';
import { unwrap } from '../core/sample';
import type { PatternPiece, Point } from '../shared/pattern';
import { coordinates, splitBlock } from './m0-dxf';
import { dist, opened, outlineOf, sizesOf, underarms } from './m1f-r5-helpers';
import { partsOf } from './m1f-f5-sleeve';

const sub = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const angle = (a: Point, b: Point) => Math.abs(Math.atan2(a.x * b.y - a.y * b.x, dot(a, b))) * 180 / Math.PI;
/** Distance to a line of points, and to the straight continuation of its first segment. */
function offLine(line: readonly Point[], q: Point): number {
  const off = (a: Point, b: Point, from: number) => {
    const d = sub(b, a), len = dot(d, d);
    const k = len ? Math.max(from, Math.min(1, dot(sub(q, a), d) / len)) : 0;
    return Math.hypot(q.x - a.x - k * d.x, q.y - a.y - k * d.y);
  };
  return Math.min(off(line[0]!, line[1]!, -1000), ...line.slice(2).map((b, i) => off(line[i + 1]!, b, 0)));
}
/** Farthest point of one layer from another, which shows whether marks and copies stayed with their lines. */
const gap = (block: string, layer: number, from: number) => {
  const line = coordinates(block, from);
  return line.length < 2 ? 0 : Math.max(0, ...coordinates(block, layer).map(q => Math.min(...line.slice(1).map((b, i) => {
    const a = line[i]!, d = sub(b, a), len = dot(d, d), k = len ? Math.max(0, Math.min(1, dot(sub(q, a), d) / len)) : 0;
    return Math.hypot(q.x - a.x - k * d.x, q.y - a.y - k * d.y);
  }))));
};

/** Long side of the smallest rectangle around a band. */
function longSide(points: readonly Point[]): number {
  let best = { area: Infinity, long: 0 };
  for (let deg = 0; deg < 90; deg += 0.25) {
    const c = Math.cos(deg * Math.PI / 180), k = Math.sin(deg * Math.PI / 180);
    const span = (values: number[]) => Math.max(...values) - Math.min(...values);
    const w = span(points.map(p => p.x * c + p.y * k)), h = span(points.map(p => p.y * c - p.x * k));
    if (w * h < best.area) best = { area: w * h, long: Math.max(w, h) };
  }
  return best.long;
}

/** The cuff of a raglan sleeve is its lowest line. The helper for set-in sleeves takes the raglan line into it. */
export function cuffOf(piece: PatternPiece, saved: readonly Point[]): number[] {
  if (!piece.name.startsWith('GMX1416')) return [...partsOf(piece, saved).cuff];
  const heights = saved.slice(0, -1).map(p => dot(p, piece.up!)), low = Math.min(...heights);
  return heights.flatMap((h, i) => (h - low < 20 ? [i] : []));
}

interface Sleeve { piece: PatternPiece; corners: readonly [number, number]; underarm: readonly [number, number]; sides: readonly (readonly number[])[] }

/** Cuff corners and the two side lines from each corner to the underarm, as vertex numbers of the original. */
function read(file: string, size: string, name: string) {
  const { source, session } = opened(file, size);
  const piece = session.pattern.pieces.find(p => p.name === name), under = piece && underarms(source, session, name);
  if (!piece || !under) return null;
  const saved = outlineOf(source, piece.id), cuff = cuffOf(piece, saved);
  const corners = [cuff[0]!, cuff.at(-1)!] as const;
  const near = (from: number) => under.at.reduce((a, b) => (dist(saved[from]!, saved[a]!) < dist(saved[from]!, saved[b]!) ? a : b));
  const n = saved.length - 1;
  const path = (from: number, to: number) => {
    const walk = (step: number) => { const out = [from]; while (dist(saved[out.at(-1)!]!, saved[to]!) > 0.01 && out.length <= n) out.push((out.at(-1)! + step + n) % n); return out; };
    const [a, b] = [walk(1), walk(-1)];
    return (a.length < b.length ? a : b).filter((i, k, all) => !k || dist(saved[i]!, saved[all[k - 1]!]!) > 0.5);
  };
  const underarm = [near(corners[0]), near(corners[1])] as const;
  return { source, session, sleeve: { piece, corners, underarm, sides: [path(corners[0], underarm[0]), path(corners[1], underarm[1])] } as Sleeve };
}

export function describeLength(file: string, sleeves: readonly string[], amounts = [3, 10, 20, 30, -3, -10, -20, -30]): void {
  test(`${file} ${sleeves.join(', ')} 소매 기장의 좌표 측정`, () => {
    const problems: string[] = [];
    let kept = 0, slid = 0, refused = 0, worstBend = 0, worstJoint = 0, bands = 0;
    const shares = new Set<number>();
    const isClean = /^(SS17|GMX1016)/.test(file);
    const refusals = new Set<string>();
    for (const size of sizesOf(file)) {
      for (const name of sleeves) {
        const found = read(file, size, name);
        if (!found) continue;
        const { source, session, sleeve: { piece, corners, underarm, sides } } = found;
        for (const mm of amounts) {
          const tag = `${size} ${name} ${mm}`;
          const result = engine.preview(session, { kind: 'change-length', mm, pieceNames: [name] });
          if (!result.ok) { refused += 1; refusals.add(`${size}:${mm}`); continue; }
          const out = unwrap(engine.exportDxf(result.value.after));
          const was = splitBlock(source, piece.id), now = splitBlock(out, piece.id);
          if (was.rest !== now.rest) problems.push(`${tag} 다른 블록이 바뀜`);
          const a = outlineOf(source, piece.id), b = outlineOf(out, piece.id);
          if (a.length !== b.length) { problems.push(`${tag} 점 개수 ${a.length}→${b.length}`); continue; }
          const up = piece.up!;
          for (const side of [0, 1] as const) {
            const height = (all: readonly Point[]) => dot(sub(all[underarm[side]]!, all[corners[side]]!), up);
            if (Math.abs(height(b) - height(a) - mm) > 0.1) problems.push(`${tag} 옆선 높이 ${(height(b) - height(a)).toFixed(2)}`);
          }
          const oldCuff = sub(a[corners[1]]!, a[corners[0]]!), newCuff = sub(b[corners[1]]!, b[corners[0]]!);
          if (angle(oldCuff, newCuff) > 0.2) problems.push(`${tag} 부리 기울기 ${angle(oldCuff, newCuff).toFixed(2)}°`);
          const widths = [dist(a[corners[0]]!, a[corners[1]]!), dist(b[corners[0]]!, b[corners[1]]!)] as const;
          const isSlid = Math.abs(widths[1] - widths[0]) > 0.05;
          const bend = Math.max(0, ...sides.flatMap(line => line.slice(1, -1).map((_, i) => {
            const turn = (all: readonly Point[]) => angle(sub(all[line[i + 1]!]!, all[line[i]!]!), sub(all[line[i + 2]!]!, all[line[i + 1]!]!));
            return Math.abs(turn(b) - turn(a));
          })));
          worstBend = Math.max(worstBend, bend);
          const cuff = cuffOf(piece, a);
          const end = (all: readonly Point[], side: 0 | 1) => {
            const along = side ? [...cuff].reverse() : cuff, far = (list: readonly number[]) => list.find(i => dist(all[i]!, all[list[0]!]!) > 0.5)!;
            return angle(sub(all[far(sides[side]!)]!, all[corners[side]]!), sub(all[far(along)]!, all[corners[side]]!));
          };
          const joint = Math.abs(end(b, 0) + end(b, 1) - end(a, 0) - end(a, 1));
          worstJoint = Math.max(worstJoint, joint);
          if (bend > 3.05) problems.push(`${tag} 옆선 꺾임 ${bend.toFixed(2)}°`);
          if (joint > (isSlid ? 5.05 : 3.05)) problems.push(`${tag} 부리 끝 이음각 ${joint.toFixed(2)}° ${isSlid ? '옮김' : '폭 유지'}`);
          if (isClean && (mm === -20 || mm === -30) && (bend > 0.2 || joint > 3.05)) problems.push(`${tag} 새 꺾임 ${bend.toFixed(2)} ${joint.toFixed(2)}`);
          const moved = result.value.warnings.find(w => w.includes('부리를 평행하게 옮겨'));
          if (isSlid) {
            slid += 1;
            for (const side of [0, 1] as const) {
              const off = offLine(sides[side]!.map(i => a[i]!), b[corners[side]]!);
              if (off > 0.15) problems.push(`${tag} 부리 끝이 옆선에서 ${off.toFixed(2)}mm`);
            }
            const said = moved && /소매부리 폭 ([\d.]+)cm → ([\d.]+)cm: 부리선이 ([\d.]+)mm (넓어|좁아)/.exec(moved);
            if (!said) problems.push(`${tag} 부리 폭 안내 없음`);
            else if (Math.abs(Number(said[1]) * 10 - widths[0]) > 0.6 || Math.abs(Number(said[2]) * 10 - widths[1]) > 0.6 ||
              (said[4] === '넓어') !== widths[1] > widths[0]) problems.push(`${tag} 안내 ${said[1]}→${said[2]} 좌표 ${widths.map(w => w.toFixed(1))}`);
            if (said) {
              const lineOf = (all: readonly Point[]) => cuff.map(i => all[i]!)
                .sort((p, q) => dot(p, { x: up.y, y: -up.x }) - dot(q, { x: up.y, y: -up.x })).reduce((sum, p, i, list) => (i ? sum + dist(list[i - 1]!, p) : 0), 0);
              const change = Math.abs(lineOf(b) - lineOf(a));
              if (Math.abs(change - Number(said[3])) > 0.2) problems.push(`${tag} 부리선 mm 안내 ${said[3]} 좌표 ${change.toFixed(2)}`);
              for (const band of session.pattern.pieces.filter(p => p.attached === 'cuff')) {
                bands += 1;
                const share = longSide(outlineOf(source, band.id)) / lineOf(a);
                shares.add(Math.round(100 * share));
                const same = Math.abs(share - 1) <= 0.03;
                const want = same ? '거의 같으므로' : new RegExp(`약 (\\d+)%이므로 약 (\\d+)mm`).exec(moved!);
                if (same ? !moved!.includes('거의 같으므로') : !want || Math.abs(Number((want as RegExpExecArray)[1]) - 100 * share) > 1 ||
                  Math.abs(Number((want as RegExpExecArray)[2]) - change * share) > 0.8) problems.push(`${tag} 밴드 ${(100 * share).toFixed(1)}% ${(change * share).toFixed(1)}mm 안내 ${moved!.split('라면')[1]}`);
              }
            }
          } else {
            kept += 1;
            if (moved) problems.push(`${tag} 폭이 그대로인데 옮겼다는 안내`);
          }
          if (JSON.stringify(coordinates(was.text, 7).map((p, i, l) => (i ? angle(sub(p, l[i - 1]!), up).toFixed(1) : 0))) !==
              JSON.stringify(coordinates(now.text, 7).map((p, i, l) => (i ? angle(sub(p, l[i - 1]!), up).toFixed(1) : 0)))) problems.push(`${tag} 식서 방향`);
          for (const [layer, from] of [[4, 1], [84, 1], [85, 8]] as const) {
            const [before, after] = [gap(was.text, layer, from), gap(now.text, layer, from)];
            if (after > before + 0.2) problems.push(`${tag} ${layer}번이 ${from}번 선에서 ${before.toFixed(2)}→${after.toFixed(2)}`);
          }
          if (coordinates(was.text, 8).length !== coordinates(now.text, 8).length) problems.push(`${tag} 내부선 점 개수`);
        }
      }
    }
    process.stderr.write(`LENGTH ${file.slice(0, 7)} ${sleeves.join('+')} 부리 폭 유지 ${kept} 옆선 따라 ${slid} 거절 ${refused} [${[...new Set([...refusals].map(k => k.split(':')[1]))]}] 최대 꺾임 ${worstBend.toFixed(2)} 부리 끝 ${worstJoint.toFixed(2)} 밴드 안내 ${bands} 비율 ${Math.min(...shares)}~${Math.max(...shares)}%\n`);
    expect(kept + slid).toBeGreaterThan(0);
    expect(problems.slice(0, 10)).toEqual([]);
  }, 300_000);
}
