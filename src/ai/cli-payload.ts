import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import type Anthropic from '@anthropic-ai/sdk';

import type { AiError } from '../shared/ai';
import { err, ok } from '../shared/result';
import type { Result } from '../shared/result';
import { aiError } from './errors';
import type { PdfExtractor } from './pdf';
import type { ModelRequest } from './request';

const IMAGE_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp',
};

const ATTACHMENT_ID_PATTERN = /^첨부 자료 id=("(?:[^"\\]|\\.)*")/;

export interface PreparedPayload {
  prompt: string;
  schemaPath: string;
  images: string[];
}

/** Strict JSON Schema (OpenAI / Gemini CLI) forbids sibling keywords next to `$ref` and requires `type` on `const`/`enum`. */
export const normalizeSchema = (schema: Record<string, unknown>): Record<string, unknown> => {
  const defs = (schema.$defs ?? {}) as Record<string, unknown>;
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (!node || typeof node !== 'object') return node;
    const obj = node as Record<string, unknown>;
    if (typeof obj.$ref === 'string' && obj.$ref.startsWith('#/$defs/')) {
      const target = walk(defs[obj.$ref.slice('#/$defs/'.length)]) as Record<string, unknown>;
      const { $ref: _ref, ...rest } = obj;
      return { ...target, ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, walk(v)])) };
    }
    const { $defs: _defs, ...rest } = obj;
    const out = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, walk(v)]));
    if (!('type' in out) && typeof out.const === 'string') out.type = 'string';
    if (!('type' in out) && Array.isArray(out.enum) && out.enum.every((item) => typeof item === 'string')) {
      out.type = 'string';
    }
    return out;
  };
  return walk(schema) as Record<string, unknown>;
};

const attachmentIdFrom = (parts: readonly string[]): string | null => {
  const match = ATTACHMENT_ID_PATTERN.exec(parts.at(-1) ?? '');
  if (!match?.[1]) return null;
  try {
    return JSON.parse(match[1]) as string;
  } catch {
    return null;
  }
};

const appendBlock = async (
  block: Anthropic.ContentBlockParam, tempDir: string, parts: string[], images: string[],
  readPdf: PdfExtractor, onExtractedText: ModelRequest['onExtractedText'], signal: AbortSignal | undefined,
  includeImagePaths: boolean,
): Promise<Result<void, AiError>> => {
  if (block.type === 'text') {
    parts.push(block.text);
    return ok(undefined);
  }
  if (block.type === 'image' && block.source.type === 'base64') {
    const ext = IMAGE_EXTENSIONS[block.source.media_type] ?? 'png';
    const file = path.join(tempDir, `image-${images.length + 1}.${ext}`);
    await writeFile(file, Buffer.from(block.source.data, 'base64'));
    images.push(file);
    parts.push(includeImagePaths ? `[첨부 이미지 #${images.length}: ${file}]` : `[첨부 이미지 #${images.length}]`);
    return ok(undefined);
  }
  if (block.type === 'document' && block.source.type === 'text') {
    parts.push(block.source.data);
    return ok(undefined);
  }
  if (block.type === 'document' && block.source.type === 'base64' && block.source.media_type === 'application/pdf') {
    const attachmentId = attachmentIdFrom(parts);
    const extracted = await readPdf(Buffer.from(block.source.data, 'base64'), tempDir, `pdf-${images.length + 1}`, signal);
    if (!extracted.ok) return extracted;
    const pageTexts: string[] = [];
    for (const page of extracted.value.pages) {
      images.push(page.imagePath);
      const text = page.text.trim();
      if (text) pageTexts.push(text);
      const label = includeImagePaths
        ? `[PDF ${page.pageNumber}쪽 — 첨부 이미지 #${images.length}: ${page.imagePath}]`
        : `[PDF ${page.pageNumber}쪽 — 첨부 이미지 #${images.length}]`;
      parts.push(`${label}${text ? `\n${text}` : ''}`);
    }
    if (attachmentId && pageTexts.length > 0) onExtractedText?.(attachmentId, pageTexts.join('\n'));
    return ok(undefined);
  }
  return err(aiError('attachment-unreadable', '지원하지 않는 첨부 형식입니다.'));
};

export const preparePayload = async (
  request: ModelRequest, tempDir: string, readPdf: PdfExtractor, signal: AbortSignal | undefined,
  includeImagePaths = false,
): Promise<Result<PreparedPayload, AiError>> => {
  const schemaPath = path.join(tempDir, 'schema.json');
  await writeFile(schemaPath, JSON.stringify(normalizeSchema(request.format.schema)));
  const parts: string[] = [`[시스템 지시]\n${request.system}\n\n[사용자 요청]`];
  const images: string[] = [];
  for (const block of request.content) {
    const step = await appendBlock(block, tempDir, parts, images, readPdf, request.onExtractedText, signal, includeImagePaths);
    if (!step.ok) return step;
  }
  return ok({ prompt: `${parts.join('\n\n')}\n`, schemaPath, images });
};
