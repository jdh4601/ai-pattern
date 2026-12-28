import path from 'node:path';

import type { AttachmentContent } from '../src/ai/attachments';
import type { AttachmentInfo } from '../src/shared/ai';
import { err, ok } from '../src/shared/result';
import type { Result } from '../src/shared/result';
import { summarizeDxf } from './dxf-summary';
import { readImageInfo } from './image-info';

export type AttachmentKind = AttachmentInfo['kind'];

export const EXTENSIONS = {
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp'],
  pdf: ['pdf'],
  text: ['txt', 'md', 'csv'],
  dxf: ['dxf'],
} as const satisfies Record<AttachmentKind, readonly string[]>;

export const kindOf = (fileName: string): AttachmentKind | null => {
  const extension = path.extname(fileName).slice(1).toLowerCase();
  const kinds = Object.keys(EXTENSIONS) as AttachmentKind[];
  return kinds.find((kind) => (EXTENSIONS[kind] as readonly string[]).includes(extension)) ?? null;
};

/**
 * The API takes 10MB per image and 128MB per request, both counted in base64, which adds a third.
 * Text is limited by the context window, and a DXF only has to be small enough to parse quickly.
 * https://platform.claude.com/docs/en/build-with-claude/vision#request-limits
 */
export const REQUEST_LIMIT = 90_000_000;
export const DXF_LIMIT = 50_000_000;
const LIMITS: Readonly<Record<AttachmentKind, { bytes: number; message: string }>> = {
  image: { bytes: 7_500_000, message: '이미지는 7.5MB까지 보낼 수 있습니다.' },
  pdf: { bytes: REQUEST_LIMIT, message: 'PDF는 90MB까지 보낼 수 있습니다.' },
  text: { bytes: 2_000_000, message: '텍스트 파일은 2MB까지 보낼 수 있습니다.' },
  dxf: { bytes: DXF_LIMIT, message: 'DXF는 50MB까지 첨부할 수 있습니다.' },
};
const MAX_IMAGE_EDGE = 8000;

/** What the file adds to the request. A DXF is replaced by a short summary. */
export const payloadBytes = (kind: AttachmentKind, bytes: number): number => (kind === 'dxf' ? 0 : bytes);

/** Can be called before the file is read. The error is Korean copy. */
export const checkSize = (kind: AttachmentKind, bytes: number): Result<void, string> => {
  if (bytes === 0) return err('파일이 비어 있습니다.');
  return bytes > LIMITS[kind].bytes ? err(LIMITS[kind].message) : ok(undefined);
};

const decodeWith = (encoding: string, data: Buffer): string | null => {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(data);
  } catch {
    return null; // The bytes are not valid in this encoding, so the next one is tried.
  }
};

/** Excel on Korean Windows saves CSV as EUC-KR. */
const decodeText = (data: Buffer): string | null => {
  const hasUtf16Mark = data.length >= 2 && [0xfffe, 0xfeff].includes(data.readUInt16BE(0));
  const encodings = hasUtf16Mark ? [data[0] === 0xff ? 'utf-16le' : 'utf-16be'] : ['utf-8', 'euc-kr'];
  const text = encodings.reduce<string | null>((found, encoding) => found ?? decodeWith(encoding, data), null);
  return text?.includes('\0') ? null : text;
};

const loadImage = (name: string, data: Buffer): Result<AttachmentContent, string> => {
  const info = readImageInfo(data);
  if (!info) return err('PNG, JPG, GIF, WebP 이미지로 읽지 못했습니다.');
  if (Math.max(info.width, info.height) > MAX_IMAGE_EDGE) return err('이미지의 가로와 세로는 8,000픽셀까지 보낼 수 있습니다.');
  return ok({ kind: 'image', name, mediaType: info.mediaType, data });
};

/** Checks the file and turns it into what the AI receives. The error is Korean copy without the file name. */
export const loadContent = (name: string, data: Buffer): Result<AttachmentContent, string> => {
  const kind = kindOf(name);
  if (!kind) return err('지원하지 않는 형식입니다.');
  const size = checkSize(kind, data.length);
  if (!size.ok) return size;
  switch (kind) {
    case 'image': return loadImage(name, data);
    case 'pdf':
      // The header may follow a few stray bytes.
      return data.subarray(0, 1024).includes('%PDF-') ? ok({ kind, name, data }) : err('PDF로 읽지 못했습니다.');
    case 'text': {
      const text = decodeText(data);
      if (text === null) return err('텍스트로 읽지 못했습니다.');
      return text.trim() === '' ? err('파일이 비어 있습니다.') : ok({ kind, name, text });
    }
    case 'dxf': {
      const summary = summarizeDxf(data.toString('latin1'));
      return summary.ok ? ok({ kind, name, summary: summary.value }) : summary;
    }
  }
};
