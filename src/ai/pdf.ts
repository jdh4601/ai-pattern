import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { z } from 'zod';

import type { AiError } from '../shared/ai';
import { err, ok } from '../shared/result';
import type { Result } from '../shared/result';
import { aiError } from './errors';

const execFileAsync = promisify(execFile);

export const MAX_PDF_PAGES = 20;
const PAGE_IMAGE_MAX_EDGE = 1200;
const PDF_TIMEOUT_MS = 60_000;

export interface PdfPage { pageNumber: number; text: string; imagePath: string }
export interface ExtractedPdf { pages: readonly PdfPage[] }
export type PdfExtractor = (
  data: Uint8Array, outDir: string, prefix: string, signal?: AbortSignal,
) => Promise<Result<ExtractedPdf, AiError>>;

const JXA_SCRIPT = `
ObjC.import("Foundation");
ObjC.import("PDFKit");
ObjC.import("AppKit");

function run(argv) {
  const pdfPath = argv[0];
  const outDir = argv[1];
  const prefix = argv[2];
  const maxPages = Number(argv[3]);
  const maxEdge = Number(argv[4]);
  const url = $.NSURL.fileURLWithPath(pdfPath);
  const doc = $.PDFDocument.alloc.initWithURL(url);
  if (!doc || doc.isNil()) return JSON.stringify({ status: "unreadable" });
  if (Boolean(doc.isLocked)) return JSON.stringify({ status: "locked" });
  const count = Number(doc.pageCount);
  if (!Number.isInteger(count) || count <= 0) return JSON.stringify({ status: "unreadable" });
  if (count > maxPages) return JSON.stringify({ status: "too-many-pages", count });

  const pages = [];
  for (let i = 0; i < count; i += 1) {
    const page = doc.pageAtIndex(i);
    const raw = page.string;
    const text = raw && !raw.isNil() ? ObjC.unwrap(raw) : "";
    const thumb = page.thumbnailOfSizeForBox($.NSMakeSize(maxEdge, maxEdge), $.kPDFDisplayBoxMediaBox);
    const tiff = thumb && !thumb.isNil() ? thumb.TIFFRepresentation : null;
    if (!tiff || tiff.isNil()) return JSON.stringify({ status: "unreadable" });
    const rep = $.NSBitmapImageRep.imageRepWithData(tiff);
    const png = rep && !rep.isNil() ? rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $()) : null;
    if (!png || png.isNil()) return JSON.stringify({ status: "unreadable" });
    const imagePath = outDir + "/" + prefix + "-page-" + (i + 1) + ".png";
    if (!png.writeToFileAtomically(imagePath, true)) return JSON.stringify({ status: "unreadable" });
    pages.push({ pageNumber: i + 1, text, imagePath });
  }
  return JSON.stringify({ status: "ok", pages });
}
`;

const outputSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('ok'),
    pages: z.array(z.object({ pageNumber: z.number(), text: z.string(), imagePath: z.string() })),
  }),
  z.object({ status: z.literal('locked') }),
  z.object({ status: z.literal('unreadable') }),
  z.object({ status: z.literal('too-many-pages'), count: z.number() }),
]);

const unreadable = (message: string): Result<never, AiError> => err(aiError('attachment-unreadable', message));

const mapOutput = (stdout: string): Result<ExtractedPdf, AiError> => {
  try {
    const parsed = outputSchema.safeParse(JSON.parse(stdout.trim()));
    if (!parsed.success) return unreadable('PDF를 읽지 못했습니다. 손상된 파일인지 확인해 주세요.');
    switch (parsed.data.status) {
      case 'ok': return ok({ pages: parsed.data.pages });
      case 'locked': return unreadable('암호로 보호된 PDF는 보낼 수 없습니다.');
      case 'too-many-pages':
        return unreadable(`PDF는 ${MAX_PDF_PAGES}쪽까지 보낼 수 있습니다. 필요한 쪽만 추려 다시 첨부해 주세요.`);
      case 'unreadable':
        return unreadable('PDF를 읽지 못했습니다. 손상되었거나 비어 있는 파일인지 확인해 주세요.');
    }
  } catch {
    return unreadable('PDF를 읽지 못했습니다. 손상된 파일인지 확인해 주세요.');
  }
};

/** Extracts text and renders every page to PNG using macOS built-in PDFKit so no PDF content is dropped. */
export const extractPdf: PdfExtractor = async (data, outDir, prefix, signal) => {
  if (signal?.aborted) return err(aiError('cancelled'));
  if (data.byteLength === 0) return unreadable('PDF가 비어 있습니다.');
  const pdfPath = path.join(outDir, `${prefix}.pdf`);
  try {
    await writeFile(pdfPath, data);
    const { stdout } = await execFileAsync(
      '/usr/bin/osascript',
      ['-l', 'JavaScript', '-e', JXA_SCRIPT, pdfPath, outDir, prefix, String(MAX_PDF_PAGES), String(PAGE_IMAGE_MAX_EDGE)],
      { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: PDF_TIMEOUT_MS, signal },
    );
    return mapOutput(stdout);
  } catch {
    return signal?.aborted
      ? err(aiError('cancelled'))
      : unreadable('PDF를 읽지 못했습니다. 손상되었거나 지원하지 않는 PDF인지 확인해 주세요.');
  }
};
