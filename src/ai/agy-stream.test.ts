import { err } from '../shared/result';
import { agySuccess, createFakeAgy } from './agy-testing';
import { sendWithAgyCli } from './agy-cli';
import { sendWithFallback } from './fallback';
import { aiError } from './errors';
import { ANALYSIS_FORMAT } from './contract';
import { createFakeClient, messageEvents, streamOf } from './testing';
import { sendWithApi } from './api';

const delta = (text: string, step = 1): string =>
  `emit(${JSON.stringify({ event: 'step_update', step_update: { step_index: step, step_type: 'agent_response', text_delta: text } })});`;
const result = (response: string): string => `emit(${JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response } })});`;

const setUp = async (body: string) => {
  const agy = await createFakeAgy(body);
  const texts: string[] = [];
  const send = sendWithAgyCli({ executable: agy.executable, workingDirectory: agy.directory, env: {} });
  const request = {
    system: '지시', content: [{ type: 'text' as const, text: '질문' }], format: ANALYSIS_FORMAT,
    onText: (text: string) => { texts.push(text); }, accepts: (text: string) => text === '{"a":1}',
  };
  return { ...agy, send, request, texts };
};

it('passes on the text of Gemini as it grows and asks for the format in the prompt', async () => {
  const { send, request, texts, lastCall } = await setUp(`${delta('{"a"')}${delta(':1}')}${result('```json\n{"a":1}\n```')}`);
  expect(await send(request)).toEqual({ ok: true, value: '{"a":1}' });
  expect(texts).toEqual(['{"a"', '{"a":1}']);
  const { argv, stdin } = await lastCall();
  expect(argv).not.toContain('--json-schema');
  expect(stdin).toContain('conversationTitle');
});

it('asks once more with the enforced format when the streamed reply does not fit', async () => {
  const { send, request, texts, lastCall } = await setUp(
    `if (argv.includes('--json-schema')) { ${agySuccess({ a: 1 })} } else { ${delta('틀린 답')}${result('틀린 답')} }`);
  expect(await send(request)).toEqual({ ok: true, value: '{"a":1}' });
  expect(texts).toEqual(['틀린 답', '']);
  expect((await lastCall()).argv).toContain('--json-schema');
});

it('clears the text of the first service before the second one answers', async () => {
  const texts: string[] = [];
  const primary = jest.fn(async (request: { onText?(text: string): void }) => { request.onText?.('쓰다 만 글'); return err(aiError('rate-limited')); });
  const fallback = jest.fn(async () => ({ ok: true as const, value: 'x' }));
  await sendWithFallback(primary, fallback)({ system: '', content: [], format: ANALYSIS_FORMAT, onText: (text) => { texts.push(text); } });
  expect(texts).toEqual(['쓰다 만 글', '']);
});

it('passes on the text of the Claude API as it grows', async () => {
  const texts: string[] = [];
  const events = messageEvents({ text: 'ab' });
  const { client } = createFakeClient(() => streamOf([...events.slice(0, 3), events[2]!, ...events.slice(3)].join('')));
  const reply = await sendWithApi(client)({ system: 's', content: [], format: ANALYSIS_FORMAT, onText: (text) => { texts.push(text); } });
  expect(reply).toEqual({ ok: true, value: 'abab' });
  expect(texts).toEqual(['ab', 'abab']);
});
