import type Anthropic from '@anthropic-ai/sdk';

import type { AiError } from '../shared/ai';
import { err, ok } from '../shared/result';
import type { Result } from '../shared/result';

export type AttachmentContent =
  | { kind: 'image'; name: string; mediaType: Anthropic.Base64ImageSource['media_type']; data: Uint8Array }
  | { kind: 'pdf'; name: string; data: Uint8Array }
  | { kind: 'text'; name: string; text: string }
  /** `summary` is the measurement text that is sent in place of the DXF source. */
  | { kind: 'dxf'; name: string; summary: string };

/** `message` is Korean copy that can be shown to the user, without a file path. */
export type ReadAttachment = (id: string) => Promise<Result<AttachmentContent, { message: string }>>;

export interface SentAttachments {
  blocks: Anthropic.ContentBlockParam[];
  /** What was sent as text, by attachment id. */
  texts: ReadonlyMap<string, string>;
}

const unreadable = (detail: string): Result<never, AiError> =>
  err({ code: 'attachment-unreadable', message: `첨부에 문제가 있어 보내지 않았습니다. ${detail}` });

const isEmpty = (content: AttachmentContent): boolean => {
  if (content.kind === 'text') return content.text.trim() === '';
  if (content.kind === 'dxf') return content.summary.trim() === '';
  return content.data.byteLength === 0;
};

const toBase64 = (data: Uint8Array): string =>
  Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('base64');

const toPlainText = (data: string): Anthropic.DocumentBlockParam =>
  ({ type: 'document', source: { type: 'text', media_type: 'text/plain', data } });

const toContentBlock = (content: AttachmentContent): Anthropic.ContentBlockParam => {
  switch (content.kind) {
    case 'image':
      return { type: 'image', source: { type: 'base64', media_type: content.mediaType, data: toBase64(content.data) } };
    case 'pdf':
      return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: toBase64(content.data) } };
    case 'text':
      return toPlainText(content.text);
    case 'dxf':
      return toPlainText(content.summary);
  }
};

const textOf = (content: AttachmentContent): string | null => {
  if (content.kind === 'text') return content.text;
  return content.kind === 'dxf' ? content.summary : null;
};

const KIND_LABELS: Readonly<Record<AttachmentContent['kind'], string>> = {
  image: '이미지', pdf: 'PDF', text: '텍스트', dxf: 'DXF 치수 요약',
};

const LABEL_ID = /^첨부 자료 id=("(?:[^"\\]|\\.)*")/;

/** Precedes every attachment, so that the model can refer to it. */
const labelOf = (id: string, { name, kind }: AttachmentContent): string =>
  `첨부 자료 id=${JSON.stringify(id)} 이름=${JSON.stringify(name)} 종류=${KIND_LABELS[kind]}`;

/** Reads the id back from a label. null for any other text. */
export const idFromLabel = (label: string): string | null => {
  const id = LABEL_ID.exec(label)?.[1];
  return id === undefined ? null : JSON.parse(id) as string;
};

const readOne = async (id: string, read: ReadAttachment): Promise<Result<SentAttachments, AiError>> => {
  try {
    const result = await read(id);
    if (!result.ok) return unreadable(result.error.message);
    if (isEmpty(result.value)) return unreadable(`${result.value.name}: 내용이 비어 있습니다.`);
    const text = textOf(result.value);
    return ok({
      blocks: [{ type: 'text', text: labelOf(id, result.value) }, toContentBlock(result.value)],
      texts: new Map(text === null ? [] : [[id, text]]),
    });
  } catch {
    // The thrown error may contain a local path, so it is not passed on.
    return unreadable('파일을 확인한 뒤 다시 보내 주세요.');
  }
};

/** Fails as a whole when any attachment cannot be read. */
export const readAttachments = async (
  ids: readonly string[], read: ReadAttachment,
): Promise<Result<SentAttachments, AiError>> => {
  const results = await Promise.all(ids.map((id) => readOne(id, read)));
  const failure = results.find((result) => !result.ok);
  if (failure) return failure;
  const sent = results.flatMap((result) => (result.ok ? [result.value] : []));
  return ok({
    blocks: sent.flatMap(({ blocks }) => blocks),
    texts: new Map(sent.flatMap(({ texts }) => [...texts])),
  });
};
