import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { context } from '../src/ai/testing';
import { ok } from '../src/shared/result';
import { createFakeDialogs, pngBytes } from './testing';

const mockCreateCliAdvisor = jest.fn(() => ({
  analyze: jest.fn(async () => ok({
    conversationTitle: 't', heading: 'h', intro: 'i', symptoms: [], evidence: [],
  })),
  propose: jest.fn(async () => ok({ summary: '', proposals: [], evidence: [] })),
}));
const mockFindCodex = jest.fn<Promise<string | null>, [readonly string[]]>(async () => '/detected/codex');
const mockFindAgy = jest.fn<Promise<string | null>, [readonly string[]]>(async () => '/detected/agy');
const mockThumbnail = jest.fn<Promise<{ isEmpty(): boolean; toDataURL(): string }>, []>(
  async () => ({ isEmpty: () => true, toDataURL: () => 'data:image/png;base64,AA==' }),
);
let mockUserData = tmpdir();
let mockIsPackaged = false;

jest.mock('electron', () => ({
  app: {
    get isPackaged() { return mockIsPackaged; },
    getPath: () => mockUserData,
    getAppPath: () => mockUserData,
  },
  nativeImage: {
    createThumbnailFromPath: (...args: unknown[]) => mockThumbnail(...(args as [])),
  },
  safeStorage: {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (text: string) => Buffer.from(text),
    decryptStringAsync: async (data: Buffer) => ({ result: data.toString() }),
  },
}));

jest.mock('../src/ai/advisor', () => ({
  createAdvisor: jest.fn(),
  createCliAdvisor: (...args: unknown[]) => mockCreateCliAdvisor(...(args as [])),
}));

jest.mock('../src/ai/cli-path', () => ({
  searchDirectories: () => ['/bin'],
  findCodex: (dirs: readonly string[]) => mockFindCodex(dirs),
  findAgy: (dirs: readonly string[]) => mockFindAgy(dirs),
}));

import { createServices } from './services';

beforeEach(async () => {
  mockUserData = await mkdtemp(path.join(tmpdir(), 'services-test-'));
  mockIsPackaged = false;
  // Only Electron sets this.
  Object.assign(process, { resourcesPath: mockUserData });
  mockCreateCliAdvisor.mockClear();
  mockFindCodex.mockClear();
  mockFindAgy.mockClear();
  mockThumbnail.mockClear();
  delete process.env.AI_PATTERN_CODEX_PATH;
  delete process.env.AI_PATTERN_AGY_PATH;
});

afterEach(() => {
  delete process.env.AI_PATTERN_CODEX_PATH;
  delete process.env.AI_PATTERN_AGY_PATH;
});

it('treats empty AI_PATTERN_CODEX_PATH and AI_PATTERN_AGY_PATH as null instead of spawning ""', async () => {
  process.env.AI_PATTERN_CODEX_PATH = '';
  process.env.AI_PATTERN_AGY_PATH = '';
  const { handlers } = createServices(createFakeDialogs());
  await handlers.analyze('r1', context);
  expect(mockCreateCliAdvisor).toHaveBeenCalledWith(expect.objectContaining({
    executable: null,
    agyExecutable: null,
  }));
  expect(mockFindCodex).not.toHaveBeenCalled();
  expect(mockFindAgy).not.toHaveBeenCalled();
});

it('uses explicit env overrides when unpackaged, and ignores them completely when packaged', async () => {
  process.env.AI_PATTERN_CODEX_PATH = '/custom/codex';
  process.env.AI_PATTERN_AGY_PATH = '/custom/agy';

  const unpackaged = createServices(createFakeDialogs());
  await unpackaged.handlers.analyze('r1', context);
  expect(mockCreateCliAdvisor).toHaveBeenLastCalledWith(expect.objectContaining({
    executable: '/custom/codex',
    agyExecutable: '/custom/agy',
  }));

  mockIsPackaged = true;
  const packaged = createServices(createFakeDialogs());
  await packaged.handlers.analyze('r2', context);
  expect(mockCreateCliAdvisor).toHaveBeenLastCalledWith(expect.objectContaining({
    executable: '/detected/codex',
    agyExecutable: '/detected/agy',
  }));
});

it('omits empty thumbnails, includes non-empty thumbnails, and wires removeAttachment/cancelAi handlers', async () => {
  const imgFile = path.join(mockUserData, 'pic.png');
  await writeFile(imgFile, pngBytes(10, 10));
  const dialogs = createFakeDialogs();
  dialogs.openFiles.mockResolvedValue([imgFile]);

  const { handlers } = createServices(dialogs);
  mockThumbnail.mockResolvedValueOnce({ isEmpty: () => true, toDataURL: () => '' });
  const emptyThumb = await handlers.pickAttachments('files');
  expect(emptyThumb.ok && emptyThumb.value[0]?.thumbnail).toBeUndefined();

  mockThumbnail.mockResolvedValueOnce({ isEmpty: () => false, toDataURL: () => 'data:image/png;base64,AA==' });
  const withThumb = await handlers.pickAttachments('files');
  expect(withThumb.ok && withThumb.value[0]?.thumbnail).toBe('data:image/png;base64,AA==');
  if (withThumb.ok) await handlers.removeAttachment(withThumb.value[0]!.id);
  await handlers.cancelAi('nonexistent');
});
