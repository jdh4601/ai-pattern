import { patternEngine as engine } from '../core';
import { unwrap } from '../core/sample';
import { openConfirmed, templateText } from '../core/testing-templates';
import type { PatternPiece, Point } from '../shared/pattern';
import { coordinates, splitBlock } from './m0-dxf';

export const POLO = 'SS17_M_POLO_REG_ASTM.DXF', GMX = 'GMX1016S18_AAMA.DXF', GMH = 'GMH1006F18_AAMA.DXF';
const AMOUNTS = [0.5, 1, 2, 3, 5, 7, 10, -0.5, -1, -2, -3, -5, -7, -10];

const sizesOf = (text: string) => { const r = engine.open(text); return r.ok ? r.value.pattern.sizes : r.error.sizes!; };
const minus = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const length = (p: readonly Point[]) => p.slice(1).reduce((sum, q, i) => sum + dist(p[i]!, q), 0);
const nearest = (points: readonly Point[], q: Point) =>
  points.reduce((best, p, i) => (dist(p, q) < dist(points[best]!, q) ? i : best), 0);
const turn = (a: Point, b: Point) => Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y) * 180 / Math.PI;

/** Distance along a line to the place on it that is closest to the point. */
function along(line: readonly Point[], q: Point): { at: number; off: number } {
  let best = { at: 0, off: Infinity }, run = 0;
  line.slice(1).forEach((b, i) => {
    const a = line[i]!, d = minus(b, a), len = Math.hypot(d.x, d.y);
    const k = len ? Math.max(0, Math.min(1, ((q.x - a.x) * d.x + (q.y - a.y) * d.y) / (len * len))) : 0;
    const off = Math.hypot(q.x - a.x - k * d.x, q.y - a.y - k * d.y);
    if (off < best.off) best = { at: run + k * len, off };
    run += len;
  });
  return best;
}

/**
 * Which saved vertices are the cap and which are the cuff, decided from the original drawing only.
 * A cuff can be split into several edges, so its corners are where the two side seams from the underarms end.
 */
export function partsOf(piece: PatternPiece, saved: readonly Point[]) {
  const lines = piece.edges.map(edge => edge.points.map(p => nearest(saved, p)));
  const cap = [...lines].sort((a, b) => b.length - a.length)[0]!;
  // Edges of no length, such as GMH1006 has beside a cut point, are no part of any side.
  const rest = new Set(lines.filter(line => line !== cap && line.some(i => dist(saved[i]!, saved[line[0]!]!) >= 0.5)));
  const same = (i: number, j: number) => dist(saved[i]!, saved[j]!) < 0.5;
  const down = (from: number, to: number) => {
    const d = minus(saved[to]!, saved[from]!);
    return -(d.x * piece.up!.x + d.y * piece.up!.y) / Math.hypot(d.x, d.y);
  };
  /** Follows edges from an underarm while they run down, or are a small step such as the one of GMH1006 FLS. */
  const cornerBelow = (underarm: number): number => {
    for (const line of rest) {
      const ordered = same(line[0]!, underarm) ? line : same(line.at(-1)!, underarm) ? [...line].reverse() : null;
      const end = ordered?.at(-1);
      if (end === undefined || same(end, underarm) || (down(underarm, end) < 0.7 && dist(saved[underarm]!, saved[end]!) > 30)) continue;
      rest.delete(line);
      return cornerBelow(end);
    }
    return underarm;
  };
  const [from, to] = [cornerBelow(cap[0]!), cornerBelow(cap.at(-1)!)];
  const cuff = [from, ...[...rest].flat().filter(i => !same(i, from) && !same(i, to)), to];
  return { cap, cuff };
}

/** The angle of the outline at a vertex. Sewn together, the two ends of a seam add up. */
function angleAt(all: readonly Point[], at: Point): number {
  const ring = all.filter((p, i) => i === 0 || dist(p, all[i - 1]!) > 0.01);
  if (dist(ring[0]!, ring.at(-1)!) < 0.01) ring.pop();
  const i = nearest(ring, at), n = ring.length;
  const a = minus(ring[(i - 1 + n) % n]!, ring[i]!), b = minus(ring[(i + 1) % n]!, ring[i]!);
  return Math.abs(turn(a, b));
}

function measure(block: string, parts: ReturnType<typeof partsOf>, up: Point) {
  const all = coordinates(block, 1), cap = parts.cap.map(i => all[i]!);
  const uf = cap[0]!, ub = cap.at(-1)!, width = dist(uf, ub);
  const base = { x: (ub.x - uf.x) / width, y: (ub.y - uf.y) / width };
  const perp = -base.y * up.x + base.x * up.y >= 0 ? { x: -base.y, y: base.x } : { x: base.y, y: -base.x };
  const height = Math.max(...cap.map(p => (p.x - uf.x) * perp.x + (p.y - uf.y) * perp.y));
  const marks = coordinates(block, 4).map(p => along(cap, p)).filter(m => m.off < 1).map(m => m.at).sort((a, b) => a - b);
  const stops = [0, ...marks, length(cap)];
  const sections = stops.slice(1).map((s, i) => s - stops[i]!);
  const [lf, lb] = [all[parts.cuff[0]!]!, all[parts.cuff.at(-1)!]!];
  const joints = [angleAt(all, uf) + angleAt(all, ub), angleAt(all, lf) + angleAt(all, lb)];
  return { all, height, capLength: length(cap), width, sections, joints, uf, ub, perp };
}

/** A sewn joint may change by more than 5 degrees only towards a straight line, or to within 3 degrees of one. */
function isAllowed(before: number, after: number): boolean {
  const [from, to] = [before - 180, after - 180];
  if (Math.abs(to - from) <= 5.005) return true;
  return Math.abs(to) <= 3.005 || (from * to >= 0 && Math.abs(to) < Math.abs(from));
}

/** Every accepted amount in every size, computed once for all tests of one sleeve. */
function runsOf(file: string, name: string) {
  const source = templateText(file), runs = [];
  for (const size of sizesOf(source)) {
    const before = openConfirmed(source, { size });
    const piece = before.pattern.pieces.find(p => p.name === name);
    if (!piece) continue;
    const was = splitBlock(source, piece.id);
    const parts = partsOf(piece, coordinates(was.text, 1)), a = measure(was.text, parts, piece.up!);
    for (const mm of AMOUNTS) {
      const result = engine.preview(before, { kind: 'change-sleeve-cap', mm, pieceNames: [name] });
      if (!result.ok) continue;
      const out = unwrap(engine.exportDxf(result.value.after)), now = splitBlock(out, piece.id);
      runs.push({ tag: `${size}:${mm}`, mm, warnings: result.value.warnings, before, after: result.value.after, out, was, now, parts, a, b: measure(now.text, parts, piece.up!) });
    }
  }
  return runs;
}

export function describeSleeve(file: string, name: string): void {
  describe(`F5 ${file} ${name}`, () => {
    let runs: ReturnType<typeof runsOf>;
    beforeAll(() => { runs = runsOf(file, name); }, 60_000);

    test('저장한 좌표에서 높이, 산 길이, 노치 구간, 부리, 이음각, 다른 블록을 확인한다', () => {
      const problems: string[] = [];
      let count = 0, worst = { joint: 0, section: 0, capLength: 0, height: 0, width: 0 };
      for (const run of runs) {
        count += 1;
        const { was, now, a, b, parts, tag } = run;
        if (was.rest !== now.rest) problems.push(`${tag} 다른 블록이 바뀜`);
        if (a.all.length !== b.all.length) { problems.push(`${tag} 점 개수`); continue; }
        const height = Math.abs(b.height - a.height - run.mm), capLength = Math.abs(b.capLength - a.capLength);
        const section = Math.max(...a.sections.map((s, i) => Math.abs(s - b.sections[i]!)));
        const joint = Math.max(...a.joints.map((j, i) => Math.abs(j - b.joints[i]!)));
        const width = b.width - a.width;
        worst = { height: Math.max(worst.height, height), capLength: Math.max(worst.capLength, capLength), section: Math.max(worst.section, section), joint: Math.max(worst.joint, joint), width: Math.max(worst.width, Math.abs(width)) };
        if (height > 0.01) problems.push(`${tag} 높이 오차 ${height.toFixed(3)}`);
        if (capLength > 0.05) problems.push(`${tag} 산 길이 ${capLength.toFixed(3)}`);
        if (a.sections.length !== b.sections.length || section > 1) problems.push(`${tag} 노치 구간 ${section.toFixed(3)}`);
        if (Math.abs(width) > Math.min(20, 0.1 * a.width) + 0.01 || width * run.mm > 0) problems.push(`${tag} 소매통 ${width.toFixed(2)}`);
        if (parts.cuff.some(i => dist(a.all[i]!, b.all[i]!) > 0.001)) problems.push(`${tag} 부리 이동`);
        // The underarms move along the line between them only.
        for (const [p, q] of [[a.uf, b.uf], [a.ub, b.ub]] as const) {
          if (Math.abs((q.x - p.x) * a.perp.x + (q.y - p.y) * a.perp.y) > 0.01) problems.push(`${tag} 겨드랑이 높이 변화`);
        }
        if (JSON.stringify(coordinates(was.text, 7)) !== JSON.stringify(coordinates(now.text, 7))) problems.push(`${tag} 식서`);
        // A copy of the outline on layer 84 stays on the outline.
        const gap = (block: string) => Math.max(0, ...coordinates(block, 84).map(p => along(coordinates(block, 1), p).off));
        if (gap(now.text) > Math.max(1, gap(was.text) + 0.05)) problems.push(`${tag} 84번 선 어긋남 ${gap(now.text).toFixed(2)}`);
        const reopened = unwrap(engine.open(run.out, run.before.options));
        if (JSON.stringify(reopened.pattern.pieces.map(p => p.outline)) !== JSON.stringify(run.after.pattern.pieces.map(p => p.outline))) problems.push(`${tag} 다시 열기`);
      }
      console.log(file.slice(0, 8), name, '성공', count, JSON.stringify(worst, (_, v) => (typeof v === 'number' ? Number(v.toFixed(3)) : v)));
      expect(count).toBeGreaterThan(0);
      expect(problems.slice(0, 8)).toEqual([]);
  });

    // rounds/fit-rules-maker.md, "봉제 맞댐 이음각의 완만해짐 예외".
    test('5°를 넘고도 적용되는 이음각은 180°에 가까워지거나 거의 곧게 되는 경우뿐이다', () => {
      const over = runs.flatMap(({ tag, a, b }) => a.joints.flatMap((joint, i) =>
        (isAllowed(joint, b.joints[i]!) ? [] : [`${tag} ${['겨드랑이', '부리'][i]} ${joint.toFixed(1)}→${b.joints[i]!.toFixed(1)}`])));
      expect(over.slice(0, 6)).toEqual([]);
    });

    test('완만해짐과 거의 곧음의 안내 문구가 각도와 맞는다', () => {
      const wrong: string[] = [];
      for (const { tag, warnings } of runs) {
        for (const text of warnings) {
          const angles = /(\d+\.\d)°에서 (\d+\.\d)°/.exec(text);
          if (!angles) continue;
          const [before, after] = [Number(angles[1]) - 180, Number(angles[2]) - 180];
          const approaches = before * after >= 0 && Math.abs(after) < Math.abs(before);
          if (text.includes('더 완만해집니다') && !approaches) wrong.push(`${tag} ${text}`);
          if (text.includes('거의 곧게') && !(before * after < 0 && Math.abs(after) <= 3.05)) wrong.push(`${tag} ${text}`);
        }
      }
      expect(wrong.slice(0, 4)).toEqual([]);
    });
  });
}

/** Kept apart from `describeSleeve` so that each test file stays fast. */
export function describeRepeated(file: string, name: string): void {
  describe(`F5 ${file} ${name}`, () => {
    // The rule compares with the original drawing, so that several small changes cannot pass the limit together.
    test('같은 방향으로 나눠 적용해도 원본 도면 기준의 이음각 한도를 넘지 않는다', () => {
      const source = templateText(file), over: string[] = [];
      for (const size of sizesOf(source)) {
        for (const step of [3, -3]) {
          let session = openConfirmed(source, { size });
          const piece = session.pattern.pieces.find(p => p.name === name);
          if (!piece) continue;
          const was = splitBlock(source, piece.id).text;
          const parts = partsOf(piece, coordinates(was, 1)), a = measure(was, parts, piece.up!);
          for (let count = 1; count <= 4; count += 1) {
            const result = engine.preview(session, { kind: 'change-sleeve-cap', mm: step, pieceNames: [name] });
            if (!result.ok) break;
            session = result.value.after;
            const b = measure(splitBlock(unwrap(engine.exportDxf(session)), piece.id).text, parts, piece.up!);
            a.joints.forEach((joint, i) => {
              if (!isAllowed(joint, b.joints[i]!)) over.push(`${size} ${step}mm×${count} ${['겨드랑이', '부리'][i]} ${joint.toFixed(1)}→${b.joints[i]!.toFixed(1)}`);
            });
          }
        }
      }
      expect(over.slice(0, 6)).toEqual([]);
    });
  });
}
