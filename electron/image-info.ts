import type { AttachmentContent } from '../src/ai/attachments';

type MediaType = Extract<AttachmentContent, { kind: 'image' }>['mediaType'];
export interface ImageInfo { mediaType: MediaType; width: number; height: number }

const ascii = (data: Buffer, start: number, end: number): string => data.toString('latin1', start, end);

/** SOF markers hold the size. C4, C8 and CC share the range but mean something else. */
const isFrameHeader = (marker: number): boolean => marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
/** Markers without a 2-byte length field: TEM (0x01) and RST0..RST7 / SOI (0xD0..0xD8). */
const isStandaloneMarker = (marker: number): boolean => marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8);

const readJpeg = (data: Buffer): ImageInfo | null => {
  let at = 2;
  while (at + 1 < data.length && data[at] === 0xff) {
    const marker = data.readUInt8(at + 1);
    if (marker === 0xff) { at += 1; continue; }
    if (isStandaloneMarker(marker)) { at += 2; continue; }
    if (marker === 0xd9 || marker === 0xda) return null;
    if (isFrameHeader(marker)) {
      if (at + 9 > data.length) return null;
      return { mediaType: 'image/jpeg', width: data.readUInt16BE(at + 7), height: data.readUInt16BE(at + 5) };
    }
    if (at + 4 > data.length) return null;
    const length = data.readUInt16BE(at + 2);
    if (length < 2) return null;
    at += 2 + length;
  }
  return null;
};

const readWebp = (data: Buffer): ImageInfo | null => {
  const mediaType = 'image/webp';
  switch (ascii(data, 12, 16)) {
    case 'VP8X': return { mediaType, width: data.readUIntLE(24, 3) + 1, height: data.readUIntLE(27, 3) + 1 };
    case 'VP8 ': return { mediaType, width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
    case 'VP8L': {
      const bits = data.readUInt32LE(21);
      return { mediaType, width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    default: return null;
  }
};

const readRawInfo = (data: Buffer): ImageInfo | null => {
  if (data.length >= 24 && data.readUInt32BE(0) === 0x89504e47) {
    return { mediaType: 'image/png', width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  }
  if (data.length >= 10 && /^GIF8[79]a$/.test(ascii(data, 0, 6))) {
    return { mediaType: 'image/gif', width: data.readUInt16LE(6), height: data.readUInt16LE(8) };
  }
  if (data.length >= 30 && ascii(data, 0, 4) === 'RIFF' && ascii(data, 8, 12) === 'WEBP') return readWebp(data);
  if (data.length >= 4 && data.readUInt16BE(0) === 0xffd8) return readJpeg(data);
  return null;
};

/** Goes by the content, because the API rejects an image whose declared type is wrong. */
export const readImageInfo = (data: Buffer): ImageInfo | null => {
  const info = readRawInfo(data);
  return info && info.width > 0 && info.height > 0 ? info : null;
};
