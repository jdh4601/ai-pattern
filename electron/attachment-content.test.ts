import { loadContent, payloadBytes } from './attachment-content';
import { pngBytes } from './testing';
import { garment } from '../src/core/sample';

const load = (name: string, data: Buffer | string) => loadContent(name, Buffer.from(data));

const jpeg = (width: number, height: number): Buffer => Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc2, 0x00, 0x0b, 0x08,
  height >> 8, height & 255, width >> 8, width & 255, 0x03, 0, 0, 0, 0,
]);
const gif = (width: number, height: number): Buffer => {
  const data = Buffer.alloc(20);
  data.write('GIF89a', 'latin1');
  data.writeUInt16LE(width, 6);
  data.writeUInt16LE(height, 8);
  return data;
};
const webp = (width: number, height: number): Buffer => {
  const data = Buffer.alloc(40);
  data.write('RIFF', 0, 'latin1');
  data.write('WEBPVP8X', 8, 'latin1');
  data.writeUIntLE(width - 1, 24, 3);
  data.writeUIntLE(height - 1, 27, 3);
  return data;
};

it.each([
  ['a.png', pngBytes(10, 20), 'image/png'], ['a.JPG', jpeg(10, 20), 'image/jpeg'],
  ['a.gif', gif(10, 20), 'image/gif'], ['a.webp', webp(10, 20), 'image/webp'],
  ['actually-png.jpg', pngBytes(10, 20), 'image/png'],
])('reads the type of %s from its content', (name, data, mediaType) => {
  expect(load(name, data)).toMatchObject({ ok: true, value: { kind: 'image', name, mediaType } });
});

it.each([
  ['png', pngBytes(8001, 10)], ['jpg', jpeg(10, 8001)], ['gif', gif(9000, 10)], ['webp', webp(8001, 10)],
])('rejects a %s that is longer than the API allows', (extension, data) => {
  expect(load(`a.${extension}`, data)).toMatchObject({ ok: false, error: expect.stringContaining('8,000') });
});

it('rejects images above 10MB in base64', () => {
  expect(load('a.png', pngBytes(10, 10, 7_500_000)).ok).toBe(true);
  expect(load('a.png', pngBytes(10, 10, 7_500_001))).toMatchObject({ ok: false, error: expect.stringContaining('7.5MB') });
});

it('reads PDFs and rejects other content with a PDF name', () => {
  expect(load('a.pdf', '%PDF-1.7 ...')).toMatchObject({ value: { kind: 'pdf' } });
  expect(load('a.pdf', 'hello')).toMatchObject({ ok: false });
});

it('reads UTF-8, UTF-16 and Korean Windows text', () => {
  expect(load('a.txt', '\uFEFF앞목')).toMatchObject({ value: { kind: 'text', text: '앞목' } });
  expect(loadContent('a.csv', Buffer.from('\uFEFF앞목', 'utf16le'))).toMatchObject({ value: { text: '앞목' } });
  expect(loadContent('a.md', Buffer.from([0xbe, 0xd5, 0xb8, 0xf1]))).toMatchObject({ value: { text: '앞목' } });
});

it('rejects binary data named as text, oversized text and empty files', () => {
  expect(loadContent('a.txt', Buffer.from([0, 1, 2]))).toMatchObject({ ok: false });
  expect(load('a.txt', 'x'.repeat(2_000_001))).toMatchObject({ ok: false, error: expect.stringContaining('2MB') });
  expect(load('a.txt', ' \n')).toMatchObject({ ok: false, error: expect.stringContaining('비어') });
});

it('turns a DXF into a summary and does not count its size', () => {
  const content = load('a.dxf', garment());
  expect(content).toMatchObject({ value: { kind: 'dxf', summary: expect.stringContaining('목둘레 전체') } });
  expect(payloadBytes('dxf', 50_000_000)).toBe(0);
  expect(payloadBytes('pdf', 10)).toBe(10);
});

it('rejects other types', () => {
  expect(load('a.heic', 'x')).toMatchObject({ ok: false, error: expect.stringContaining('지원하지 않는') });
});
