import { patternEngine as engine } from './index';
import { block, garment, line, poly, unwrap } from './sample';
import { isSimple } from './validation';

const narrow = { kind: 'narrow-neck', mm: 5 } as const;

test.each([
  ['METRIC', '.', 4], ['ENGLISH', '.0', 5], ['METRIC', '.00000000', 8],
] as const)('changed %s coordinates retain at least the necessary precision (%s)', (units, suffix, min) => {
  const source = garment(true, units).replaceAll('.0000', suffix);
  const original = source.split('\r\n');
  const after = unwrap(engine.preview(unwrap(engine.open(source)), narrow)).after;
  const saved = unwrap(engine.exportDxf(after));
  const changed = saved.split('\r\n').filter((v, i) => v !== original[i]);
  expect(changed.length).toBeGreaterThan(0);
  expect(changed.every(v => (v.split('.')[1]?.length ?? 0) >= min)).toBe(true);
  const reference = unwrap(engine.open(garment(true, units).replaceAll('.0000', '.00000000')));
  const expected = unwrap(engine.preview(reference, narrow)).measurementsAfter;
  expect(unwrap(unwrap(engine.open(saved)).measurements).neckTotal).toBeCloseTo(expected.neckTotal, 2);
});

function insert(name: string, groups: (number | string)[]) {
  const text = block(name, 'M', groups).join('\r\n');
  const source = garment().replace('0\r\nENDSEC', text + '\r\n0\r\nENDSEC');
  return { source, text };
}

test.each([0, 0.001, 0.01])('joins reversed lines and gaps of %s mm', gap => {
  const { source } = insert('Label', [
    ...line(1, [5, 0], [0, 0]), ...line(1, [5 + gap, 0], [5, 4]),
    ...line(1, [0, 4], [5, 4]), ...line(1, [0, 4], [0, 0]),
  ]);
  const session = unwrap(engine.open(source));
  expect(session.pattern.pieces.find(p => p.name === 'Label')?.edges).toHaveLength(4);
});

test('an accessory with two contours is omitted from the drawing and preserved on disk', () => {
  const { source, text } = insert('Label', [
    ...poly(1, [[0, 0], [5, 0], [5, 4], [0, 4]]),
    ...poly(1, [[1, 1], [2, 1], [2, 2], [1, 2]]),
  ]);
  const session = unwrap(engine.open(source));
  expect(session.pattern.pieces.some(p => p.name === 'Label')).toBe(false);
  expect(unwrap(engine.exportDxf(unwrap(engine.preview(session, narrow)).after))).toContain(text);
});

test('a gap over tolerance names the failing main piece', () => {
  const { source } = insert('Label', poly(1, [[0, 0], [2, 0], [2, 2], [0, 0.011]], false));
  const result = engine.open(source, { pieceRoles: { Label_M: 'front', 'Body FR_M': 'other' } });
  expect(result).toMatchObject({ error: { code: 'invalid-geometry', message: expect.stringContaining('Label') } });
});

test.each([true, false])('untagged blocks form a single size, sample size supplied: %s', sample => {
  let source = garment().replace(/0\r\nBLOCK\r\n2\r\nBody FR_L[\s\S]*?ENDBLK\r\n/, '')
    .replaceAll('SIZE: M', '');
  if (!sample) source = source.replace('Sample Size: M', '');
  const session = unwrap(engine.open(source));
  expect(session.pattern.sizes).toEqual([session.pattern.size]);
  expect(session.pattern.size).toBeTruthy();
  if (sample) expect(session.pattern.size).toBe('M');
  const after = unwrap(engine.preview(session, narrow)).after;
  expect(unwrap(engine.exportDxf(after))).not.toContain('SIZE:');
});

test('checks 8000 segments within a second and detects a distant crossing', () => {
  const ring = Array.from({ length: 8000 }, (_, i) => ({
    x: 200 * Math.cos(i * Math.PI / 4000), y: 200 * Math.sin(i * Math.PI / 4000),
  }));
  const start = performance.now();
  expect(isSimple([...ring, ring[0]!])).toBe(true);
  expect(performance.now() - start).toBeLessThan(1000);
  [ring[40], ring[4100]] = [ring[4100]!, ring[40]!];
  expect(isSimple([...ring, ring[0]!])).toBe(false);
});

const utf8 = (text: string) => new TextEncoder().encode(text).reduce((s, byte) => s + String.fromCharCode(byte), '');
const korean = garment().replaceAll('Body FR', '앞판').replaceAll('Body BK', '뒤판')
  .replaceAll('Band CO', '카라').replace('Demo', '폴로');

test.each([
  ['UTF-8', utf8(korean), '카라'],
  ['UTF-8 BOM', utf8('\uFEFF' + korean), '카라'],
  ['EUC-KR', korean.replaceAll('앞판', '\xbe\xd5\xc6\xc7').replaceAll('뒤판', '\xb5\xda\xc6\xc7')
    .replaceAll('카라', '\xbf\xa1\xb8\xae').replace('폴로', '\xc6\xfa\xb7\xce'), '에리'],
])('%s labels are readable while the original bytes survive editing', (_, source, collar) => {
  const s = unwrap(engine.open(source!));
  expect(s.pattern.styleName).toBe('폴로');
  expect(s.pattern.pieces.filter(p => p.role !== 'other').map(p => [p.name, p.role]))
    .toEqual([[collar, 'collar'], ['앞판', 'front'], ['뒤판', 'back']]);
  expect(unwrap(engine.exportDxf(s))).toBe(source);
  const edited = unwrap(engine.exportDxf(unwrap(engine.preview(s, narrow)).after));
  const stripNumbers = (value: string) => value.replace(/-?\d+\.\d+/g, '#');
  expect(stripNumbers(edited)).toBe(stripNumbers(source!));
});

test('names the main piece whose dense outline fails validation', () => {
  const source = garment().replace('84\r\n70\r\n1', '84\r\n70\r\n0');
  const session = unwrap(engine.open(source));
  for (const result of [engine.preview(session, narrow), engine.exportDxf(session)]) {
    expect(result).toMatchObject({ error: { message: expect.stringContaining('Band CO') } });
  }
});
