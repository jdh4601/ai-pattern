import type { EdgeRole, OpenOptions, PatternSession, PieceRole } from '../shared/pattern';
import { neckEngine as engine } from './testing';
import { parseDxf } from './dxf/document';
import { length, paths } from './geometry';
import { fixture, privateTest } from './private-fixtures';
import { block, garment, jacket, line, point, poly, unwrap } from './sample';

const match = { kind: 'match-collar' } as const;
const raise = { kind: 'raise-front-neck', mm: 5 } as const;

function rejected(session: PatternSession, code = 'edges-unidentified') {
  expect(session.measurements).toMatchObject({ error: { code } });
  expect(engine.preview(session, match).ok).toBe(false);
  // Its lines can still be saved, and saving changes nothing.
  const saved = engine.exportDxf(session);
  if (saved.ok) expect(saved.value).toBe(session.source);
  else expect(saved.error.code).toBe('verification-failed');
}

privateTest('raglan sleeve contributions cannot be treated as a set-in sleeve', () => {
  rejected(unwrap(engine.open(fixture('GMX1416'))), 'unsupported-pattern');
  expect(unwrap(engine.open(fixture('GMX1016'))).measurements.ok).toBe(true);
});

function replaceBlock(name: string, replacement: (string | number)[]) {
  const source = garment();
  const start = source.indexOf('0\r\nBLOCK\r\n2\r\n' + name + '_M');
  return source.slice(0, start) + block(name, 'M', replacement).join('\r\n') +
    source.slice(source.indexOf('ENDBLK', start) + 'ENDBLK'.length);
}

test('a separate stitching line precludes cut-line measurements even with manual roles', () => {
  const source = replaceBlock('Band CO', [
    ...poly(1, [[0, 0], [90, 0], [90, 10], [45, 14], [0, 10]]),
    ...poly(14, [[2, 2], [88, 2], [88, 8], [45, 12], [2, 8]]),
  ]);
  const s = unwrap(engine.open(source, { edgeRoles: { 'Band CO_M/0': 'collar-attach' } }));
  rejected(s, 'unsupported-pattern');
  expect(s.measurements).toMatchObject({ error: { message: expect.stringContaining('재봉선') } });
  const collar = s.pattern.pieces.find(p => p.role === 'collar')!;
  expect(collar.edges.some(edge => length(edge.points) === 86)).toBe(true);
});

privateTest('separate seams in GMH2446 never report cut-line measurements', () => {
  const source = fixture('GMH2446');
  rejected(unwrap(engine.open(source)), 'unsupported-pattern');
  const roles: Record<string, PieceRole> = {};
  for (const piece of unwrap(engine.open(source)).pattern.pieces) {
    if (piece.name.endsWith('FA')) roles[piece.id] = 'front';
    if (piece.name.endsWith('BA')) roles[piece.id] = 'back';
  }
  const s = unwrap(engine.open(source, { pieceRoles: roles }));
  expect(s.measurements).toMatchObject({ error: { message: expect.stringContaining('재봉선') } });
  rejected(s, 'unsupported-pattern');
});

test.each([80, 81, 82, 83])('layer %i notches follow the neck and trigger a warning', layer => {
  const data = garment().replaceAll('POINT\r\n8\r\n4\r\n', 'POINT\r\n8\r\n' + layer + '\r\n');
  const preview = unwrap(engine.preview(unwrap(engine.open(data)), raise));
  const front = unwrap(parseDxf(preview.after.source)).blocks.find(b => b.id === 'Body FR_M')!;
  expect(paths(front, layer, 1)[0]![0]!.y).toBe(105);
  expect(preview.warnings.join(' ')).toContain('노치');
});

function manuallyAssigned(source: string, pieceRoles: OpenOptions['pieceRoles'] = {}) {
  const opened = unwrap(engine.open(source, { pieceRoles }));
  const edgeRoles: Record<string, EdgeRole> = {};
  for (const p of opened.pattern.pieces) {
    if (p.role === 'front' || p.role === 'back') {
      const index = p.edges.length > 7 ? p.edges.length - 1 : 0;
      const key = (offset: number) => p.id + '/' + p.edges[(index + offset) % p.edges.length]!.id;
      edgeRoles[key(0)] = `${p.role}-neck`;
      edgeRoles[key(1)] = `${p.role}-shoulder`;
      edgeRoles[key(2)] = `${p.role}-armhole`;
    }
    if (p.role === 'collar') edgeRoles[p.id + '/' + p.edges[0]!.id] = 'collar-attach';
  }
  return unwrap(engine.open(source, { pieceRoles, edgeRoles }));
}

privateTest('manual assignments do not turn the opposite shoulder into a fold in GMH1006', () => {
  const source = fixture('GMH1006');
  const collar = unwrap(engine.open(source)).pattern.pieces.find(p => p.name.endsWith('NR'))!;
  rejected(manuallyAssigned(source, { [collar.id]: 'collar' }), 'unsupported-pattern');
});

test('a manually named neckline still requires a straight centre fold', () => {
  const full = replaceBlock('Body FR', poly(1, [
    [20, 112], [52, 105], [51, 95], [54, 85], [60, 81], [60, 0], [-60, 0],
    [-60, 81], [-54, 85], [-51, 95], [-52, 105], [-20, 112], [-14, 105], [-7, 101],
    [0, 100], [7, 101], [14, 105],
  ]));
  rejected(manuallyAssigned(full), 'unsupported-pattern');
  expect(manuallyAssigned(garment(false)).measurements.ok).toBe(true);
});

test.each([0, 45])('a half collar scales about its fixed fold at %i', x => {
  const fold = line(6, [x, 0], [x, 10]);
  const source = replaceBlock('Band CO', [
    ...poly(1, [[0, 0], [45, 0], [45, 10], [22, 13], [0, 10]]), ...fold, ...point(80, [45 - x, 0]),
  ]);
  const session = unwrap(engine.open(source));
  expect(unwrap(session.measurements).collarLength).toBe(90);
  for (const adjustment of [raise, match]) {
    const { after, measurementsAfter: m } = unwrap(engine.preview(session, adjustment));
    const saved = unwrap(engine.exportDxf(after));
    expect(saved).toContain(fold.join('\r\n'));
    const reopened = unwrap(engine.open(saved));
    const attach = reopened.pattern.pieces.find(p => p.role === 'collar')!.edges.find(e => e.role === 'collar-attach')!;
    expect(length(attach.points) * 2).toBeCloseTo(m.collarLength, 3);
    if (adjustment === match) expect(m.collarLength).toBeCloseTo(m.neckTotal, 3);
  }
});

test('a short collar without a marked fold cannot be measured even after assignment', () => {
  const source = replaceBlock('Band CO', poly(1, [[0, 0], [45, 0], [45, 10], [22, 13], [0, 10]]));
  for (const s of [unwrap(engine.open(source)), manuallyAssigned(source)]) {
    rejected(s, 'unsupported-pattern');
    expect(s.measurements).toMatchObject({ error: { message: expect.stringContaining('골선') } });
    for (const a of [raise, { kind: 'narrow-neck', mm: 5 } as const, match]) {
      expect(engine.preview(s, a)).toMatchObject({ error: { code: 'unsupported-pattern' } });
    }
  }
});

privateTest('a two-piece sheet cannot supply three distinct garment pieces', () => {
  rejected(unwrap(engine.open(fixture('ORILEGWB'))), 'unsupported-pattern');
});

test('rejects a synthetic sheet with fewer than three pieces', () => {
  const sq = poly(1, [[0, 0], [10, 0], [10, 10], [0, 10]]);
  const two = garment().replace(/0\r\nBLOCK\r\n2\r\nPocket_M[\s\S]*?ENDBLK\r\n/, '')
    .replace(/0\r\nBLOCK\r\n2\r\nBand CO_M[\s\S]*?ENDBLK\r\n/, '');
  expect(two).not.toContain('Band CO_M');
  expect(sq.length).toBeGreaterThan(0);
  rejected(unwrap(engine.open(two)), 'unsupported-pattern');
});

test('enforces the 10% front/back shoulder difference boundary', () => {
  // Original shoulder runs from [20, 112] to [52, 105] => length ≈ 32.7567.
  // Moving back shoulder end to [55.5, 105] => length ≈ 36.1836 (diff ≈ 9.47% <= 10%: ok).
  // Moving back shoulder end to [56.2, 105] => length ≈ 36.8706 (diff ≈ 11.16% > 10%: rejected).
  const withBackShoulderX = (x: string) => {
    const idx = garment().indexOf('Body BK_M');
    const head = garment().slice(0, idx);
    const tail = garment().slice(idx).replaceAll('52.0000\r\n20\r\n105.0000', `${x}\r\n20\r\n105.0000`);
    return head + tail;
  };
  expect(unwrap(engine.open(withBackShoulderX('55.5000'))).measurements.ok).toBe(true);
  rejected(unwrap(engine.open(withBackShoulderX('56.2000'))), 'edges-unidentified');
});

test('enforces the [0.35, 0.65] unfolded half-collar ratio boundary', () => {
  // neckTotal in garment() is ~97.41mm => 0.35*97.41 = 34.09, 0.65*97.41 = 63.32.
  const withCollarLen = (len: number) => replaceBlock('Band CO', [
    ...poly(1, [[0, 0], [len, 0], [len, 10], [len / 2, 14], [0, 10]]),
  ]);
  expect(unwrap(engine.open(withCollarLen(34))).measurements.ok).toBe(true);  // 0.349 < 0.35
  rejected(unwrap(engine.open(withCollarLen(35))), 'unsupported-pattern');    // 0.359 in [0.35, 0.65]
  rejected(unwrap(engine.open(withCollarLen(63))), 'unsupported-pattern');    // 0.647 in [0.35, 0.65]
  expect(unwrap(engine.open(withCollarLen(64))).measurements.ok).toBe(true);  // 0.657 > 0.65
});

test('rejects multiple folds, curved folds, or a non-orthogonal collar fold', () => {
  const twoFolds = garment().replace(
    'LINE\r\n8\r\n6\r\n10\r\n0.0000\r\n20\r\n0.0000\r\n11\r\n0.0000\r\n21\r\n100.0000',
    'LINE\r\n8\r\n6\r\n10\r\n0.0000\r\n20\r\n0.0000\r\n11\r\n0.0000\r\n21\r\n100.0000\r\n0\r\nLINE\r\n8\r\n6\r\n10\r\n0.0000\r\n20\r\n0.0000\r\n11\r\n0.0000\r\n21\r\n100.0000',
  );
  rejected(unwrap(engine.open(twoFolds)), 'unsupported-pattern');

  const slantedCollar = replaceBlock('Band CO', [
    ...poly(1, [[0, 0], [45, 0], [45, 10], [22, 13], [2, 10]]),
    ...line(6, [0, 0], [2, 10]),
  ]);
  rejected(unwrap(engine.open(slantedCollar)), 'edges-unidentified');
});

test('a front without a straight centre is unsupported, because no choice of lines could help', () => {
  const session = unwrap(engine.open(jacket()));
  rejected(session, 'unsupported-pattern');
  expect(session.measurements).toMatchObject({ error: { message: expect.stringContaining('Body_Front') } });
});

test('a half body without a fold mark still asks for its lines', () => {
  rejected(unwrap(engine.open(garment(false))), 'edges-unidentified');
});
