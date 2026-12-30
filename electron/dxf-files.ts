import { createHash, randomUUID } from 'node:crypto';
import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

import type { FileError, OpenedDxf, SavedDxf } from '../src/shared/desktop';
import { err, ok } from '../src/shared/result';
import type { Result } from '../src/shared/result';
import { DXF_LIMIT } from './attachment-content';
import { writeFileAtomic } from './atomic-write';
import type { Dialogs } from './dialogs';
import { logFailure } from './log';

interface FileIdentity { dev: bigint; ino: bigint }
interface OpenDocument { file: string; fileName: string; identity: FileIdentity; fingerprint: string; exportDirectory: string }
/** `bundled` comes with the app and `templates` is the user's own. Exports go to `exports`, so that they do not become templates themselves. */
export interface TemplateFolders { bundled: string; templates: string; exports: string }

const FILTERS = [{ name: 'DXF', extensions: ['dxf'] }];
export const FALLBACK_NAME = '패턴_v2.dxf';

const fail = (code: FileError['code'], message: string): Result<never, FileError> => err({ code, message });
const cancelled = fail('cancelled', '취소했습니다.');
const wouldOverwrite = fail('would-overwrite-original', '원본 파일에는 저장할 수 없습니다. 다른 이름을 입력해 주세요.');

const isDxf = (file: string): boolean => path.extname(file).toLowerCase() === '.dxf';
/** The default macOS volume ignores case and Unicode composition. */
const foldName = (name: string): string => name.normalize('NFC').toLowerCase();

const identify = async (file: string): Promise<FileIdentity | null> => {
  try {
    const { dev, ino } = await stat(file, { bigint: true });
    return { dev, ino };
  } catch {
    return null; // Nothing is there yet, or a link leads nowhere.
  }
};
const isSameFile = (a: FileIdentity | null, b: FileIdentity | null): boolean =>
  a !== null && b !== null && a.dev === b.dev && a.ino === b.ino;

/** Compares places as well as files, because another program may have replaced or moved the original. */
const isOriginal = async (target: string, { file, identity }: OpenDocument): Promise<boolean> => {
  const [atTarget, atOriginal] = await Promise.all([identify(target), identify(file)]);
  if (isSameFile(atTarget, identity) || isSameFile(atTarget, atOriginal)) return true;
  if (foldName(path.basename(target)) !== foldName(path.basename(file))) return false;
  return isSameFile(await identify(path.dirname(target)), await identify(path.dirname(file)));
};

const nextFreeName = (fileName: string, existing: readonly string[]): string => {
  const { name, ext } = path.parse(fileName);
  // A longer number is not a version, and could be too large to count up from.
  const [, base = name, version = '1'] = /^(.+)_v(\d{1,6})$/i.exec(name) ?? [];
  const used = new Set(existing.map(foldName));
  let next = Number(version) + 1;
  while (used.has(foldName(`${base}_v${next}${ext}`))) next += 1;
  return `${base}_v${next}${ext}`;
};

const toSafeName = (suggested: string): string => {
  const name = path.basename(suggested.replaceAll(':', '-')).replace(/^\.+/, '');
  return name === '' ? FALLBACK_NAME : name;
};

/** The hash of the bytes that `text` stands for. */
export const fingerprintOf = (text: string): string => createHash('sha256').update(text, 'latin1').digest('hex');

export interface DxfFiles {
  openDxf(): Promise<Result<OpenedDxf, FileError>>;
  listTemplates(): Promise<Result<readonly OpenedDxf[], FileError>>;
  /** Identifies the exact original bytes even when the file is moved or renamed. */
  originalFingerprint(documentId: string): string | undefined;
  suggestExportName(documentId: string): Promise<string>;
  saveDxf(documentId: string, suggestedName: string, text: string): Promise<Result<SavedDxf, FileError>>;
}

const read = async (chosen: string, documents: Map<string, OpenDocument>, exports?: string): Promise<Result<OpenedDxf, FileError>> => {
  const fileName = path.basename(chosen).normalize('NFC');
  try {
    const file = await realpath(chosen);
    const { dev, ino, size } = await stat(file, { bigint: true });
    if (size > BigInt(DXF_LIMIT)) return fail('unsupported', 'DXF는 50MB까지 열 수 있습니다.');
    // latin1 maps every byte to one character, so saving restores the same bytes.
    const text = await readFile(file, 'latin1');
    const documentId = randomUUID();
    documents.set(documentId, { file, fileName, identity: { dev, ino }, fingerprint: fingerprintOf(text), exportDirectory: exports ?? path.dirname(file) });
    return ok({ documentId, fileName, text });
  } catch (error) {
    logFailure('open DXF', error);
    return fail('unreadable', `${fileName} 파일을 읽지 못했습니다. 파일이 있는지, 읽기 권한이 있는지 확인해 주세요.`);
  }
};

const open = async (dialogs: Dialogs, documents: Map<string, OpenDocument>): Promise<Result<OpenedDxf, FileError>> => {
  const [chosen] = await dialogs.openFiles({ title: 'DXF 열기', properties: ['openFile'], filters: FILTERS });
  if (chosen === undefined) return cancelled;
  if (!isDxf(chosen)) return fail('unsupported', 'DXF 파일만 열 수 있습니다.');
  return read(chosen, documents);
};

const isMissing = (error: unknown): boolean => (error as NodeJS.ErrnoException | null)?.code === 'ENOENT';

const dxfPathsIn = async (folder: string): Promise<readonly string[]> => {
  try {
    const entries = await readdir(folder, { withFileTypes: true });
    return entries.filter((entry) => !entry.isDirectory() && !entry.name.startsWith('.') && isDxf(entry.name))
      .map(({ name }) => path.join(folder, name));
  } catch (error) {
    if (isMissing(error)) return []; // The user has not added a template yet.
    throw error;
  }
};

const listTemplates = async (
  { bundled, templates, exports }: TemplateFolders, documents: Map<string, OpenDocument>,
): Promise<Result<readonly OpenedDxf[], FileError>> => {
  try {
    const paths = (await Promise.all([bundled, templates].map(dxfPathsIn))).flat()
      .sort((a, b) => path.basename(a).localeCompare(path.basename(b), 'ko', { numeric: true }));
    const files = await Promise.all(paths.map((file) => read(file, documents, exports)));
    // One damaged file must not hide the others. `read` has logged why it is missing.
    return ok(files.flatMap((file) => (file.ok ? [file.value] : [])));
  } catch (error) {
    logFailure('list templates', error);
    return fail('unreadable', '원형을 불러오지 못했습니다. 원형 폴더의 읽기 권한을 확인해 주세요.');
  }
};

/** Returns why `target` must not be written, or null when it may be. */
const refuseTarget = async (target: string, chosen: string, document: OpenDocument): Promise<Result<never, FileError> | null> => {
  if (await isOriginal(target, document)) return wouldOverwrite;
  // The save dialog asked about `chosen`, not about the name with the added extension.
  if (target === chosen || !await identify(target)) return null;
  return fail('write-failed', `${path.basename(target).normalize('NFC')} 파일이 이미 있습니다. 다른 이름을 입력해 주세요.`);
};

const save = async (
  dialogs: Dialogs, document: OpenDocument | undefined, suggestedName: string, text: string,
): Promise<Result<SavedDxf, FileError>> => {
  if (!document) return fail('write-failed', '열린 파일을 찾지 못했습니다. DXF를 다시 열어 주세요.');
  const data = Buffer.from(text, 'latin1');
  if (data.toString('latin1') !== text) return fail('write-failed', 'DXF에 저장할 수 없는 글자가 있어 저장하지 않았습니다.');

  const defaultPath = path.join(document.exportDirectory, toSafeName(suggestedName));
  const chosen = await dialogs.saveFile({ title: 'DXF 내보내기', defaultPath, filters: FILTERS });
  if (chosen === null) return cancelled;
  const target = isDxf(chosen) ? chosen : `${chosen}.dxf`;
  try {
    const refuse = () => refuseTarget(target, chosen, document);
    // Checked again before the rename, because files can be moved while a large DXF is being written.
    const refusal = await refuse() ?? await writeFileAtomic(target, data, { refuse });
    return refusal ?? ok({ fileName: path.basename(target).normalize('NFC'), originalFileName: document.fileName });
  } catch (error) {
    logFailure('save DXF', error);
    return fail('write-failed', '파일을 저장하지 못했습니다. 폴더의 쓰기 권한과 남은 공간을 확인해 주세요.');
  }
};

export const createDxfFiles = (dialogs: Dialogs, folders?: TemplateFolders): DxfFiles => {
  const documents = new Map<string, OpenDocument>();
  return {
    openDxf: () => open(dialogs, documents),
    listTemplates: async () => (folders ? listTemplates(folders, documents) : ok([])),
    originalFingerprint: documentId => documents.get(documentId)?.fingerprint,
    suggestExportName: async (documentId) => {
      const document = documents.get(documentId);
      if (!document) return FALLBACK_NAME;
      try {
        return nextFreeName(document.fileName, await readdir(document.exportDirectory));
      } catch (error) {
        logFailure('list export names', error);
        return nextFreeName(document.fileName, []);
      }
    },
    saveDxf: (documentId, suggestedName, text) => save(dialogs, documents.get(documentId), suggestedName, text),
  };
};
