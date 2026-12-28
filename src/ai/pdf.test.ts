import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { extractPdf } from './pdf';

const run = promisify(execFile);

/** Builds a real PDF using macOS Quartz so tests stay self-contained without binary fixtures. */
const createPdfBytes = async (pages: readonly string[]): Promise<Uint8Array> => {
  const dir = await mkdtemp(path.join(tmpdir(), 'pdf-fixture-'));
  const file = path.join(dir, 'sample.pdf');
  try {
    const script = `
      ObjC.import("Foundation"); ObjC.import("AppKit"); ObjC.import("Quartz");
      function run(argv) {
        const url = $.NSURL.fileURLWithPath(argv[0]);
        const pages = JSON.parse(argv[1]);
        const rect = $.NSMakeRect(0, 0, 300, 200);
        const ctx = $.CGPDFContextCreateWithURL(url, rect, $());
        for (const text of pages) {
          $.CGPDFContextBeginPage(ctx, $());
          const ns = $.NSGraphicsContext.graphicsContextWithCGContextFlipped(ctx, false);
          $.NSGraphicsContext.setCurrentContext(ns);
          $.NSString.stringWithString(text).drawAtPointWithAttributes($.NSMakePoint(20, 100), $());
          $.CGPDFContextEndPage(ctx);
        }
        $.CGPDFContextClose(ctx);
      }`;
    await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script, file, JSON.stringify(pages)]);
    return new Uint8Array(await readFile(file));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

describe('extractPdf', () => {
  it('extracts text and renders a PNG image for every page', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'pdf-extract-'));
    try {
      const pdf = await createPdfBytes(['앞목 7mm 수정 요청', '카라 끝 처짐 확인']);
      const result = await extractPdf(pdf, dir, 'doc1');
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.pages).toHaveLength(2);
      expect(result.value.pages[0]?.text).toContain('앞목 7mm 수정 요청');
      expect(result.value.pages[1]?.text).toContain('카라 끝 처짐 확인');
      for (const page of result.value.pages) {
        expect((await stat(page.imagePath)).size).toBeGreaterThan(0);
        const header = await readFile(page.imagePath);
        expect(header.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('rejects a corrupt PDF instead of dropping it silently', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'pdf-corrupt-'));
    try {
      const result = await extractPdf(new TextEncoder().encode('%PDF-1.4 broken'), dir, 'bad');
      expect(result).toMatchObject({ ok: false, error: { code: 'attachment-unreadable' } });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('rejects a PDF that exceeds the page limit instead of dropping trailing pages', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'pdf-long-'));
    try {
      const pdf = await createPdfBytes(Array.from({ length: 21 }, (_, i) => `page ${i + 1}`));
      const result = await extractPdf(pdf, dir, 'long');
      expect(result).toMatchObject({
        ok: false,
        error: { code: 'attachment-unreadable', message: expect.stringContaining('20쪽') },
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('returns attachment-unreadable instead of throwing when the output directory does not exist', async () => {
    const result = await extractPdf(new TextEncoder().encode('%PDF-1.4 sample'), '/tmp/nonexistent-pdf-dir-xyz', 'bad');
    expect(result).toMatchObject({ ok: false, error: { code: 'attachment-unreadable' } });
  });

  it('returns cancelled immediately for a pre-aborted signal and rejects empty PDF bytes', async () => {
    const aborted = await extractPdf(new Uint8Array([1, 2, 3]), '/tmp/nonexistent-dir', 'p', AbortSignal.abort());
    expect(aborted).toMatchObject({ ok: false, error: { code: 'cancelled' } });

    const empty = await extractPdf(new Uint8Array(0), '/tmp/nonexistent-dir', 'p');
    expect(empty).toMatchObject({ ok: false, error: { code: 'attachment-unreadable', message: expect.stringContaining('비어') } });
  });

  it('accepts a PDF at the exact 20-page limit and renders blank-text pages', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'pdf-max-'));
    try {
      const pdf = await createPdfBytes(Array.from({ length: 20 }, (_, i) => (i === 0 ? '' : `p${i + 1}`)));
      const result = await extractPdf(pdf, dir, 'max');
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.pages).toHaveLength(20);
      expect(result.value.pages[0]?.text.trim()).toBe('');
      expect((await stat(result.value.pages[19]!.imagePath)).size).toBeGreaterThan(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
