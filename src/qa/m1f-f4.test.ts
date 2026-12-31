import { patternEngine as engine } from '../core';
import { unwrap } from '../core/sample';
import { readSeams } from '../core/seams/shape';
import { rotated, templateText } from '../core/testing-templates';
import type { ArmholeAdjustment, OpenOptions, PatternSession, Point } from '../shared/pattern';
import { coordinates, splitBlock } from './m0-dxf';
import { cuffMovement } from './m1f-r5-helpers';

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
const unit = (a: Point): Point => { const n = Math.hypot(a.x, a.y); return n ? { x: a.x / n, y: a.y / n } : { x: 0, y: 0 }; };
const polyLen = (pts: readonly Point[]) => pts.slice(1).reduce((s, p, i) => s + dist(p, pts[i]!), 0);

function openAnswered(source: string, options: OpenOptions = {}): PatternSession {
  const opened = engine.open(source, options);
  if (opened.ok) return opened.value;
  const { code, sizes } = opened.error;
  if (code === 'unknown-units' && !options.units) return openAnswered(source, { ...options, units: 'cm' });
  if (code === 'size-required' && !options.size && sizes?.[0]) return openAnswered(source, { ...options, size: sizes[0] });
  return unwrap(opened);
}

function openConfirmed(file: string, size?: string): PatternSession {
  const source = templateText(file);
  const session = openAnswered(source, size ? { size } : {});
  const blocked = session.pattern.pieces.filter((p) => p.blocked?.kind === 'direction');
  if (!blocked.length) return session;
  const pieceUp = Object.fromEntries(blocked.map((p) => {
    const up = p.up ?? { x: 0, y: 1 };
    const dir = Math.abs(up.x) > Math.abs(up.y) ? (up.x > 0 ? 'right' : 'left') : (up.y > 0 ? 'up' : 'down');
    return [p.id, dir] as const;
  }));
  return unwrap(engine.open(source, { ...session.options, pieceUp }));
}

function dxfOutline(source: string, id: string): Point[] {
  const pts = coordinates(splitBlock(source, id).text, 1);
  if (pts.length > 1 && dist(pts[0]!, pts[pts.length - 1]!) < 1e-4) pts.pop();
  return pts;
}

const findIdx = (poly: readonly Point[], target: Point) =>
  poly.reduce((best, p, i) => (dist(p, target) < dist(poly[best]!, target) ? i : best), 0);

function pointToPolyDist(pt: Point, poly: readonly Point[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!, ab = sub(b, a), den = dot(ab, ab);
    const t = den > 0 ? Math.max(0, Math.min(1, dot(sub(pt, a), ab) / den)) : 0;
    best = Math.min(best, dist(pt, { x: a.x + ab.x * t, y: a.y + ab.y * t }));
  }
  return best;
}

function layerLines(blockText: string, layer: number): Point[][] {
  const out: Point[][] = [];
  let cur: Point[] | null = null;
  for (const entity of blockText.split(/^ *0\r?\n(?=[A-Z])/m)) {
    const lines = entity.split(/\r?\n/);
    const type = lines[0]?.trim();
    const num = (code: number) => {
      for (let i = 1; i < lines.length - 1; i += 2) if (Number(lines[i]?.trim()) === code) return Number(lines[i + 1]?.trim());
      return undefined;
    };
    if (type === 'POLYLINE') cur = num(8) === layer ? [] : null;
    else if (type === 'VERTEX' && cur) cur.push({ x: num(10)!, y: num(20)! });
    else if (type === 'SEQEND' && cur) { if (cur.length > 1) out.push(cur); cur = null; }
    else if (type === 'LINE' && num(8) === layer) out.push([{ x: num(10)!, y: num(20)! }, { x: num(11)!, y: num(21)! }]);
  }
  return out;
}

const capHeight = (pts: readonly Point[]) => {
  const first = pts[0]!, end = pts[pts.length - 1]!, base = sub(end, first), baseLen = Math.hypot(base.x, base.y);
  return Math.max(...pts.map((p) => Math.abs(cross(base, sub(p, first))) / baseLen));
};

test('F4 암홀: 공개 원형 11개 중 2개만 열리고 나머지 9개는 원인에 맞는 이유로 거절한다', () => {
  const refused: readonly (readonly [string, RegExp])[] = [
    ['MEN_CLASSIC_TEE.DXF', /내부선의 용도를 알 수 없어/],
    ['GMX1416S18_AAMA.DXF', /래글런 몸판/],
    ['A232F4ORU001.dxf', /래글런 몸판/],
    ['GMH2446F17_INCLALLOWANCE_AAMA.DXF', /완성선이 따로 있어/],
    ['GMH1006F18_AAMA.DXF', /외곽선이 스스로 겹쳐/],
    ['GLX4802S19_AAMA.DXF', /하의에는 암홀이 없습니다/],
    ['ORILEGWB_AAMA.DXF', /앞판과 뒤판을 찾을 수 없습니다/],
    ['clo-pattern.dxf', /앞판과 뒤판을 찾을 수 없습니다/],
    ['clo2-pattern.dxf', /앞판과 뒤판을 찾을 수 없습니다/],
  ];
  for (const [file, pattern] of refused) {
    const res = engine.preview(openConfirmed(file), { kind: 'change-armhole', basis: 'depth', mm: 3 });
    expect(res).toMatchObject({ ok: false, error: { message: expect.stringMatching(pattern) } });
  }
  for (const file of ['SS17_M_POLO_REG_ASTM.DXF', 'GMX1016S18_AAMA.DXF']) {
    expect(engine.preview(openConfirmed(file, '50'), { kind: 'change-armhole', basis: 'depth', mm: 3 }).ok).toBe(true);
  }
});

test.each([
  ['SS17_M_POLO_REG_ASTM.DXF', 'SS17_M POLO REG FR', 'SS17_M POLO REG BK', ['SS17_M POLO REG SL1'], 'depth', 3, true],
  ['SS17_M_POLO_REG_ASTM.DXF', 'SS17_M POLO REG FR', 'SS17_M POLO REG BK', ['SS17_M POLO REG SL1'], 'depth', -3, true],
  ['SS17_M_POLO_REG_ASTM.DXF', 'SS17_M POLO REG FR', 'SS17_M POLO REG BK', ['SS17_M POLO REG SL1'], 'depth', 5, false],
  ['SS17_M_POLO_REG_ASTM.DXF', 'SS17_M POLO REG FR', 'SS17_M POLO REG BK', ['SS17_M POLO REG SL1'], 'girth', 5, true],
  ['SS17_M_POLO_REG_ASTM.DXF', 'SS17_M POLO REG FR', 'SS17_M POLO REG BK', ['SS17_M POLO REG SL1'], 'girth', -10, false],
  ['GMX1016S18_AAMA.DXF', 'GMX1016S18FR', 'GMX1016S18BK', ['GMX1016S18SS', 'GMX1016S18SS1'], 'depth', 2, true],
  ['GMX1016S18_AAMA.DXF', 'GMX1016S18FR', 'GMX1016S18BK', ['GMX1016S18SS', 'GMX1016S18SS1'], 'depth', 5, false],
  ['GMX1016S18_AAMA.DXF', 'GMX1016S18FR', 'GMX1016S18BK', ['GMX1016S18SS', 'GMX1016S18SS1'], 'girth', 5, true],
  ['GMX1016S18_AAMA.DXF', 'GMX1016S18FR', 'GMX1016S18BK', ['GMX1016S18SS', 'GMX1016S18SS1'], 'girth', -5, false],
] as const)('%s (%s): DXF 좌표에서 옆선·이세·고정부·노치·이음각·바꾸지 않은 블록을 직접 확인한다', (file, frName, bkName, sleeves, basis, mm, expectSleeve) => {
  const source = templateText(file);
  const session = openConfirmed(file, '50');
  const res = unwrap(engine.preview(session, { kind: 'change-armhole', basis, mm }));
  const saved = unwrap(engine.exportDxf(res.after));

  const readPiece = (name: string) => {
    const p = session.pattern.pieces.find((x) => x.name === name)!;
    const o0 = dxfOutline(source, `${name}_50`), o1 = dxfOutline(saved, `${name}_50`);
    const sm = readSeams(p)!;
    const map = (pts: readonly Point[]) => pts.map((pt) => findIdx(o0, pt));
    return { p, o0, o1, sm, map };
  };
  const fr = readPiece(frName), bk = readPiece(bkName);
  const pick = (o: readonly Point[], idx: readonly number[]) => idx.map((i) => o[i]!);

  const frSide = fr.map(fr.sm.sides[0]!.points), bkSide = bk.map(bk.sm.sides[0]!.points);
  const frArm = fr.map(fr.sm.armholes[0]!.points), bkArm = bk.map(bk.sm.armholes[0]!.points);
  const sideDiffBefore = polyLen(pick(bk.o0, bkSide)) - polyLen(pick(fr.o0, frSide));
  const sideDiffAfter = polyLen(pick(bk.o1, bkSide)) - polyLen(pick(fr.o1, frSide));
  expect(Math.abs(sideDiffAfter - sideDiffBefore)).toBeLessThan(0.002);

  // Shoulder, neck, center, hem, grainline stay fixed
  for (const body of [fr, bk]) {
    const armAndSide = [...body.sm.armholes[0]!.points, ...body.sm.sides[0]!.points];
    const onMovable = (pt: Point) => armAndSide.some((rp) => dist(pt, rp) < 0.05);
    const fixedIdx = [...body.map(body.sm.shoulders[0]!.points), ...body.map(body.sm.neck!.points),
      ...body.o0.map((pt, i) => (onMovable(pt) ? -1 : i)).filter((i) => i >= 0)];
    for (const i of fixedIdx) expect(dist(body.o0[i]!, body.o1[i]!)).toBeLessThan(0.001);
    const g0 = coordinates(splitBlock(source, `${body.p.name}_50`).text, 7);
    const g1 = coordinates(splitBlock(saved, `${body.p.name}_50`).text, 7);
    g0.forEach((pt, i) => expect(dist(pt, g1[i]!)).toBeLessThan(0.001));
  }

  // Sleeve check: auto-matched keeps ease & cap height & cuff <= 5 deg; unmatched stays byte-identical with warning
  const armBefore = polyLen(pick(fr.o0, frArm)) + polyLen(pick(bk.o0, bkArm));
  const armAfter = polyLen(pick(fr.o1, frArm)) + polyLen(pick(bk.o1, bkArm));
  expect(res.armhole!.sleeveCap !== null).toBe(expectSleeve);
  if (!expectSleeve) {
    expect(res.warnings.some((w) => w.includes('소매산은 함께 고치지 못했습니다'))).toBe(true);
    for (const sn of sleeves) expect(splitBlock(saved, `${sn}_50`).text === splitBlock(source, `${sn}_50`).text).toBe(true);
  } else {
    for (const sn of sleeves) {
      const sl = readPiece(sn);
      const cap = sl.map(sl.sm.cap!.points);
      const easeBefore = polyLen(pick(sl.o0, cap)) - armBefore;
      const easeAfter = polyLen(pick(sl.o1, cap)) - armAfter;
      expect(Math.abs(easeAfter - easeBefore)).toBeLessThan(0.01);
      expect(Math.abs(capHeight(pick(sl.o1, cap)) - capHeight(pick(sl.o0, cap)))).toBeLessThan(0.002);
      // Cuff corners fixed and total cuff joint angle change <= 5 degrees
      const common = (a: readonly Point[], b: readonly Point[]) => a.find((p) => b.some((q) => dist(p, q) < 0.05))!;
      const other = (a: readonly Point[], p: Point) => (dist(a[0]!, p) < 0.05 ? a[a.length - 1]! : a[0]!);
      const u0 = findIdx(sl.o0, common(sl.sm.cap!.points, sl.sm.sides[0]!.points));
      const c0 = findIdx(sl.o0, other(sl.sm.sides[0]!.points, sl.o0[u0]!));
      const u1 = findIdx(sl.o0, common(sl.sm.cap!.points, sl.sm.sides[1]!.points));
      const c1 = findIdx(sl.o0, other(sl.sm.sides[1]!.points, sl.o0[u1]!));
      expect(dist(sl.o0[c0]!, sl.o1[c0]!)).toBeLessThan(0.001);
      expect(dist(sl.o0[c1]!, sl.o1[c1]!)).toBeLessThan(0.001);
      const cuffSum = (o: readonly Point[]) =>
        (Math.acos(dot(unit(sub(o[c1]!, o[c0]!)), unit(sub(o[u0]!, o[c0]!))))
          + Math.acos(dot(unit(sub(o[c0]!, o[c1]!)), unit(sub(o[u1]!, o[c1]!))))) * 180 / Math.PI;
      expect(Math.abs(cuffSum(sl.o1) - cuffSum(sl.o0))).toBeLessThanOrEqual(5.05);
    }
  }

  // All notches on modified pieces stay on the Layer 1 outline, and unchanged blocks & other sizes stay byte-identical
  for (const name of [frName, bkName, ...(expectSleeve ? sleeves : [])]) {
    const o1 = dxfOutline(saved, `${name}_50`);
    for (const pt of coordinates(splitBlock(saved, `${name}_50`).text, 4)) {
      expect(pointToPolyDist(pt, o1)).toBeLessThan(0.01);
    }
  }
  const touched = new Set<string>([frName, bkName, ...(expectSleeve ? sleeves : [])]);
  for (const piece of session.pattern.pieces) {
    if (!touched.has(piece.name)) {
      expect(splitBlock(saved, `${piece.name}_50`).text === splitBlock(source, `${piece.name}_50`).text).toBe(true);
    }
    expect(splitBlock(saved, `${piece.name}_48`).text === splitBlock(source, `${piece.name}_48`).text).toBe(true);
  }
});

test('F4 암홀: 가로 도면(90·180·270°), 한도 경계(깊이 10mm, 둘레 20mm와 5%), 다른 사이즈(42·58·70)를 확인한다', () => {
  const ss17Src = templateText('SS17_M_POLO_REG_ASTM.DXF');
  const ss17 = openConfirmed('SS17_M_POLO_REG_ASTM.DXF', '50');
  const ref = unwrap(engine.exportDxf(unwrap(engine.preview(ss17, { kind: 'change-armhole', basis: 'depth', mm: 3 })).after));
  for (const turns of [1, 2, 3]) {
    const turned = unwrap(engine.open(rotated(ss17Src, turns), { size: '50' }));
    const got = unwrap(engine.exportDxf(unwrap(engine.preview(turned, { kind: 'change-armhole', basis: 'depth', mm: 3 })).after));
    const expected = rotated(ref, turns);
    for (const piece of ss17.pattern.pieces) {
      const gPts = dxfOutline(got, `${piece.name}_50`), ePts = dxfOutline(expected, `${piece.name}_50`);
      gPts.forEach((p, i) => expect(dist(p, ePts[i]!)).toBeLessThan(0.002));
    }
  }

  for (const bad of [
    { kind: 'change-armhole', basis: 'depth', mm: 0 },
    { kind: 'change-armhole', basis: 'depth', mm: NaN },
    { kind: 'change-armhole', basis: 'depth', mm: 10.001 },
    { kind: 'change-armhole', basis: 'depth', mm: -10.001 },
    { kind: 'change-armhole', basis: 'girth', mm: 20.001 },
    { kind: 'change-armhole', basis: 'girth', mm: -20.001 },
  ] as ArmholeAdjustment[]) {
    expect(engine.preview(ss17, bad).ok).toBe(false);
  }
  expect(engine.preview(ss17, { kind: 'change-armhole', basis: 'depth', mm: 10 }).ok).toBe(true);
  expect(engine.preview(ss17, { kind: 'change-armhole', basis: 'depth', mm: -10 }).ok).toBe(true);

  // 5% girth limit on 0.65x scaled SS17 (girth ~334.85mm -> 5% = 16.74mm < 20mm)
  const scaled = ss17Src.replace(/(^ *(?:10|20|11|21)\r?\n)(-?\d+(?:\.\d+)?)/gm, (_, code, val) => `${code}${(Number(val) * 0.65).toFixed(4)}`);
  const small = unwrap(engine.open(scaled, { size: '50' }));
  expect(engine.preview(small, { kind: 'change-armhole', basis: 'girth', mm: 16.6 }).ok).toBe(true);
  expect(engine.preview(small, { kind: 'change-armhole', basis: 'girth', mm: 16.9 })).toMatchObject({
    ok: false, error: { message: expect.stringContaining('원래 길이의 5%') },
  });

  // Other sizes (42, 58, 70)
  for (const file of ['SS17_M_POLO_REG_ASTM.DXF', 'GMX1016S18_AAMA.DXF']) {
    for (const size of ['42', '58', '70']) {
      expect(engine.preview(openConfirmed(file, size), { kind: 'change-armhole', basis: 'depth', mm: 5 }).ok).toBe(true);
      expect(engine.preview(openConfirmed(file, size), { kind: 'change-armhole', basis: 'girth', mm: -5 }).ok).toBe(true);
    }
  }
});

test('품·소매통 수정이 열린 원형은 내부선이 벌어지지 않고, GMH1006 소매와 MEN_CLASSIC_TEE는 안전하게 거절한다', () => {
  const allowed: readonly (readonly [string, 'body' | 'sleeve', string])[] = [
    ['SS17_M_POLO_REG_ASTM.DXF', 'body', 'SS17_M POLO REG FR'],
    ['SS17_M_POLO_REG_ASTM.DXF', 'body', 'SS17_M POLO REG BK'],
    ['SS17_M_POLO_REG_ASTM.DXF', 'sleeve', 'SS17_M POLO REG SL1'],
    ['GMX1016S18_AAMA.DXF', 'body', 'GMX1016S18FR'],
    ['GMX1016S18_AAMA.DXF', 'body', 'GMX1016S18BK'],
    ['GMX1016S18_AAMA.DXF', 'sleeve', 'GMX1016S18SS'],
    ['GMX1016S18_AAMA.DXF', 'sleeve', 'GMX1016S18SS1'],
    ['GMX1416S18_AAMA.DXF', 'sleeve', 'GMX1416S18SS'],
    ['GMX1416S18_AAMA.DXF', 'sleeve', 'GMX1416S18SS1'],
  ];
  for (const [file, part, pieceName] of allowed) {
    const source = templateText(file);
    const session = openConfirmed(file, '50');
    for (const mm of [5, -5, 10, -10]) {
      const result = engine.preview(session, { kind: 'change-width', part, basis: 'piece', mm, pieces: [{ pieceName, copies: 1 }] });
      // Since 85028a6 a sleeve width change is refused when its cap would miss the armhole by more than 2mm.
      if (file.startsWith('GMX1416') && Math.abs(mm) === 10) {
        expect(result).toMatchObject({ ok: false, error: { message: expect.stringContaining('기준인 2mm') } });
        continue;
      }
      // A fixed cuff can exceed the maker's 5° limit at the underarm or cuff.
      if (part === 'sleeve' && ((file.startsWith('SS17') && mm === -10) || (file.startsWith('GMX1016') && Math.abs(mm) === 10))) {
        expect(result).toMatchObject({ ok: false, error: { message: expect.stringMatching(/소매통.*이음각.*기준\(5°\)/) } });
        continue;
      }
      const saved = unwrap(engine.exportDxf(unwrap(result).after));
      if (part === 'sleeve') expect(cuffMovement(source, saved, session, pieceName)).toBeLessThanOrEqual(0.01);
      const id = `${pieceName}_50`;
      const o0 = dxfOutline(source, id), o1 = dxfOutline(saved, id);
      const l0 = [...layerLines(splitBlock(source, id).text, 8), ...layerLines(splitBlock(source, id).text, 85)];
      const l1 = [...layerLines(splitBlock(saved, id).text, 8), ...layerLines(splitBlock(saved, id).text, 85)];
      l0.forEach((line0, idx) => {
        const line1 = l1[idx]!;
        for (const end of [0, line0.length - 1]) {
          const d0 = pointToPolyDist(line0[end]!, o0), d1 = pointToPolyDist(line1[end]!, o1);
          if (d0 <= 0.5) expect(d1 - d0).toBeLessThan(0.05);
        }
      });
      for (let i = 0; i < l0.length; i++) {
        for (let j = i + 1; j < l0.length; j++) {
          for (const ei of [0, l0[i]!.length - 1]) {
            for (const ej of [0, l0[j]!.length - 1]) {
              const g0 = dist(l0[i]![ei]!, l0[j]![ej]!), g1 = dist(l1[i]![ei]!, l1[j]![ej]!);
              if (g0 <= 0.5) expect(g1 - g0).toBeLessThan(0.05);
            }
          }
        }
      }
    }
  }

  const gmh = openConfirmed('GMH1006F18_AAMA.DXF', '50');
  expect(engine.preview(gmh, { kind: 'change-width', part: 'sleeve', basis: 'piece', mm: 5, pieces: [{ pieceName: 'GMH1006FSL', copies: 1 }] })).toMatchObject({
    ok: false, error: { message: expect.stringContaining('내부선의 용도를 알 수 없어') },
  });
  const tee = openConfirmed('MEN_CLASSIC_TEE.DXF', '50');
  expect(engine.preview(tee, { kind: 'change-width', part: 'sleeve', basis: 'piece', mm: 5, pieces: [{ pieceName: 'REGULAR TEESL1', copies: 1 }] }).ok).toBe(false);
});
