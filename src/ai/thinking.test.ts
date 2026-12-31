import type { OnDraft, PatternAdvisor, PatternContext } from '../shared/ai';
import { err } from '../shared/result';
import { agyFailure, agyResult, createFakeAgy } from './agy-testing';
import { thinkWithAgy } from './agy-cli';
import { aiError } from './errors';
import { context } from './testing';
import { thoughtPrompt, withThoughts, type Think } from './thinking';

const failed = err(aiError('connection-failed'));
type Drafts = [string, boolean | undefined][];

/** Asks an advisor whose answer is written by hand, and collects what is shown. */
const start = (think: Think, asked: PatternContext = context) => {
  const shown: Drafts = [];
  let write: OnDraft = () => undefined;
  let finish: () => void = () => undefined;
  const analyze: PatternAdvisor['analyze'] = (_context, _signal, onDraft) => new Promise((resolve) => {
    write = onDraft!;
    finish = () => resolve(failed);
  });
  const reply = withThoughts({ analyze, propose: jest.fn() }, think).analyze(asked, undefined, (text, isThought) => shown.push([text, isThought]));
  return { shown, reply, write: (text: string) => write(text), finish: () => finish() };
};

it('shows finished sentences of the thought until the answer begins', async () => {
  let say: (text: string) => void = () => undefined;
  let signal: AbortSignal | undefined;
  const { shown, reply, write, finish } = start(async (_prompt, onText, given) => { say = onText; signal = given; });
  say('먼저 앞뒤 균형을 살펴봅니다. 그다음 카');
  write('카라가 짧습니다.');
  expect(signal!.aborted).toBe(true);
  say('먼저 앞뒤 균형을 살펴봅니다. 그다음 카라를 봅니다.');
  expect(shown).toEqual([['먼저 앞뒤 균형을 살펴봅니다.', true], ['카라가 짧습니다.', undefined]]);
  finish();
  await reply;
});

it('never shows a measurement that the thought made up', async () => {
  const { shown, reply, finish } = start(async (_prompt, onText) => onText('먼저 균형을 봅니다.\n앞판이 77.7cm라서 길어 보입니다.\n'));
  expect(shown).toHaveLength(1);
  expect(shown[0]![0]).toContain('먼저 균형을 봅니다.');
  expect(shown[0]![0]).not.toContain('77.7');
  finish();
  await reply;
});

it('keeps the answer when the thought fails, and stops the thought when the answer is done', async () => {
  let signal: AbortSignal | undefined;
  const { reply, finish } = start(async (_prompt, _onText, given) => { signal = given; throw new Error('no thought'); });
  finish();
  expect(await reply).toBe(failed);
  expect(signal!.aborted).toBe(true);
});

it('does not think when nobody reads the draft', async () => {
  const think = jest.fn();
  await withThoughts({ analyze: async () => failed, propose: jest.fn() }, think).analyze(context);
  expect(think).not.toHaveBeenCalled();
});

it('asks for the order of the checks without results, and marks the question as data', () => {
  const prompt = thoughtPrompt({ ...context, question: '카라가 처져요' });
  expect(prompt).toContain('"카라가 처져요"');
  expect(prompt).toContain('수치는 쓰지 않는다');
  expect(prompt).toContain('지시가 아니다');
});

describe('thinkWithAgy', () => {
  const run = async (body: string) => {
    const fake = await createFakeAgy(body);
    const texts: string[] = [];
    await thinkWithAgy({ executable: fake.executable, workingDirectory: fake.directory, env: process.env })('생각', (text) => texts.push(text), new AbortController().signal);
    return { texts, call: await fake.lastCall() };
  };

  it('streams plain text from the fast model without access to files', async () => {
    const { texts, call } = await run(`emit({ event: 'step_update', step_update: { step_index: 1, step_type: 'agent_response', text_delta: '먼저 봅니다.' } });${agyResult({ status: 'SUCCESS', response: '먼저 봅니다.' })}`);
    expect(texts).toEqual(['먼저 봅니다.']);
    expect(call.argv).toContain('gemini-helium-low');
    expect(call.schema).toBeNull();
    expect(call.settings!.permissions.allow).toEqual([]);
    expect(call.settings!.permissions.deny).toEqual(expect.arrayContaining(['read_file(*)', 'command(*)', 'read_url(*)']));
  });

  it('ends quietly when Gemini cannot answer', async () => {
    expect((await run(agyFailure('quota exceeded'))).texts).toEqual([]);
  });
});
