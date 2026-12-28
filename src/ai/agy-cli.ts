import { writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

import { z } from 'zod';

import type { AiError } from '../shared/ai';
import { err, ok } from '../shared/result';
import type { Result } from '../shared/result';
import type { CliOptions } from './cli';
import { preparePayload } from './cli-payload';
import { DEFAULT_LIMITS, runProcess, withSearchPath, withTempDir } from './cli-process';
import { errorForEnd, explainFailure, REQUEST_ERRORS } from './cli-result';
import type { CliErrors } from './cli-result';
import { aiError } from './errors';
import { extractPdf } from './pdf';
import type { ModelRequest, SendRequest } from './request';

export const AGY_FALLBACK_MODEL = 'gemini-4-neon-high';

export interface AgyCliOptions extends CliOptions { model?: string }

const AGY_ERRORS: CliErrors = {
  ...REQUEST_ERRORS,
  notInstalled: aiError(
    'missing-key',
    'Antigravity CLI(agy)를 찾지 못했습니다. 설치한 뒤 터미널에서 agy login으로 로그인하거나 설정에서 Claude API 키를 등록해 주세요.',
  ),
  notStarted: aiError('connection-failed', '연결 실패: Antigravity CLI를 실행하지 못했습니다. 터미널에서 agy가 실행되는지 확인해 주세요.'),
  outdated: aiError(
    'missing-key',
    '설치된 Antigravity CLI가 이 앱에 필요한 기능을 지원하지 않습니다. 터미널에서 agy update로 업데이트해 주세요.',
  ),
  loggedOut: aiError('missing-key', 'Antigravity CLI에 로그인되어 있지 않습니다. 터미널에서 agy login으로 로그인해 주세요.'),
  usageLimit: aiError('rate-limited', 'Gemini 사용 한도에 도달했거나 요청이 많아 제한되었습니다. 한도가 초기화된 뒤 다시 보내 주세요.'),
  noCredit: aiError('no-credit', 'Google 계정의 잔액이나 결제 상태를 확인할 수 없습니다. 계정 상태를 확인해 주세요.'),
  unavailable: aiError('invalid-key', '로그인한 Google 계정으로 Gemini 4 Neon 모델을 사용할 수 없습니다. 계정 상태와 구독을 확인해 주세요.'),
  connection: aiError('connection-failed', '연결 실패: Gemini에 연결하지 못했거나 응답이 끊어졌습니다. 잠시 후 다시 보내 주세요.'),
  timedOut: aiError('connection-failed', '연결 실패: Gemini가 오랫동안 응답하지 않아 중단했습니다. 잠시 후 다시 보내 주세요.'),
  exited: aiError('connection-failed', '연결 실패: Antigravity CLI가 응답하지 않고 종료되었습니다. 잠시 후 다시 보내 주세요.'),
};

/** Variables that can switch the account, the model provider or the endpoint. */
const OTHER_ACCOUNT = /^(?:GEMINI|GOOGLE|AGY|ANTIGRAVITY|VERTEX|OPENAI|CODEX|ANTHROPIC|CLAUDE_CODE)_/;

/** Tools that reach outside the answer. Unlike Codex, `agy` has no switch that removes its tools. */
const DENIED_TOOLS: readonly string[] = ['command(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)', 'mcp(*)'];
const PRIVATE_FOLDERS: readonly string[] = [
  '/Users', '/Volumes', '/Library', '/Applications', '/opt', '/usr', '/etc', '/private/etc', '/tmp', '/private/tmp', '/System',
  '/private/var/root', '/private/var/tmp', '/private/var/db', '/private/var/log',
];

/** A denied folder also covers what is allowed inside it, so the parents of `imageDirectory` are left out. */
export const deniedFolders = (imageDirectory: string, home: string): readonly string[] =>
  [...new Set([...PRIVATE_FOLDERS, home.replace(/\/+$/, '')])].filter((folder) => !`${imageDirectory}/`.startsWith(`${folder}/`));

/**
 * Text in an attachment may tell the agent to read local files and pass them on.
 * Images are given as files, so only then may it read, and only outside the folders of the user.
 */
const toSettings = (imageDirectory: string | null, home: string): object => ({
  allowNonWorkspaceAccess: false,
  permissions: {
    allow: imageDirectory === null ? [] : [`read_file(${imageDirectory})`],
    ask: [],
    deny: [
      ...DENIED_TOOLS,
      ...(imageDirectory === null
        ? ['read_file(*)']
        : deniedFolders(imageDirectory, home).map((folder) => `read_file(${folder})`)),
    ],
  },
});

const toArguments = (model: string, schemaPath: string, settingsPath: string, imageDirectory: string | null): string[] => [
  '-p', '', '--input-format', 'stream-json', '--output-format', 'stream-json',
  '--model', model,
  '--json-schema', schemaPath,
  '--settings', settingsPath,
  '--disable-slash-commands', '--no-server', '--sandbox',
  ...(imageDirectory === null ? [] : ['--add-dir', imageDirectory]),
];

const resultEvent = z.object({
  event: z.literal('result'),
  result: z.object({
    status: z.string(),
    structured_output: z.unknown().optional(),
    response: z.string().nullish(),
    error: z.unknown().optional(),
  }),
});
type AgyResult = z.infer<typeof resultEvent>['result'];

/** null for progress events and for notices that are not JSON. */
const readResult = (line: string): AgyResult | null => {
  try {
    const parsed = resultEvent.safeParse(JSON.parse(line));
    return parsed.success ? parsed.data.result : null;
  } catch {
    return null;
  }
};

const toReply = ({ status, structured_output: structured, response, error }: AgyResult, stderr: string): Result<string, AiError> => {
  if (status !== 'SUCCESS') {
    const message = typeof error === 'string' ? error : JSON.stringify(error ?? '');
    return err(explainFailure(message, stderr, AGY_ERRORS) ?? aiError('invalid-response'));
  }
  if (structured !== undefined && structured !== null) return ok(JSON.stringify(structured));
  const text = response?.trim() ?? '';
  return text === '' ? err(AGY_ERRORS.noStructure) : ok(text);
};

const ask = async (
  executable: string, options: AgyCliOptions, request: ModelRequest, tempDir: string, signal: AbortSignal | undefined,
): Promise<Result<string, AiError>> => {
  const { workingDirectory, env, readPdf = extractPdf, model = AGY_FALLBACK_MODEL, ...limits } = options;
  const payload = await preparePayload(request, tempDir, readPdf, signal, true);
  if (!payload.ok) return payload;
  const imageDirectory = payload.value.images.length > 0 ? payload.value.imageDirectory : null;
  const settingsPath = path.join(tempDir, 'settings.json');
  await writeFile(settingsPath, JSON.stringify(toSettings(imageDirectory, env.HOME || homedir())));

  let result: AgyResult | null = null as AgyResult | null;
  const { end, stderr } = await runProcess({
    executable,
    args: toArguments(model, payload.value.schemaPath, settingsPath, imageDirectory),
    cwd: workingDirectory,
    env: withSearchPath(executable, Object.fromEntries(Object.entries(env).filter(([name]) => !OTHER_ACCOUNT.test(name)))),
    input: `${JSON.stringify({ event: 'user', message: { role: 'user', content: payload.value.prompt } })}\n`,
    limits: { ...DEFAULT_LIMITS, ...limits },
    signal,
    onLine: (line) => {
      result = readResult(line) ?? result;
      return result !== null;
    },
  });
  const failure = errorForEnd(end, AGY_ERRORS);
  if (failure) return err(failure);
  if (result !== null) return toReply(result, stderr);
  return err(explainFailure(null, stderr, AGY_ERRORS) ?? (end === 'timed-out' ? AGY_ERRORS.timedOut : AGY_ERRORS.exited));
};

/** Uses the Antigravity CLI (Gemini 4 Neon) that is installed and logged in on this Mac. */
export const sendWithAgyCli = (options: AgyCliOptions): SendRequest => async (request, signal) => {
  const { executable } = options;
  if (executable === null) return err(AGY_ERRORS.notInstalled);
  if (signal?.aborted) return err(aiError('cancelled'));
  return withTempDir('ai-pattern-agy-', (tempDir) => ask(executable, options, request, tempDir, signal));
};
