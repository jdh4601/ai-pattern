import { randomUUID } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

import type { AttachmentContent, ReadAttachment } from '../src/ai/attachments';
import type { AttachmentInfo } from '../src/shared/ai';
import type { FileError } from '../src/shared/desktop';
import { err, ok } from '../src/shared/result';
import type { Result } from '../src/shared/result';
import { EXTENSIONS, REQUEST_LIMIT, checkSize, kindOf, loadContent, payloadBytes } from './attachment-content';
import type { AttachmentKind } from './attachment-content';
import type { Dialogs } from './dialogs';
import { logFailure } from './log';

/** Tells whether a file is still the one that was attached. */
interface FileVersion { size: bigint; mtimeNs: bigint; ino: bigint }
interface Candidate { file: string; name: string; kind: AttachmentKind; bytes: number; version: FileVersion }
interface Rejection { name: string; reason: string }
interface Entry extends Candidate { wasSent: boolean }

export interface AttachmentStoreOptions {
  dialogs: Dialogs;
  /** Returns a small data URL. */
  createThumbnail(file: string): Promise<string | undefined>;
}
export interface AttachmentStore {
  pick(source: 'files' | 'folder'): Promise<Result<readonly AttachmentInfo[], FileError>>;
  /** Files and folders that were dropped on the window. */
  drop(paths: readonly string[]): Promise<Result<readonly AttachmentInfo[], FileError>>;
  remove(id: string): void;
  /** Checks the size of all attachments of one request together. */
  checkTotal(ids: readonly string[]): Result<void, { message: string }>;
  read: ReadAttachment;
}

const TOO_LARGE_TOGETHER = '한 번에 보낼 수 있는 첨부는 모두 합해 90MB까지입니다.';
const LISTED_NAMES = 20;

const fail = (code: FileError['code'], message: string): Result<never, FileError> => err({ code, message });
const nameOf = (file: string): string => path.basename(file).normalize('NFC');

const CHANGED_AFTER_ATTACHING = '첨부한 뒤 파일이 바뀌었습니다. 다시 첨부해 주세요.';
const CHANGED_WHILE_READING = '파일을 읽는 동안 내용이 바뀌었습니다. 다시 첨부해 주세요.';

const isSameVersion = (a: FileVersion, b: FileVersion): boolean =>
  a.size === b.size && a.mtimeNs === b.mtimeNs && a.ino === b.ino;

interface LoadedFile { content: AttachmentContent; bytes: number; version: FileVersion }

/** With `attached`, only that version of the file is accepted. */
const loadFile = async (file: string, attached?: FileVersion): Promise<Result<LoadedFile, string>> => {
  const kind = kindOf(file);
  if (!kind) return err('지원하지 않는 형식입니다.');
  try {
    const info = await stat(file, { bigint: true });
    if (attached && !isSameVersion(info, attached)) return err(CHANGED_AFTER_ATTACHING);
    if (!info.isFile()) return err('파일이 아닙니다.');
    const bytes = Number(info.size);
    const size = checkSize(kind, bytes);
    if (!size.ok) return size;
    const data = await readFile(file);
    if (!isSameVersion(info, await stat(file, { bigint: true }))) return err(attached ? CHANGED_AFTER_ATTACHING : CHANGED_WHILE_READING);
    const content = loadContent(nameOf(file), data);
    return content.ok ? ok({ content: content.value, bytes, version: info }) : content;
  } catch (error) {
    logFailure('read attachment', error);
    return err('파일을 읽지 못했습니다. 옮기거나 지웠다면 다시 첨부해 주세요.');
  }
};

/** Reads one file at a time so that a folder of large files does not fill the memory. */
const inspect = async (files: readonly string[]): Promise<{ accepted: Candidate[]; rejected: Rejection[] }> => {
  const accepted: Candidate[] = [];
  const rejected: Rejection[] = [];
  let total = 0;
  for (const file of files) {
    const name = nameOf(file);
    const loaded = await loadFile(file);
    const kind = kindOf(file);
    if (!loaded.ok || !kind) {
      rejected.push({ name, reason: loaded.ok ? '지원하지 않는 형식입니다.' : loaded.error });
      continue;
    }
    const { bytes, version } = loaded.value;
    const payload = payloadBytes(kind, bytes);
    if (total + payload > REQUEST_LIMIT) {
      rejected.push({ name, reason: TOO_LARGE_TOGETHER });
      continue;
    }
    total += payload;
    accepted.push({ file, name, kind, bytes, version });
  }
  return { accepted, rejected };
};

/** Direct children only. Links, hidden files and subfolders are left out. */
const listFolder = async (folder: string): Promise<string[]> => {
  const entries = await readdir(folder, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.') && kindOf(entry.name) !== null)
    .map((entry) => path.join(folder, entry.name))
    .sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }));
};

const listLines = (lines: readonly string[]): string => [
  ...lines.slice(0, LISTED_NAMES).map((line) => `• ${line}`),
  ...(lines.length > LISTED_NAMES ? [`외 ${lines.length - LISTED_NAMES}개`] : []),
].join('\n');
const describeRejection = ({ name, reason }: Rejection): string => `${name}: ${reason}`;

const confirmFiles = (dialogs: Dialogs, accepted: readonly Candidate[], rejected: readonly Rejection[]): Promise<boolean> =>
  dialogs.confirm({
    type: 'question',
    message: `파일 ${accepted.length}개를 첨부할까요?`,
    detail: [
      listLines(accepted.map(({ name }) => name)),
      ...(rejected.length > 0 ? [`첨부하지 않는 파일\n${listLines(rejected.map(describeRejection))}`] : []),
    ].join('\n\n'),
    buttons: ['첨부', '취소'],
  });

const filesInFolder = async (folder: string): Promise<Result<readonly string[], FileError>> => {
  try {
    const files = await listFolder(folder);
    return files.length > 0 ? ok(files) : fail('unsupported', '폴더에 첨부할 수 있는 이미지, PDF, 텍스트, DXF 파일이 없습니다.');
  } catch (error) {
    logFailure('list folder', error);
    return fail('unreadable', '폴더를 읽지 못했습니다. 읽기 권한을 확인해 주세요.');
  }
};

/** A path that cannot be read is no folder. Reading it as a file then tells the user what is wrong. */
const isFolder = async (file: string): Promise<boolean> => {
  try {
    return (await stat(file)).isDirectory();
  } catch (error) {
    logFailure('look at dropped file', error);
    return false;
  }
};

const chooseFiles = async (dialogs: Dialogs, source: 'files' | 'folder'): Promise<Result<readonly string[], FileError>> => {
  const chosen = await dialogs.openFiles(source === 'folder'
    ? { title: '폴더 첨부', properties: ['openDirectory'] }
    : {
      title: '파일 첨부',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '이미지, PDF, 텍스트, DXF', extensions: Object.values(EXTENSIONS).flat() }],
    });
  const [first] = chosen;
  if (first === undefined) return fail('cancelled', '취소했습니다.');
  return source === 'files' ? ok(chosen) : filesInFolder(first);
};

export const createAttachmentStore = ({ dialogs, createThumbnail }: AttachmentStoreOptions): AttachmentStore => {
  const entries = new Map<string, Entry>();

  const thumbnailOf = async ({ kind, file }: Candidate): Promise<string | undefined> => {
    if (kind !== 'image') return undefined;
    try {
      return await createThumbnail(file);
    } catch (error) {
      logFailure('create thumbnail', error);
      return undefined;
    }
  };
  const register = async (candidate: Candidate): Promise<AttachmentInfo> => {
    const id = randomUUID();
    entries.set(id, { ...candidate, wasSent: false });
    const thumbnail = await thumbnailOf(candidate);
    const { name, kind, bytes } = candidate;
    return { id, name, kind, bytes, ...(thumbnail ? { thumbnail } : {}) };
  };

  const add = async (files: readonly string[], hasFolder: boolean): Promise<Result<readonly AttachmentInfo[], FileError>> => {
    const { accepted, rejected } = await inspect(files);
    if (accepted.length === 0) return fail('unsupported', rejected.map(describeRejection).join('\n'));
    const needsConfirmation = hasFolder || rejected.length > 0;
    if (needsConfirmation && !await confirmFiles(dialogs, accepted, rejected)) return fail('cancelled', '취소했습니다.');
    return ok(await Promise.all(accepted.map(register)));
  };

  return {
    pick: async (source) => {
      const files = await chooseFiles(dialogs, source);
      return files.ok ? add(files.value, source === 'folder') : files;
    },
    drop: async (paths) => {
      const folders = await Promise.all(paths.map(isFolder));
      const groups = await Promise.all(paths.map((file, i) => (folders[i] ? filesInFolder(file) : ok([file]))));
      const files = groups.flatMap((group) => (group.ok ? group.value : []));
      const failed = groups.find((group) => !group.ok);
      return files.length === 0 && failed && !failed.ok ? failed : add(files, folders.includes(true));
    },
    remove: (id) => {
      // A sent attachment is needed again when the user asks for solutions.
      if (!entries.get(id)?.wasSent) entries.delete(id);
    },
    checkTotal: (ids) => {
      const total = ids.reduce((sum, id) => {
        const entry = entries.get(id);
        return entry ? sum + payloadBytes(entry.kind, entry.bytes) : sum;
      }, 0);
      return total > REQUEST_LIMIT ? err({ message: TOO_LARGE_TOGETHER }) : ok(undefined);
    },
    read: async (id) => {
      const entry = entries.get(id);
      if (!entry) return err({ message: '첨부한 파일을 찾지 못했습니다. 다시 첨부해 주세요.' });
      const loaded = await loadFile(entry.file, entry.version);
      if (!loaded.ok) return err({ message: `${entry.name}: ${loaded.error}` });
      if (entries.get(id) === entry) entries.set(id, { ...entry, wasSent: true });
      return ok(loaded.value.content);
    },
  };
};
