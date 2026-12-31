import { patternEngine as engine } from '../core';
import { unwrap } from '../core/sample';
import { openConfirmed, rotated, templateText } from '../core/testing-templates';
import type { Adjustment, PatternPiece, PatternSession, Point } from '../shared/pattern';
import { coordinates, splitBlock } from './m0-dxf';

const POLO = 'SS17_M_POLO_REG_ASTM.DXF', GMX = 'GMX1016S18_AAMA.DXF', GMH = 'GMH1006F18_AAMA.DXF';
const CASES = [
  [POLO, 'SS17_M POLO REG SL1'], [GMX, 'GMX1016S18SS'], [GMX, 'GMX1016S18SS1'], [GMH, 'GMH1006FSL'], [GMH, 'GMH1006FLS'],
] as const;
const AMOUNTS = [0.5, 1, 2, 3, 5, 7, 10, -0.5, -1, -2, -3, -5, -7, -10];

const sizesOf = (text: string) => { const r = engine.open(text); return r.ok ? r.value.pattern.sizes : r.error.sizes!; };
const minus = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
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

/** Which saved vertices are the cap and which are the cuff, decided from the original drawing only. */
function partsOf(piece: PatternPiece, saved: readonly Point[]) {
  const lines = piece.edges.map(edge => edge.points.map(p => nearest(saved, p)));
  const cap = [...lines].sort((a, b) => b.length - a.length)[0]!;
  const level = (line: number[]) => line.reduce((sum, i) => sum + saved[i]!.x * piece.up!.x + saved[i]!.y * piece.up!.y, 0) / line.length;
  const cuff = lines.filter(line => dist(saved[line[0]!]!, saved[line.at(-1)!]!) > 1).sort((a, b) => level(a) - level(b))[0]!;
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

interface Run { file: string; size: string; name: string; mm: number }
function* successes(file: string, name: string): Generator<Run & { before: PatternSession; out: string; after: PatternSession }> {
  const text = templateText(file);
  for (const size of sizesOf(text)) {
    const before = openConfirmed(text, { size });
    if (!before.pattern.pieces.some(p => p.name === name)) continue;
    for (const mm of AMOUNTS) {
      const result = engine.preview(before, { kind: 'change-sleeve-cap', mm, pieceNames: [name] });
      if (!result.ok) continue;
      yield { file, size, name, mm, before, after: result.value.after, out: unwrap(engine.exportDxf(result.value.after)) };
    }
  }
}

describe.each(CASES)('F5 %s %s', (file, name) => {
  test('저장한 좌표에서 높이, 산 길이, 노치 구간, 부리, 이음각, 다른 블록을 확인한다', () => {
    const source = templateText(file), problems: string[] = [];
    let count = 0, worst = { joint: 0, section: 0, capLength: 0, height: 0, width: 0 };
    for (const run of successes(file, name)) {
      count += 1;
      const piece = run.before.pattern.pieces.find(p => p.name === name)!;
      const was = splitBlock(source, piece.id), now = splitBlock(run.out, piece.id);
      const tag = `${run.size}:${run.mm}`;
      if (was.rest !== now.rest) problems.push(`${tag} 다른 블록이 바뀜`);
      const parts = partsOf(piece, coordinates(was.text, 1));
      const a = measure(was.text, parts, piece.up!), b = measure(now.text, parts, piece.up!);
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
});

// The rule in rounds/fit-rules-maker.md: a sewn joint may not change by more than 5 degrees.
test.each(CASES)('F5 %s %s — 적용되는 조합의 이음각 변화는 5° 이내다', (file, name) => {
  const over: string[] = [];
  for (const run of successes(file, name)) {
    const piece = run.before.pattern.pieces.find(p => p.name === name)!;
    const was = splitBlock(templateText(file), piece.id).text;
    const parts = partsOf(piece, coordinates(was, 1));
    const a = measure(was, parts, piece.up!), b = measure(splitBlock(run.out, piece.id).text, parts, piece.up!);
    a.joints.forEach((joint, i) => {
      const change = b.joints[i]! - joint;
      if (Math.abs(change) > 5.005) over.push(`${run.size}:${run.mm} ${['겨드랑이', '부리'][i]} ${joint.toFixed(1)}→${b.joints[i]!.toFixed(1)}`);
    });
  }
  expect(over.slice(0, 6)).toEqual([]);
});

test.each([[POLO, 'SS17_M POLO REG SL1'], [GMX, 'GMX1016S18SS']])('%s — 전체를 90° 돌려 그려도 같은 결과다', (file, name) => {
  const source = templateText(file), turned = rotated(source, 3);
  for (const mm of [3, -3]) {
    const adjustment: Adjustment = { kind: 'change-sleeve-cap', mm, pieceNames: [name] };
    const out = unwrap(engine.exportDxf(unwrap(engine.preview(openConfirmed(source), adjustment)).after));
    const other = unwrap(engine.exportDxf(unwrap(engine.preview(openConfirmed(turned), adjustment)).after));
    const id = openConfirmed(source).pattern.pieces.find(p => p.name === name)!.id;
    const expected = coordinates(splitBlock(rotated(out, 3), id).text, 1), actual = coordinates(splitBlock(other, id).text, 1);
    expect(Math.max(...expected.map((p, i) => dist(p, actual[i]!)))).toBeLessThan(0.002);
  }
});

test('경계값과 잘못된 입력은 한국어 이유와 함께 거절한다', () => {
  const session = openConfirmed(templateText(POLO)), name = 'SS17_M POLO REG SL1';
  const refusal = (mm: number, pieceNames: readonly string[] = [name]) => {
    const result = engine.preview(session, { kind: 'change-sleeve-cap', mm, pieceNames });
    return result.ok ? 'ok' : result.error.message;
  };
  for (const mm of [0, Number.NaN, Number.POSITIVE_INFINITY]) expect(refusal(mm)).toContain('조정량');
  for (const mm of [10.001, -10.001]) expect(refusal(mm)).toContain('10mm까지만');
  expect(refusal(0.01)).toBe('ok');
  expect(refusal(2, [])).toContain('소매');
  expect(refusal(2, [name, name])).toContain('소매');
  expect(refusal(2, ['없는 조각'])).toContain('찾을 수 없습니다');
  expect(refusal(2, ['SS17_M POLO REG FR'])).not.toBe('ok');
});

const arm = (mm: number): Adjustment => ({ kind: 'change-armhole', basis: 'depth', mm });
const capOf = (mm: number, name = 'SS17_M POLO REG SL1'): Adjustment => ({ kind: 'change-sleeve-cap', mm, pieceNames: [name] });
const compound = (...steps: Adjustment[]): Adjustment => ({ kind: 'compound', steps } as Adjustment);

test.each([[POLO, 'SS17_M POLO REG SL1'], [GMX, 'GMX1016S18SS']])('%s — 암홀과 묶을 때의 거절과 경고', (file, name) => {
  const session = openConfirmed(templateText(file));
  const run = (a: Adjustment) => engine.preview(session, a);
  // M1F-maker-2.md allows a deeper armhole with a lower cap; the other two pairs stay refused.
  for (const [a, c] of [[2, 2], [-2, 2]] as const) {
    for (const adjustment of [compound(arm(a), capOf(c, name)), compound(capOf(c, name), arm(a))]) {
      const result = run(adjustment);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.message).toContain('묶을 수 없습니다');
    }
  }
  for (const adjustment of [compound(arm(2), capOf(-2, name)), compound(arm(-2), capOf(-2, name)), compound(capOf(-2, name), arm(-2))]) {
    const result = run(adjustment);
    console.log(name, JSON.stringify((adjustment as unknown as { steps: { kind: string; mm: number }[] }).steps.map(s => [s.kind, s.mm])), result.ok ? result.value.warnings.join('\n') : result.error.message);
  }
});
