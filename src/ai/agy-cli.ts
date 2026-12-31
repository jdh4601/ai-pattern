import { writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

import { z } from 'zod';

import type { AiError, ContextUsage } from '../shared/ai';
import { err, ok } from '../shared/result';
import type { Result } from '../shared/result';
import type { CliOptions } from './cli';
import { normalizeSchema, preparePayload } from './cli-payload';
import type { PreparedPayload } from './cli-payload';
import { DEFAULT_LIMITS, runProcess, withSearchPath, withTempDir } from './cli-process';
import { errorForEnd, explainFailure, REQUEST_ERRORS } from './cli-result';
import type { CliErrors } from './cli-result';
import { aiError } from './errors';
import { extractPdf } from './pdf';
import type { ModelRequest, SendRequest } from './request';
import type { Think } from './thinking';
import { readAgyUsage } from './usage';

/** Measured on 2026-12-31 with a hard question: 55 seconds for ten solutions, against 304 for gemini-4-neon-high. */
export const AGY_MODEL = 'gemini-helium-medium';

/** Only for the short note that is shown while the answer is worked out. */
const THOUGHT_MODEL = 'gemini-helium-low';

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
  unavailable: aiError('invalid-key', '로그인한 Google 계정으로 Gemini Helium 모델을 사용할 수 없습니다. 계정 상태와 구독을 확인해 주세요.'),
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

const toArguments = (model: string, schemaPath: string | null, settingsPath: string, imageDirectory: string | null): string[] => [
  '-p', '', '--input-format', 'stream-json', '--output-format', 'stream-json',
  '--model', model,
  ...(schemaPath === null ? [] : ['--json-schema', schemaPath]),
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
  }).passthrough(),
});
const deltaEvent = z.object({
  event: z.literal('step_update'),
  step_update: z.object({ step_index: z.number(), step_type: z.literal('agent_response'), text_delta: z.string() }),
});
type AgyResult = z.infer<typeof resultEvent>['result'];

const parseLine = (line: string): unknown => {
  try {
    return JSON.parse(line);
  } catch {
    return null; // A notice that is not part of the output format.
  }
};

/** null for progress events. */
const readResult = (event: unknown): AgyResult | null => resultEvent.safeParse(event).data?.result ?? null;

/** Each step of the agent writes its own text. */
const createTextReader = (onText: (text: string) => void): ((event: unknown) => void) => {
  let step = -1;
  let text = '';
  return (event) => {
    const update = deltaEvent.safeParse(event).data?.step_update;
    if (!update) return;
    text = update.step_index === step ? text + update.text_delta : update.text_delta;
    step = update.step_index;
    onText(text);
  };
};

/** Without an enforced format the JSON may stand inside a code block or a sentence. */
const jsonIn = (text: string): string => text.slice(Math.max(0, text.indexOf('{')), text.lastIndexOf('}') + 1) || text;

const formatInstruction = (schema: Record<string, unknown>): string =>
  `\n[응답 형식]\n아래 JSON Schema에 맞는 JSON 객체 하나만 출력한다. 필드는 스키마에 나온 순서대로 쓰고, 코드 블록이나 다른 설명은 붙이지 않는다.\n${JSON.stringify(normalizeSchema(schema))}\n`;

const toReply = ({ status, structured_output: structured, response, error }: AgyResult, stderr: string): Result<string, AiError> => {
  if (status !== 'SUCCESS') {
    const message = typeof error === 'string' ? error : JSON.stringify(error ?? '');
    return err(explainFailure(message, stderr, AGY_ERRORS) ?? aiError('invalid-response'));
  }
  if (structured !== undefined && structured !== null) return ok(JSON.stringify(structured));
  const text = response?.trim() ?? '';
  return text === '' ? err(AGY_ERRORS.noStructure) : ok(text);
};

interface AgyRun { executable: string; options: AgyCliOptions; payload: PreparedPayload; settingsPath: string; signal: AbortSignal | undefined }

/** The CLI holds back the text until the end when it enforces a format, so `schemaPath` is null while streaming. */
const runAgy = async (
  { executable, options, payload, settingsPath, signal }: AgyRun, prompt: string, schemaPath: string | null,
  onText?: (text: string) => void, onUsage?: (usage: ContextUsage) => void,
): Promise<Result<string, AiError>> => {
  const { workingDirectory, env, readPdf: _readPdf, model = AGY_MODEL, ...limits } = options;
  const imageDirectory = payload.images.length > 0 ? payload.imageDirectory : null;
  const readText = onText && createTextReader(onText);
  let result: AgyResult | null = null as AgyResult | null;
  const { end, stderr } = await runProcess({
    executable,
    args: toArguments(model, schemaPath, settingsPath, imageDirectory),
    cwd: workingDirectory,
    env: withSearchPath(executable, Object.fromEntries(Object.entries(env).filter(([name]) => !OTHER_ACCOUNT.test(name)))),
    input: `${JSON.stringify({ event: 'user', message: { role: 'user', content: prompt } })}\n`,
    limits: { ...DEFAULT_LIMITS, ...limits },
    signal,
    onLine: (line) => {
      const event = parseLine(line);
      readText?.(event);
      result = readResult(event) ?? result;
      return result !== null;
    },
  });
  const failure = errorForEnd(end, AGY_ERRORS);
  if (failure) return err(failure);
  if (result !== null) {
    const reply = toReply(result, stderr);
    if (reply.ok) {
      const usage = readAgyUsage(result, model);
      if (usage) onUsage?.(usage);
    }
    return reply;
  }
  return err(explainFailure(null, stderr, AGY_ERRORS) ?? (end === 'timed-out' ? AGY_ERRORS.timedOut : AGY_ERRORS.exited));
};

const ask = async (
  executable: string, options: AgyCliOptions, request: ModelRequest, tempDir: string, signal: AbortSignal | undefined,
): Promise<Result<string, AiError>> => {
  const { env, readPdf = extractPdf } = options;
  const payload = await preparePayload(request, tempDir, readPdf, signal, true);
  if (!payload.ok) return payload;
  const { prompt, schemaPath, images, imageDirectory } = payload.value;
  const settingsPath = path.join(tempDir, 'settings.json');
  await writeFile(settingsPath, JSON.stringify(toSettings(images.length > 0 ? imageDirectory : null, env.HOME || homedir())));

  const run: AgyRun = { executable, options, payload: payload.value, settingsPath, signal };
  if (request.onText) {
    let streamedUsage: ContextUsage | undefined;
    const streamed = await runAgy(
      run, `${prompt}${formatInstruction(request.format.schema)}`, null, request.onText, (usage) => { streamedUsage = usage; },
    );
    if (!streamed.ok && streamed.error !== AGY_ERRORS.noStructure) return streamed;
    const text = streamed.ok ? jsonIn(streamed.value) : '';
    if (streamed.ok && (request.accepts?.(text) ?? true)) {
      if (streamedUsage) request.onUsage?.(streamedUsage);
      return ok(text);
    }
    request.onText('');
  }
  return runAgy(run, prompt, schemaPath, undefined, request.onUsage);
};

/** Uses the Antigravity CLI (Gemini Helium) that is installed and logged in on this Mac. */
export const sendWithAgyCli = (options: AgyCliOptions): SendRequest => async (request, signal) => {
  const { executable } = options;
  if (executable === null) return err(AGY_ERRORS.notInstalled);
  if (signal?.aborted) return err(aiError('cancelled'));
  return withTempDir('ai-pattern-agy-', (tempDir) => ask(executable, options, request, tempDir, signal));
};

export const thinkWithAgy = (options: AgyCliOptions): Think => async (prompt, onText, signal) => {
  const { executable } = options;
  if (executable === null) return;
  await withTempDir('ai-pattern-thought-', async (tempDir) => {
    const settingsPath = path.join(tempDir, 'settings.json');
    await writeFile(settingsPath, JSON.stringify(toSettings(null, options.env.HOME || homedir())));
    const payload: PreparedPayload = { prompt, schemaPath: '', imageDirectory: tempDir, images: [] };
    await runAgy({ executable, options: { ...options, model: THOUGHT_MODEL }, payload, settingsPath, signal }, prompt, null, onText);
  });
};
