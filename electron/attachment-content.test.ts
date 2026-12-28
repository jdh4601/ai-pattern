import { checkSize, loadContent, payloadBytes } from './attachment-content';
import { readImageInfo } from './image-info';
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

it.each([
  ['0x10 png', 'a.png', pngBytes(0, 10)],
  ['10x0 png', 'a.png', pngBytes(10, 0)],
  ['0x0 gif', 'a.gif', gif(0, 0)],
  ['0x10 jpeg', 'a.jpg', jpeg(0, 10)],
])('rejects zero-dimension %s', (_label, name, data) => {
  expect(readImageInfo(data)).toBeNull();
  expect(load(name, data)).toMatchObject({ ok: false, error: expect.stringContaining('읽지 못했습니다') });
});

it('handles JPEG standalone markers (RST/TEM), 0xff padding, DHT skip, SOS/EOI stop, and malformed length < 2', () => {
  // SOI (ff d8) + TEM (ff 01) + RST0 (ff d0) + padding (ff ff) + DHT (ff c4, len 4) + SOF0 (ff c0, 32x24)
  const withStandalone = Buffer.from([
    0xff, 0xd8,
    0xff, 0x01,
    0xff, 0xd0,
    0xff, 0xff, 0xc4, 0x00, 0x04, 0x00, 0x00,
    0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x18, 0x00, 0x20, 0x03, 0, 0, 0, 0,
  ]);
  expect(readImageInfo(withStandalone)).toEqual({ mediaType: 'image/jpeg', width: 32, height: 24 });

  // SOS (ff da) before any SOF must stop and return null.
  const sosFirst = Buffer.from([0xff, 0xd8, 0xff, 0xda, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0, 10, 0, 10]);
  expect(readImageInfo(sosFirst)).toBeNull();

  // Segment length < 2 must fail safely instead of looping or reading bogus offsets.
  const badLen = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x01, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0, 10, 0, 10]);
  expect(readImageInfo(badLen)).toBeNull();
});

it('reads GIF87a, WebP VP8/VP8L, exact 8000x8000 boundary, and rejects unknown WebP chunks', () => {
  const gif87 = Buffer.alloc(16);
  gif87.write('GIF87a', 'latin1');
  gif87.writeUInt16LE(12, 6);
  gif87.writeUInt16LE(34, 8);
  expect(readImageInfo(gif87)).toEqual({ mediaType: 'image/gif', width: 12, height: 34 });

  const vp8 = Buffer.alloc(32);
  vp8.write('RIFF', 0, 'latin1');
  vp8.write('WEBPVP8 ', 8, 'latin1');
  vp8.writeUInt16LE(100, 26);
  vp8.writeUInt16LE(200, 28);
  expect(readImageInfo(vp8)).toEqual({ mediaType: 'image/webp', width: 100, height: 200 });

  const vp8l = Buffer.alloc(32);
  vp8l.write('RIFF', 0, 'latin1');
  vp8l.write('WEBPVP8L', 8, 'latin1');
  vp8l.writeUInt32LE((64 - 1) | ((32 - 1) << 14), 21);
  expect(readImageInfo(vp8l)).toEqual({ mediaType: 'image/webp', width: 64, height: 32 });

  const vp8z = Buffer.alloc(32);
  vp8z.write('RIFF', 0, 'latin1');
  vp8z.write('WEBPVP8Z', 8, 'latin1');
  expect(readImageInfo(vp8z)).toBeNull();

  expect(load('max.png', pngBytes(8000, 8000)).ok).toBe(true);
});

it('checks exact ±1 byte size limits, PDF header offset 1024, UTF-16BE, and broken DXF', () => {
  expect(checkSize('image', 0).ok).toBe(false);
  expect(checkSize('image', 7_500_000).ok).toBe(true);
  expect(checkSize('image', 7_500_001).ok).toBe(false);
  expect(checkSize('pdf', 90_000_000).ok).toBe(true);
  expect(checkSize('pdf', 90_000_001).ok).toBe(false);
  expect(checkSize('text', 2_000_000).ok).toBe(true);
  expect(checkSize('text', 2_000_001).ok).toBe(false);
  expect(checkSize('dxf', 50_000_000).ok).toBe(true);
  expect(checkSize('dxf', 50_000_001).ok).toBe(false);

  expect(load('ok.pdf', Buffer.concat([Buffer.alloc(1000, 0x20), Buffer.from('%PDF-1.7')])).ok).toBe(true);
  expect(load('late.pdf', Buffer.concat([Buffer.alloc(1025, 0x20), Buffer.from('%PDF-1.7')])).ok).toBe(false);

  // UTF-16BE BOM (0xfe 0xff) for 'AB'
  expect(loadContent('be.txt', Buffer.from([0xfe, 0xff, 0x00, 0x41, 0x00, 0x42])))
    .toMatchObject({ ok: true, value: { kind: 'text', text: 'AB' } });
  expect(load('bad.dxf', 'not a dxf').ok).toBe(false);
});
