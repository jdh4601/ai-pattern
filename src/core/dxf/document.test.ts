import { block, dxf, line, unwrap } from '../sample';
import { counts, fixture, privateTest } from '../private-fixtures';
import { movePoints, parseDxf, serializeDxf } from './document';

privateTest.each(Object.keys(counts))('%s round trips byte for byte', prefix => {
  const source = fixture(prefix);
  expect(serializeDxf(unwrap(parseDxf(source))) === source).toBe(true);
});

test('updates only changed coordinate tokens in the chosen block', () => {
  const fields = line(8, [1, 2], [3, 4]);
  const source = dxf([...block('P', 'M', fields), ...block('P', 'S', fields)])
    .replace('1.0000\r\n', '   1.0000 \n').replace('4.0000', '4.0000E+00') + '\n';
  const doc = unwrap(parseDxf(source));
  const updated = movePoints(doc, doc.blocks[0]!, p => ({ x: p.x + 1, y: p.y + 2 }));
  expect(serializeDxf(updated)).toBe(source.replace('4.0000E', '6.0000E')
    .replace('3.0000', '4.0000').replace('2.0000', '4.0000').replace('1.0000', '2.0000'));
  expect(serializeDxf(doc)).toBe(source);
});

test.each([
  ['empty', ''],
  ['non-numeric group code', 'bad'],
  ['negative group code', '-1\nEOF\n'],
  ['odd line count', '0\nEOF\n0'],
  ['missing EOF', dxf(block('P', 'M', line(1, [0, 0], [1, 1]))).replace('0\r\nEOF', '')],
  ['trailing entity after EOF', dxf(block('P', 'M', line(1, [0, 0], [1, 1]))) + '\r\n0\r\nTEXT\r\n1\r\nx'],
  ['zero blocks', '0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF'],
  ['unclosed block', '0\nBLOCK\n2\nP\n0\nEOF'],
  ['nested block', dxf([0, 'BLOCK', 2, 'A', 0, 'BLOCK', 2, 'B', 0, 'ENDBLK', 0, 'ENDBLK'])],
  ['nameless block', dxf([0, 'BLOCK', 0, 'ENDBLK'])],
  ['vertex outside polyline', dxf(block('P', 'M', [0, 'VERTEX', 8, 1, 10, 0, 20, 0]))],
  ['nested polyline', dxf(block('P', 'M', [0, 'POLYLINE', 8, 1, 0, 'POLYLINE', 8, 1, 0, 'SEQEND']))],
  ['unclosed polyline', dxf(block('P', 'M', [0, 'POLYLINE', 8, 1, 0, 'VERTEX', 8, 1, 10, 0, 20, 0]))],
  ['NaN coordinate', dxf(block('P', 'M', [0, 'POINT', 8, 2, 10, 'NaN', 20, 1]))],
  ['Infinity coordinate', dxf(block('P', 'M', [0, 'POINT', 8, 2, 10, 'Infinity', 20, 1]))],
  ['-Infinity coordinate', dxf(block('P', 'M', [0, 'POINT', 8, 2, 10, '-Infinity', 20, 1]))],
  ['missing Y coordinate', dxf(block('P', 'M', [0, 'POINT', 8, 2, 10, 1]))],
  ['LINE missing end vertex', dxf(block('P', 'M', [0, 'LINE', 8, 1, 10, 0, 20, 0]))],
])('rejects malformed DXF (%s)', (_name, source) => {
  expect(parseDxf(source)).toMatchObject({ ok: false, error: { code: 'invalid-dxf' } });
});

test.each([
  ['LF', '\n'],
  ['CR', '\r'],
  ['CRLF', '\r\n'],
])('round trips %s line endings byte for byte', (_label, eol) => {
  const source = dxf(block('P', 'M', line(1, [0, 0], [5, 5]))).replaceAll('\r\n', eol) + eol + eol;
  expect(serializeDxf(unwrap(parseDxf(source)))).toBe(source);
});

test('preserves trailing 0xa0 UTF-8 bytes, undecodable bytes, and colons in TEXT labels', () => {
  const utf8Go = Buffer.from('고', 'utf8').toString('latin1'); // ea b3 a0
  const rawUndecodable = '\x80\x81';
  const source = dxf([
    ...block(utf8Go, 'M', line(1, [0, 0], [1, 1])),
    ...block(rawUndecodable, 'M', line(1, [0, 0], [1, 1])),
  ]).replace('Style Name: Demo', 'Style Name: A:B:C');
  const doc = unwrap(parseDxf(source));
  expect(doc.styleName).toBe('A:B:C');
  expect(doc.blocks[0]?.name).toBe('고');
  expect(doc.blocks[1]?.name).toBe(rawUndecodable);
});

test('formats scientific notation and leaves sub-1e-9 unchanged coordinates untouched', () => {
  const source = dxf(block('P', 'M', line(8, [1, 2], [3, 4])))
    .replace('1.0000', '1.00e-02')
    .replace('3.0000', '3.00E+02')
    .replace('4.0000', '4.00E+120');
  const doc = unwrap(parseDxf(source));
  const updated = movePoints(doc, doc.blocks[0]!, (p) =>
    p.y === 2 ? { x: p.x + 0.02, y: p.y + 1e-12 } : { x: p.x + 100, y: p.y });
  const text = serializeDxf(updated);
  expect(text).toContain('3.0000e-02');
  expect(text).toContain('2.0000'); // untouched (< 1e-9)
  expect(text).toContain('4.000000E+02');
  expect(text).toContain('4.00E+120');
});

test('writes a changed coordinate with a very large or very small exponent', () => {
  const source = dxf(block('P', 'M', line(8, [1, 2], [3, 4]))).replace('4.0000', '4.00E+120').replace('3.0000', '3.00E-120');
  const doc = unwrap(parseDxf(source));
  const moved = movePoints(doc, doc.blocks[0]!, (p) => ({ x: p.x === 3e-120 ? 5 : p.x, y: p.y === 4e120 ? 5e120 : p.y }));
  const [path] = unwrap(parseDxf(serializeDxf(moved))).blocks[0]!.paths;
  expect(path?.points[1]?.x).toBeCloseTo(5, 6);
  expect((path?.points[1]?.y ?? 0) / 5e120).toBeCloseTo(1, 6);
});

test('a point near zero in scientific notation can be moved', () => {
  const doc = unwrap(parseDxf(dxf(block('P', 'M', line(8, [1, 2], [3, 4]))).replace('3.0000', '1.2246E-22')));
  const text = serializeDxf(movePoints(doc, doc.blocks[0]!, (p) => (p.x < 1 ? { x: p.x - 5.25, y: p.y } : p)));
  expect(text).toContain('-5.250000000E+00');
  expect(unwrap(parseDxf(text)).blocks[0]!.paths[0]?.points[1]?.x).toBe(-5.25);
});

test('never writes -0.0000 for tiny negative coordinates and preserves + sign on non-negative results', () => {
  const source = dxf(block('P', 'M', line(8, [1, 2], [3, 4])))
    .replace('1.0000', '+1.0000')
    .replace('2.0000', '+2.0000');
  const doc = unwrap(parseDxf(source));
  const updated = movePoints(doc, doc.blocks[0]!, (p) =>
    p.x === 1 ? { x: -1e-8, y: -2 } : { x: -1e-8, y: p.y });
  const text = serializeDxf(updated);
  expect(text).not.toContain('-0.0000');
  expect(text).toContain('+0.0000');
  expect(text).toContain('-2.0000');
  expect(text).not.toContain('+-2.0000');
});
