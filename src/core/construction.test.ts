import type { EdgeRole, OpenOptions, PatternSession, PieceRole } from '../shared/pattern';
import { patternEngine as engine } from './index';
import { parseDxf } from './dxf/document';
import { length, paths } from './geometry';
import { fixture, privateTest } from './private-fixtures';
import { block, garment, line, point, poly, unwrap } from './sample';

const match = { kind: 'match-collar' } as const;
const raise = { kind: 'raise-front-neck', mm: 5 } as const;

function rejected(session: PatternSession, code = 'edges-unidentified') {
  expect(session.measurements).toMatchObject({ error: { code } });
  expect(engine.preview(session, match).ok).toBe(false);
  expect(engine.exportDxf(session).ok).toBe(false);
}

privateTest('raglan sleeve contributions cannot be treated as a set-in sleeve', () => {
  rejected(unwrap(engine.open(fixture('GMX1416'))));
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
