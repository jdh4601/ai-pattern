import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

import { app, nativeImage, safeStorage, shell } from 'electron';

import { createAdvisor, createCliAdvisor } from '../src/ai/advisor';
import { createApiClient } from '../src/ai/api';
import type { ReadAttachment } from '../src/ai/attachments';
import { findAgy, findCodex, searchDirectories } from '../src/ai/cli-path';
import type { PatternAdvisor } from '../src/shared/ai';
import { ok } from '../src/shared/result';
import { chooseAdvisor, createAiService } from './ai-service';
import type { AiService, AiServiceOptions } from './ai-service';
import { createApiKeyStore } from './api-key';
import type { Encryption } from './api-key';
import { createAttachmentStore } from './attachment-store';
import { createConversationStore } from './conversations';
import type { Dialogs } from './dialogs';
import { createDxfFiles } from './dxf-files';
import { createFileNotes, withDirections } from './file-notes';
import { versionRecord, type DesktopHandlers } from './ipc-schemas';
import { createVersionStore } from './version-history';

const THUMBNAIL_SIZE = { width: 96, height: 96 };

const keychain: Encryption = {
  isAvailable: () => safeStorage.isAsyncEncryptionAvailable(),
  encrypt: (text) => safeStorage.encryptStringAsync(text),
  decrypt: async (data) => (await safeStorage.decryptStringAsync(data)).result,
};

const createThumbnail = async (file: string): Promise<string | undefined> => {
  const image = await nativeImage.createThumbnailFromPath(file, THUMBNAIL_SIZE);
  return image.isEmpty() ? undefined : image.toDataURL();
};

const createApi = (readAttachment: ReadAttachment) => (apiKey: string): PatternAdvisor =>
  createAdvisor({ client: createApiClient(apiKey), readAttachment });

const createCli = (readAttachment: ReadAttachment, userData: string) => async (): Promise<PatternAdvisor> => {
  const workingDirectory = path.join(userData, 'codex-cli');
  await mkdir(workingDirectory, { recursive: true });
  const dirs = searchDirectories(process.env, homedir());
  // Only for end-to-end tests. An installed app must not run a program named by its environment.
  const codexOverride = app.isPackaged ? undefined : process.env.AI_PATTERN_CODEX_PATH;
  const agyOverride = app.isPackaged ? undefined : process.env.AI_PATTERN_AGY_PATH;
  const executable = codexOverride === '' ? null : (codexOverride ?? await findCodex(dirs));
  const agyExecutable = agyOverride === '' ? null : (agyOverride ?? await findAgy(dirs));
  return createCliAdvisor({ executable, agyExecutable, workingDirectory, env: process.env, readAttachment });
};

export interface Services { handlers: DesktopHandlers; ai: AiService }

export const createServices = (dialogs: Dialogs, onDraft?: AiServiceOptions['onDraft']): Services => {
  const userData = app.getPath('userData');
  const templates = path.join(userData, 'templates');
  const files = createDxfFiles(dialogs, {
    // electron-builder.yml copies the folder next to the program.
    bundled: path.join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'templates'),
    templates,
    exports: app.getPath('documents'),
  });
  const notes = createFileNotes(path.join(userData, 'file-notes'));
  const attachments = createAttachmentStore({ dialogs, createThumbnail });
  const apiKey = createApiKeyStore({ directory: userData, encryption: keychain });
  const conversations = createConversationStore(path.join(userData, 'conversations'));
  const versions = createVersionStore(path.join(userData, 'version-history'), versionRecord);
  const ai = createAiService({
    choose: chooseAdvisor({
      readStoredKey: apiKey.read,
      createApi: createApi(attachments.read),
      createCli: createCli(attachments.read, userData),
    }),
    checkAttachments: attachments.checkTotal,
    onDraft,
  });
  return {
    ai,
    handlers: {
      ...files,
      ...withDirections(files, notes),
      openTemplateFolder: async () => {
        await mkdir(templates, { recursive: true });
        const problem = await shell.openPath(templates);
        if (problem) throw new Error(problem);
        return ok(undefined);
      },
      pickAttachments: attachments.pick,
      attachDropped: attachments.drop,
      removeAttachment: async (id) => attachments.remove(id),
      analyze: ai.analyze,
      propose: ai.propose,
      cancelAi: async (requestId) => ai.cancel(requestId),
      hasApiKey: apiKey.has,
      setApiKey: apiKey.save,
      clearApiKey: apiKey.clear,
      listConversations: conversations.list,
      loadConversation: conversations.load,
      saveConversation: conversations.save,
      loadVersionHistory: async (documentId, scope) => {
        const fingerprint = files.originalFingerprint(documentId);
        return fingerprint ? versions.load(fingerprint, scope) : [];
      },
      appendVersion: async (documentId, scope, record) => {
        const fingerprint = files.originalFingerprint(documentId);
        if (!fingerprint) throw new Error('열린 파일을 찾지 못했습니다.');
        await versions.append(fingerprint, scope, record);
      },
    },
  };
};
