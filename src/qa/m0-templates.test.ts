import { pieceStates } from '../app/piece-states';
import { patternEngine as engine } from '../core';
import { unwrap } from '../core/sample';
import { grainReversed, rotated, templateText } from '../core/testing-templates';
import type { OpenOptions } from '../shared/pattern';
import { coordinates, splitBlock } from './m0-dxf';

// File axes and sizes are known from the original patterns, independent of the reported direction.
const templates = [
  ['A232F4ORU001.dxf', 'L-AMX1408F22-SL_selffabric_1', 'y', 1, ['A36']],
  ['GLX4802S19_AAMA.DXF', 'GLX4802SLS', 'x', 1, ['36', '26', '52']],
  ['GMH1006F18_AAMA.DXF', 'GMH1006FBK', 'x', 1, ['50', '42', '70']],
  ['GMX1016S18_AAMA.DXF', 'GMX1016S18BK', 'x', 1, ['50', '42', '70']],
  ['GMX1416S18_AAMA.DXF', 'GMX1416S18FR', 'x', 1, ['50', '42', '70']],
  ['MEN_CLASSIC_TEE.DXF', 'REGULAR TEEBK', 'x', 25.4, ['50', '42', '70']],
  ['ORILEGWB_AAMA.DXF', 'ORILEG WB LL', 'x', 1, ['36', '26', '52']],
  ['SS17_M_POLO_REG_ASTM.DXF', 'SS17_M POLO REG BK', 'x', 1, ['50', '42', '70']],
  ['clo-pattern.dxf', '11', 'y', 1, ['M']],
  ['clo2-pattern.dxf', '11', 'y', 10, ['M']],
] as const;
const separate = 'GMH2446F17_INCLALLOWANCE_AAMA.DXF';

function inspect(before: string, after: string, id: string, axis: 'x' | 'y', scale: number) {
  const a = splitBlock(before, id), b = splitBlock(after, id);
  expect(a.rest === b.rest).toBe(true); // includes every other size
  expect(coordinates(a.text, 7)).toHaveLength(2);
  expect(coordinates(b.text, 7)).toEqual(coordinates(a.text, 7));
  const across = axis === 'x' ? 'y' : 'x';
  for (const layer of [1, 4]) {
    const old = coordinates(a.text, layer), next = coordinates(b.text, layer);
    if (layer === 1) expect(old.length).toBeGreaterThan(0);
    expect(next.map(p => p[across])).toEqual(old.map(p => p[across]));
    const moves = next.map((p, i) => (p[axis] - old[i]![axis]) * scale);
    expect(Math.min(...moves)).toBeGreaterThanOrEqual(-20.001);
    expect(Math.max(...moves)).toBeLessThanOrEqual(0.001);
    if (layer === 4) expect(moves.every(d => Math.min(Math.abs(d), Math.abs(d + 20)) < 0.001)).toBe(true);
  }
  const [start, end] = [a, b].map(({ text }) => coordinates(text, 1).map(p => p[axis] * scale));
  const top = Math.max(...start!), hem = Math.min(...start!);
  expect(Math.max(...end!)).toBeCloseTo(top, 3);
  expect(Math.min(...end!)).toBeCloseTo(hem - 20, 3);
  return top - hem;
}

test.each(templates)('%s — 기장 +20mm, 원래 축·식서·노치·다른 사이즈 보존', (file, name, axis, scale, sizes) => {
  const source = templateText(file);
  const units: OpenOptions = scale === 10 ? { units: 'cm' } : {};
  const lengths = sizes.map(size => {
    const id = name + '_' + size;
    // Nothing in these files says what the piece is, so the user confirms its direction first.
    const isUnnamed = file.startsWith('ORILEG') || file.startsWith('clo');
    const options: OpenOptions = { size, ...units, ...(isUnnamed ? { pieceUp: { [id]: axis === 'x' ? 'right' : 'up' } } : {}) };
    const session = unwrap(engine.open(source, options));
    const edit = unwrap(engine.preview(session, { kind: 'change-length', mm: 20, pieceNames: [name] }));
    const saved = unwrap(engine.exportDxf(edit.after));
    const length = inspect(source, saved, id, axis, scale);
    if (size === sizes[0]) expect(coordinates(splitBlock(saved, id).text, 4).length).toBeGreaterThan(0);
    const reopened = unwrap(engine.open(saved, { ...units, size }));
    const values = reopened.pattern.pieces.find(p => p.id === id)!.outline.map(p => p[axis]);
    const actual = Math.max(...values) - Math.min(...values);
    expect(actual).toBeCloseTo(length + 20, 2);
    if (name === '11') expect(length).toBeCloseTo(703.21686, 4);
    return { length, actual };
  });
  if (lengths.length === 3) {
    const [, small, large] = lengths;
    expect(large!.actual - small!.actual).toBeCloseTo(large!.length - small!.length, 2);
  }
});

test('별도 완성선이 있는 원형은 열 조각 모두 이유를 제시하고 재단선과 완성선을 그대로 둔다', () => {
  const source = templateText(separate);
  const session = unwrap(engine.open(source));
  const rows = pieceStates(engine, session);
  expect(rows).toHaveLength(10);
  for (const { piece, changes, reason } of rows) {
    expect(changes).toHaveLength(0);
    expect(reason).toMatch(/시접|카라/);
    expect(engine.preview(session, { kind: 'change-length', pieceNames: [piece.name], mm: -10 }).ok).toBe(false);
  }
  const block = splitBlock(source, 'GMH2446F17FA_50').text;
  const x = (layer: number) => Math.min(...coordinates(block, layer).map(p => p.x));
  const allowance = Math.abs(x(1) - x(14));
  expect(allowance).toBeCloseTo(10, 3);
  expect(session.source === source).toBe(true);
});

test.each(['GMX1016S18_AAMA.DXF', 'SS17_M_POLO_REG_ASTM.DXF'])('%s 기존 목·카라 수정 세 가지', file => {
  const original = unwrap(engine.open(templateText(file)));
  for (const adjustment of [{ kind: 'raise-front-neck', mm: 5 }, { kind: 'narrow-neck', mm: 5 }, { kind: 'match-collar' }] as const) {
    const edited = unwrap(engine.preview(original, adjustment));
    const saved = unwrap(engine.exportDxf(edited.after));
    const read = unwrap(unwrap(engine.open(saved)).measurements);
    const old = unwrap(original.measurements);
    if (adjustment.kind === 'match-collar') expect(Math.abs(read.neckTotal - read.collarLength)).toBeLessThan(0.1);
    else if (adjustment.kind === 'raise-front-neck') expect(old.frontNeckDepth - read.frontNeckDepth).toBeCloseTo(5, 1);
    else expect(old.frontNeckWidth - read.frontNeckWidth).toBeCloseTo(5, 1);
  }
});

test.each([...templates.map(([file, , axis]) => ({ file, axis })), { file: separate, axis: 'x' }])(
  '$file — 4회전 × 식서 양방향에서 몸판·소매·바지의 위쪽을 틀리게 허용하지 않는다', ({ file, axis }) => {
    const options: OpenOptions = file.startsWith('clo2') ? { units: 'cm' } : {};
    const axes = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
    for (const turn of [0, 1, 2, 3]) {
      const source = rotated(templateText(file), turn);
      const [x, y] = axes[(turn + Number(axis === 'y')) % 4]!;
      for (const text of [source, grainReversed(source)]) {
        const { pieces } = unwrap(engine.open(text, options)).pattern;
        for (const p of pieces) {
          if (!p.canChangeLength || /Pattern2D|AMX1CO| WB WB$|FRN$|FNR$|(?:CU|YP|YL|IX|IY)$/.test(p.name)) continue;
          expect(p.up!.x * x + p.up!.y * y).toBeGreaterThan(0.99);
        }
      }
    }
  },
);
