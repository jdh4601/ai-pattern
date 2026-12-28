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

test.each(['', 'bad', '0\nBLOCK\n0\nEOF', dxf(block('P', 'M', [0, 'POINT', 8, 2, 10, 'NaN', 20, 1]))])(
  'rejects malformed DXF', source => {
    expect(parseDxf(source)).toMatchObject({ ok: false, error: { code: 'invalid-dxf' } });
  },
);
