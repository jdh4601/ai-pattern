import { access, mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

import type { AiError } from '../src/shared/ai';
import { err, ok } from '../src/shared/result';
import type { Result } from '../src/shared/result';
import { writeFileAtomic } from './atomic-write';
import { errorCode, logFailure } from './log';

/** Backed by Electron's safeStorage, which keeps its own key in the macOS Keychain. */
export interface Encryption {
  isAvailable(): Promise<boolean>;
  encrypt(text: string): Promise<Buffer>;
  decrypt(data: Buffer): Promise<string>;
}

export interface ApiKeyStore {
  has(): Promise<boolean>;
  /** null when no key has been stored. */
  read(): Promise<Result<string | null, AiError>>;
  save(key: string): Promise<Result<void, AiError>>;
  clear(): Promise<Result<void, AiError>>;
}

const KEY_FORM = /^sk-ant-[\w-]{20,}$/;
const fail = (code: AiError['code'], message: string): Result<never, AiError> => err({ code, message });

export const createApiKeyStore = ({ directory, encryption }: { directory: string; encryption: Encryption }): ApiKeyStore => {
  const file = path.join(directory, 'api-key.bin');
  return {
    has: async () => {
      try {
        await access(file);
        return true;
      } catch {
        return false; // No key has been stored.
      }
    },
    read: async () => {
      try {
        return ok(await encryption.decrypt(await readFile(file)));
      } catch (error) {
        if (errorCode(error) === 'ENOENT') return ok(null);
        logFailure('read API key', error);
        return fail('missing-key', '저장된 API 키를 읽지 못했습니다. 설정에서 API 키를 다시 등록하거나 삭제해 주세요.');
      }
    },
    save: async (input) => {
      const key = input.trim();
      if (!KEY_FORM.test(key)) return fail('invalid-key', 'API 키의 형식이 맞지 않습니다. sk-ant-로 시작하는 키 전체를 입력해 주세요.');
      try {
        if (!await encryption.isAvailable()) {
          return fail('missing-key', '이 Mac의 키체인을 사용할 수 없어 API 키를 저장하지 않았습니다. 키체인 접근을 허용한 뒤 다시 시도해 주세요.');
        }
        const encrypted = await encryption.encrypt(key);
        await mkdir(directory, { recursive: true });
        await writeFileAtomic(file, encrypted, { mode: 0o600 });
        return ok(undefined);
      } catch (error) {
        logFailure('save API key', error);
        return fail('missing-key', 'API 키를 암호화해 저장하지 못했습니다. 다시 시도해 주세요.');
      }
    },
    clear: async () => {
      try {
        await rm(file, { force: true });
        return ok(undefined);
      } catch (error) {
        logFailure('clear API key', error);
        return fail('missing-key', 'API 키를 삭제하지 못했습니다. 키가 아직 저장되어 있습니다. 다시 시도해 주세요.');
      }
    },
  };
};
