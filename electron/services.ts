import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

import Anthropic from '@anthropic-ai/sdk';
import { app, nativeImage, safeStorage } from 'electron';

import { createAdvisor, createCliAdvisor } from '../src/ai/advisor';
import type { ReadAttachment } from '../src/ai/attachments';
import { findClaude, searchDirectories } from '../src/ai/cli-path';
import type { PatternAdvisor } from '../src/shared/ai';
import { chooseAdvisor, createAiService } from './ai-service';
import type { AiService } from './ai-service';
import { createApiKeyStore } from './api-key';
import type { Encryption } from './api-key';
import { createAttachmentStore } from './attachment-store';
import { createConversationStore } from './conversations';
import type { Dialogs } from './dialogs';
import { createDxfFiles } from './dxf-files';
import type { DesktopHandlers } from './ipc-schemas';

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

/** Any other base URL is read by the SDK from ANTHROPIC_BASE_URL. */
const createApi = (readAttachment: ReadAttachment) => (apiKey: string): PatternAdvisor =>
  createAdvisor({ client: new Anthropic({ apiKey, authToken: null }), readAttachment });

const createCli = (readAttachment: ReadAttachment, userData: string) => async (): Promise<PatternAdvisor> => {
  const workingDirectory = path.join(userData, 'claude-cli');
  await mkdir(workingDirectory, { recursive: true });
  // Only for end-to-end tests. An installed app must not run a program named by its environment.
  const override = app.isPackaged ? undefined : process.env.AI_PATTERN_CLAUDE_PATH;
  const executable = override ?? await findClaude(searchDirectories(process.env, homedir()));
  return createCliAdvisor({ executable, workingDirectory, env: process.env, readAttachment });
};

export interface Services { handlers: DesktopHandlers; ai: AiService }

export const createServices = (dialogs: Dialogs): Services => {
  const userData = app.getPath('userData');
  const files = createDxfFiles(dialogs);
  const attachments = createAttachmentStore({ dialogs, createThumbnail });
  const apiKey = createApiKeyStore({ directory: userData, encryption: keychain });
  const conversations = createConversationStore(path.join(userData, 'conversations'));
  const ai = createAiService({
    choose: chooseAdvisor({
      readStoredKey: apiKey.read,
      env: process.env,
      createApi: createApi(attachments.read),
      createCli: createCli(attachments.read, userData),
    }),
    checkAttachments: attachments.checkTotal,
  });
  return {
    ai,
    handlers: {
      ...files,
      pickAttachments: attachments.pick,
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
    },
  };
};
