import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, stat } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import type { DesktopApi, OpenedDxf } from '../src/shared/desktop';
import type { ConfirmedSeam, PieceDirections } from '../src/shared/pattern';
import { ok } from '../src/shared/result';
import { writeFileAtomic } from './atomic-write';
import { fingerprintOf, type DxfFiles } from './dxf-files';
import { errorCode, logFailure } from './log';

const VERSION = 1;
const MAX_BYTES = 2_000_000;
const fingerprintSchema = z.string().regex(/^[0-9a-f]{64}$/);
export const directionsSchema = z.record(z.string().min(1).max(1000), z.enum(['up', 'down', 'left', 'right'])) satisfies z.ZodType<PieceDirections>;

const lineSchema = z.object({
  pieceId: z.string().min(1).max(1000), start: z.number().int().min(0), count: z.number().int().min(2), of: z.number().int().min(3),
  copies: z.number().positive().max(100), isReversed: z.literal(true).optional(),
});
const linesSchema = z.array(lineSchema).min(1).max(20);
export const seamsSchema = z.array(z.object({
  kind: z.enum(['side', 'shoulder', 'armhole-cap', 'neck-collar', 'underarm', 'inseam', 'outseam']), a: linesSchema, b: linesSchema,
})).max(1000);

/** Entries that this app does not know, such as those of a later app, are kept when a file is written again. */
const notesSchema = z.looseObject({ version: z.literal(VERSION), pieceUp: directionsSchema.optional(), seamPairs: seamsSchema.optional() });
type Notes = z.infer<typeof notesSchema>;
const NOTHING: Notes = { version: VERSION };

const isNewer = (value: unknown): boolean => z.looseObject({ version: z.number().gt(VERSION) }).safeParse(value).success;
class NewerNotesError extends Error {}

/** What the user has said about a DXF, stored by the hash of its bytes because nothing is written into the DXF itself. */
export interface FileNotes {
  directions(fingerprint: string): Promise<PieceDirections>;
  addDirections(fingerprint: string, pieceUp: PieceDirections): Promise<void>;
  seams(fingerprint: string): Promise<readonly ConfirmedSeam[]>;
  /** Replaces the list, which always holds every confirmed seam. */
  saveSeams(fingerprint: string, seamPairs: readonly ConfirmedSeam[]): Promise<void>;
  /** An exported file has other bytes, but the same pieces. */
  copy(from: string, to: string): Promise<void>;
}

async function readNotes(file: string): Promise<Notes> {
  try {
    if ((await stat(file)).size > MAX_BYTES) throw new Error('The notes of a file are too large.');
    const value: unknown = JSON.parse(await readFile(file, 'utf8'));
    if (isNewer(value)) throw new NewerNotesError('The notes were written by a newer app.');
    return notesSchema.parse(value);
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return NOTHING;
    throw error;
  }
}

/** Damaged notes are set aside, so that the user can answer again. */
async function readOrSetAside(file: string): Promise<Notes> {
  try {
    return await readNotes(file);
  } catch (error) {
    if (error instanceof NewerNotesError) throw error;
    logFailure('read file notes', error);
    await rename(file, `${file}.${randomUUID()}.damaged`);
    return NOTHING;
  }
}

export function createFileNotes(directory: string): FileNotes {
  const fileOf = (fingerprint: string) => path.join(directory, `${fingerprintSchema.parse(fingerprint)}.json`);
  let last: Promise<unknown> = Promise.resolve();
  /** One after the other, because every change reads the file first. */
  const inOrder = <T>(work: () => Promise<T>): Promise<T> => {
    const next = last.then(work, work);
    last = next;
    return next;
  };
  const write = async (file: string, notes: Notes) => {
    const bytes = Buffer.from(JSON.stringify(notes));
    if (bytes.length > MAX_BYTES) throw new Error('The notes of a file are too large.');
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFileAtomic(file, bytes, { mode: 0o600 });
  };
  const recall = (fingerprint: string) => inOrder(async (): Promise<Notes> => {
    try {
      return await readNotes(fileOf(fingerprint));
    } catch (error) {
      logFailure('read file notes', error);
      return NOTHING;
    }
  });
  return {
    directions: async (fingerprint) => (await recall(fingerprint)).pieceUp ?? {},
    seams: async (fingerprint) => ((await recall(fingerprint)).seamPairs ?? []) as readonly ConfirmedSeam[],
    saveSeams: (fingerprint, seamPairs) => inOrder(async () => {
      const file = fileOf(fingerprint), checked = seamsSchema.parse(seamPairs);
      await write(file, { ...await readOrSetAside(file), seamPairs: checked });
    }),
    addDirections: (fingerprint, pieceUp) => inOrder(async () => {
      const file = fileOf(fingerprint), notes = await readOrSetAside(file);
      await write(file, { ...notes, pieceUp: { ...notes.pieceUp, ...directionsSchema.parse(pieceUp) } });
    }),
    copy: (from, to) => inOrder(async () => {
      const notes = await readNotes(fileOf(from));
      if (from === to || notes === NOTHING) return;
      const file = fileOf(to);
      await write(file, { ...await readOrSetAside(file), ...notes });
    }),
  };
}

/** Opened files carry the directions and seams confirmed earlier, and exported files inherit them. */
export function withDirections(files: DxfFiles, notes: FileNotes): Pick<DesktopApi, 'openDxf' | 'listTemplates' | 'saveDxf' | 'saveDirections' | 'saveSeams'> {
  const recall = async (file: OpenedDxf): Promise<OpenedDxf> => {
    const fingerprint = fingerprintOf(file.text), [pieceUp, seamPairs] = [await notes.directions(fingerprint), await notes.seams(fingerprint)];
    return { ...file, ...(Object.keys(pieceUp).length > 0 ? { pieceUp } : {}), ...(seamPairs.length > 0 ? { seamPairs } : {}) };
  };
  return {
    openDxf: async () => {
      const file = await files.openDxf();
      return file.ok ? ok(await recall(file.value)) : file;
    },
    listTemplates: async () => {
      const templates = await files.listTemplates();
      return templates.ok ? ok(await Promise.all(templates.value.map(recall))) : templates;
    },
    saveDxf: async (documentId, suggestedName, text) => {
      const saved = await files.saveDxf(documentId, suggestedName, text);
      const original = files.originalFingerprint(documentId);
      if (saved.ok && original) {
        // The DXF itself is safe. Without the notes the user is asked again.
        await notes.copy(original, fingerprintOf(text)).catch((error: unknown) => logFailure('copy file notes', error));
      }
      return saved;
    },
    saveDirections: async (documentId, pieceUp) => {
      const original = files.originalFingerprint(documentId);
      if (!original) throw new Error('열린 파일을 찾지 못했습니다.');
      await notes.addDirections(original, pieceUp);
    },
    saveSeams: async (documentId, seamPairs) => {
      const original = files.originalFingerprint(documentId);
      if (!original) throw new Error('열린 파일을 찾지 못했습니다.');
      await notes.saveSeams(original, seamPairs);
    },
  };
}
