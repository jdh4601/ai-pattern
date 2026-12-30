import { promises as fs } from 'node:fs';
import { link, mkdir, readFile, readdir, rename, stat, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { createDxfFiles } from './dxf-files';
import { captureLog, createFakeDialogs, makeDirectory } from './testing';

let log: ReturnType<typeof captureLog>;
beforeEach(() => { log = captureLog(); });
afterEach(() => log.mockRestore());

const setUp = async (name = 'polo.dxf', bytes: Buffer = Buffer.from('ORIGINAL')) => {
  const directory = await makeDirectory();
  const original = path.join(directory, name);
  await writeFile(original, bytes);
  const dialogs = createFakeDialogs();
  const files = createDxfFiles(dialogs);
  dialogs.openFiles.mockResolvedValue([original]);
  const opened = await files.openDxf();
  if (!opened.ok) throw new Error(opened.error.code);
  return { directory, original, dialogs, files, opened: opened.value };
};

describe('openDxf', () => {
  it('offers only DXF files and returns no path', async () => {
    const { dialogs, opened, directory } = await setUp();
    expect(dialogs.openFiles.mock.calls[0]![0]).toMatchObject({ properties: ['openFile'], filters: [{ extensions: ['dxf'] }] });
    expect(opened).toEqual({ documentId: expect.any(String), fileName: 'polo.dxf', text: 'ORIGINAL' });
    expect(JSON.stringify(opened)).not.toContain(directory);
  });

  it('reports cancellation, other file types and unreadable files', async () => {
    const dialogs = createFakeDialogs();
    const { openDxf } = createDxfFiles(dialogs);
    expect(await openDxf()).toMatchObject({ error: { code: 'cancelled' } });
    dialogs.openFiles.mockResolvedValue(['/x/photo.png']);
    expect(await openDxf()).toMatchObject({ error: { code: 'unsupported' } });
    dialogs.openFiles.mockResolvedValue(['/nonexistent/secret/a.dxf']);
    const missing = await openDxf();
    expect(missing).toMatchObject({ error: { code: 'unreadable' } });
    expect(JSON.stringify(missing)).not.toContain('secret');
  });

  it('rejects a DXF larger than the 50MB limit before reading it', async () => {
    const directory = await makeDirectory();
    const file = path.join(directory, 'huge.dxf');
    await writeFile(file, 'small');
    const dialogs = createFakeDialogs();
    dialogs.openFiles.mockResolvedValue([file]);
    const realStat = fs.stat;
    const readSpy = jest.spyOn(fs, 'readFile');
    const statSpy = jest.spyOn(fs, 'stat').mockImplementation(async (target, opts) => {
      const info = await realStat(target, opts as Parameters<typeof fs.stat>[1]);
      return { ...info, size: 50_000_001n } as unknown as Awaited<ReturnType<typeof fs.stat>>;
    });
    try {
      const result = await createDxfFiles(dialogs).openDxf();
      expect(result).toMatchObject({ ok: false, error: { code: 'unsupported', message: expect.stringContaining('50MB') } });
      expect(readSpy).not.toHaveBeenCalled();
    } finally {
      statSpy.mockRestore();
      readSpy.mockRestore();
    }
  });
});

describe('listTemplates', () => {
  const withTemplates = async () => {
    const templates = path.join(await makeDirectory(), 'templates');
    const bundled = await makeDirectory();
    const exports = await makeDirectory();
    const dialogs = createFakeDialogs();
    return { templates, bundled, exports, dialogs, files: createDxfFiles(dialogs, { templates, bundled, exports }) };
  };

  it('is empty until the folder exists', async () => {
    const { files } = await withTemplates();
    expect(await files.listTemplates()).toEqual({ ok: true, value: [] });
    expect(log).not.toHaveBeenCalled();
  });

  it('lists the DXF files by name without their path and leaves out everything else', async () => {
    const { files, templates } = await withTemplates();
    await mkdir(path.join(templates, 'folder.dxf'), { recursive: true });
    for (const name of ['b10.DXF', 'b9.dxf', 'a.dxf', 'note.txt', '.hidden.dxf']) await writeFile(path.join(templates, name), name);
    const listed = await files.listTemplates();
    expect(listed).toMatchObject({ ok: true, value: [{ fileName: 'a.dxf', text: 'a.dxf' }, { fileName: 'b9.dxf' }, { fileName: 'b10.DXF' }] });
    expect(JSON.stringify(listed)).not.toContain(templates);
  });

  it('lists the templates that come with the app together with those of the user', async () => {
    const { files, templates, bundled } = await withTemplates();
    await writeFile(path.join(bundled, 'b.dxf'), 'BUNDLED');
    expect(await files.listTemplates()).toMatchObject({ ok: true, value: [{ text: 'BUNDLED' }] });
    await mkdir(templates);
    await writeFile(path.join(templates, 'a.dxf'), 'OWN');
    expect(await files.listTemplates()).toMatchObject({ ok: true, value: [{ text: 'OWN' }, { text: 'BUNDLED' }] });
  });

  it('exports a template to the export folder and never over the template', async () => {
    const { files, templates, exports, dialogs } = await withTemplates();
    await mkdir(templates);
    await writeFile(path.join(templates, 'tee.dxf'), 'TEE');
    await writeFile(path.join(exports, 'tee_v2.dxf'), '');
    const listed = await files.listTemplates();
    const { documentId } = listed.ok ? listed.value[0]! : { documentId: '' };
    const name = await files.suggestExportName(documentId);
    expect(name).toBe('tee_v3.dxf');
    dialogs.saveFile.mockResolvedValue(path.join(exports, name));
    expect(await files.saveDxf(documentId, name, 'NEW')).toMatchObject({ ok: true });
    expect(dialogs.saveFile.mock.calls[0]![0]).toMatchObject({ defaultPath: path.join(exports, name) });
    dialogs.saveFile.mockResolvedValue(path.join(templates, 'tee.dxf'));
    expect(await files.saveDxf(documentId, name, 'NEW')).toMatchObject({ error: { code: 'would-overwrite-original' } });
    expect(await readFile(path.join(templates, 'tee.dxf'), 'utf8')).toBe('TEE');
    expect(files.originalFingerprint(documentId)).toEqual(expect.any(String));
  });

  it('reports a folder that cannot be read', async () => {
    const { files, templates } = await withTemplates();
    await writeFile(templates, 'a file, not a folder');
    expect(await files.listTemplates()).toMatchObject({ error: { code: 'unreadable' } });
  });
});

describe('suggestExportName', () => {
  it('takes the first free number, ignoring case', async () => {
    const { files, opened, directory } = await setUp('Polo.DXF');
    expect(await files.suggestExportName(opened.documentId)).toBe('Polo_v2.DXF');
    await writeFile(path.join(directory, 'polo_V2.dxf'), '');
    expect(await files.suggestExportName(opened.documentId)).toBe('Polo_v3.DXF');
  });

  it('continues the number of a file that already has one', async () => {
    const { files, opened } = await setUp('polo_v2.dxf');
    expect(await files.suggestExportName(opened.documentId)).toBe('polo_v3.dxf');
  });

  it('treats a very long number as part of the name', async () => {
    const name = `polo_v${'9'.repeat(20)}`;
    const { files, opened } = await setUp(`${name}.dxf`);
    expect(await files.suggestExportName(opened.documentId)).toBe(`${name}_v2.dxf`);
  });

  it('gives a general name for an unknown document', async () => {
    const { files } = await setUp();
    expect(await files.suggestExportName('unknown')).toBe('패턴_v2.dxf');
  });
});

describe('saveDxf', () => {
  it('keeps every byte of the original', async () => {
    const bytes = Buffer.from(Array.from({ length: 256 }, (_, value) => value));
    const { files, opened, dialogs, directory, original } = await setUp('polo.dxf', bytes);
    const target = path.join(directory, 'polo_v2.dxf');
    dialogs.saveFile.mockResolvedValue(target);
    expect(await files.saveDxf(opened.documentId, 'polo_v2.dxf', opened.text))
      .toEqual({ ok: true, value: { fileName: 'polo_v2.dxf', originalFileName: 'polo.dxf' } });
    expect(await readFile(target)).toEqual(bytes);
    expect(await readFile(original)).toEqual(bytes);
    expect((await readdir(directory)).sort()).toEqual(['polo.dxf', 'polo_v2.dxf']);
    expect(dialogs.saveFile.mock.calls[0]![0].defaultPath).toBe(target);
  });

  it('does not let the suggested name leave the folder', async () => {
    const { files, opened, dialogs, directory } = await setUp();
    await files.saveDxf(opened.documentId, '../../etc/x.dxf', 'NEW');
    expect(path.dirname(dialogs.saveFile.mock.calls[0]![0].defaultPath!)).toBe(directory);
  });

  it('replaces another existing file that the user confirmed', async () => {
    const { files, opened, dialogs, directory } = await setUp();
    const target = path.join(directory, 'old.dxf');
    await writeFile(target, 'OLD');
    dialogs.saveFile.mockResolvedValue(target);
    expect((await files.saveDxf(opened.documentId, 'old.dxf', 'NEW')).ok).toBe(true);
    expect(await readFile(target, 'latin1')).toBe('NEW');
  });

  it.each<[string, (directory: string, original: string) => Promise<string>]>([
    ['the same path', async (_, original) => original],
    ['different case', async (directory) => path.join(directory, 'POLO.DXF')],
    ['a symbolic link to the file', async (directory, original) => {
      await symlink(original, path.join(directory, 'alias.dxf'));
      return path.join(directory, 'alias.dxf');
    }],
    ['a symbolic link to the folder', async (directory) => {
      const alias = path.join(await makeDirectory(), 'folder');
      await symlink(directory, alias);
      return path.join(alias, 'polo.dxf');
    }],
    ['a hard link', async (directory, original) => {
      await link(original, path.join(directory, 'hard.dxf'));
      return path.join(directory, 'hard.dxf');
    }],
    ['the original after it was renamed', async (directory, original) => {
      await rename(original, path.join(directory, 'moved.dxf'));
      return path.join(directory, 'moved.dxf');
    }],
  ])('refuses to overwrite the original through %s', async (_name, choose) => {
    const { files, opened, dialogs, directory, original } = await setUp();
    const target = await choose(directory, original);
    dialogs.saveFile.mockResolvedValue(target);
    expect(await files.saveDxf(opened.documentId, 'x.dxf', 'NEW')).toMatchObject({ error: { code: 'would-overwrite-original' } });
    if (target.endsWith('POLO.DXF')) return expect(await readFile(original, 'latin1')).toBe('ORIGINAL');
    return expect(await readFile(target, 'latin1')).toBe('ORIGINAL');
  });

  it('refuses the original name after the original was replaced by another program', async () => {
    const { files, opened, dialogs, directory, original } = await setUp();
    await writeFile(path.join(directory, 'new'), 'EDITED');
    await rename(path.join(directory, 'new'), original);
    dialogs.saveFile.mockResolvedValue(original);
    expect(await files.saveDxf(opened.documentId, 'x.dxf', 'NEW')).toMatchObject({ error: { code: 'would-overwrite-original' } });
  });

  it('adds the extension but never replaces a file the user was not asked about', async () => {
    const { files, opened, dialogs, directory } = await setUp();
    dialogs.saveFile.mockResolvedValue(path.join(directory, 'fresh'));
    expect(await files.saveDxf(opened.documentId, 'x.dxf', 'NEW')).toMatchObject({ value: { fileName: 'fresh.dxf' } });
    expect(await files.saveDxf(opened.documentId, 'x.dxf', 'AGAIN')).toMatchObject({ error: { code: 'write-failed' } });
    expect(await readFile(path.join(directory, 'fresh.dxf'), 'latin1')).toBe('NEW');
  });

  it('leaves no temporary file when saving fails', async () => {
    const { files, opened, dialogs, directory } = await setUp();
    const target = path.join(directory, 'taken.dxf');
    await mkdir(target);
    dialogs.saveFile.mockResolvedValue(target);
    expect(await files.saveDxf(opened.documentId, 'taken.dxf', 'NEW')).toMatchObject({ error: { code: 'write-failed' } });
    expect((await readdir(directory)).sort()).toEqual(['polo.dxf', 'taken.dxf']);
    expect((await stat(target)).isDirectory()).toBe(true);
  });

  describe('while the temporary file is being written', () => {
    /** Runs `interfere` with the path of the temporary file after its contents have been written. */
    const duringWrite = (interfere: (temporary: string) => Promise<void>) => {
      const realOpen = fs.open;
      return jest.spyOn(fs, 'open').mockImplementation(async (...args) => {
        const handle = await realOpen(...args);
        const sync = handle.sync.bind(handle);
        handle.sync = async () => {
          await sync();
          await interfere(String(args[0]));
        };
        return handle;
      });
    };
    let spy: ReturnType<typeof duringWrite> | undefined;
    afterEach(() => spy?.mockRestore());

    it('refuses when the original is moved to the chosen place', async () => {
      const { files, opened, dialogs, directory, original } = await setUp();
      const target = path.join(directory, 'new.dxf');
      dialogs.saveFile.mockResolvedValue(target);
      spy = duringWrite(() => rename(original, target));
      expect(await files.saveDxf(opened.documentId, 'new.dxf', 'NEW')).toMatchObject({ error: { code: 'would-overwrite-original' } });
      expect(await readFile(target, 'latin1')).toBe('ORIGINAL');
      expect(await readdir(directory)).toEqual(['new.dxf']);
    });

    it('never replaces a file that appears under the name with the added extension', async () => {
      const { files, opened, dialogs, directory } = await setUp();
      dialogs.saveFile.mockResolvedValue(path.join(directory, 'fresh'));
      spy = duringWrite(() => writeFile(path.join(directory, 'fresh.dxf'), 'OTHER'));
      expect(await files.saveDxf(opened.documentId, 'x.dxf', 'NEW')).toMatchObject({ error: { code: 'write-failed' } });
      expect(await readFile(path.join(directory, 'fresh.dxf'), 'latin1')).toBe('OTHER');
      expect((await readdir(directory)).sort()).toEqual(['fresh.dxf', 'polo.dxf']);
    });

    it('fails and keeps the existing file when the written bytes differ', async () => {
      const { files, opened, dialogs, directory } = await setUp();
      const target = path.join(directory, 'old.dxf');
      await writeFile(target, 'OLD');
      dialogs.saveFile.mockResolvedValue(target);
      spy = duringWrite((temporary) => writeFile(temporary, 'NEX'));
      expect(await files.saveDxf(opened.documentId, 'old.dxf', 'NEW')).toMatchObject({ error: { code: 'write-failed' } });
      expect(await readFile(target, 'latin1')).toBe('OLD');
      expect((await readdir(directory)).sort()).toEqual(['old.dxf', 'polo.dxf']);
    });
  });

  it('reports cancellation, unknown documents and text that latin1 cannot hold', async () => {
    const { files, opened, dialogs, directory } = await setUp();
    expect(await files.saveDxf(opened.documentId, 'x.dxf', 'NEW')).toMatchObject({ error: { code: 'cancelled' } });
    expect(await files.saveDxf('unknown', 'x.dxf', 'NEW')).toMatchObject({ error: { code: 'write-failed' } });
    dialogs.saveFile.mockResolvedValue(path.join(directory, 'x.dxf'));
    expect(await files.saveDxf(opened.documentId, 'x.dxf', '한글')).toMatchObject({ error: { code: 'write-failed' } });
  });

  it('sanitizes colons/dots in suggestedName and blocks NFD vs NFC overwrite of the original', async () => {
    const { files, opened, dialogs, directory } = await setUp('패턴.dxf'.normalize('NFC'));
    await files.saveDxf(opened.documentId, '...', 'NEW');
    expect(path.basename(dialogs.saveFile.mock.calls[0]![0].defaultPath!)).toBe('패턴_v2.dxf');
    await files.saveDxf(opened.documentId, 'a:b.dxf', 'NEW');
    expect(path.basename(dialogs.saveFile.mock.calls[1]![0].defaultPath!)).toBe('a-b.dxf');

    dialogs.saveFile.mockResolvedValue(path.join(directory, '패턴.dxf'.normalize('NFD')));
    expect(await files.saveDxf(opened.documentId, 'x.dxf', 'NEW')).toMatchObject({ error: { code: 'would-overwrite-original' } });
  });

  it('preserves the original write error even when temporary file cleanup rm fails', async () => {
    const { writeFileAtomic } = await import('./atomic-write');
    const directory = await makeDirectory();
    const target = path.join(directory, 'taken.dxf');
    await mkdir(target); // rename over directory fails with EISDIR/ENOTEMPTY
    const rmSpy = jest.spyOn(fs, 'rm').mockRejectedValueOnce(new Error('RM_CLEANUP_FAILED'));
    try {
      await expect(writeFileAtomic(target, Buffer.from('NEW'))).rejects.not.toThrow('RM_CLEANUP_FAILED');
    } finally {
      rmSpy.mockRestore();
    }
  });
});
