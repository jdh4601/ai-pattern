import { err, ok } from '../shared/result';
import { createCliAdvisor } from './advisor';
import type { ReadAttachment } from './attachments';
import type { CliOptions } from './cli';
import { emitting, isRunning, successEvents, waitUntil } from './cli-testing';
import { answering, createFakeServer } from './codex-server-testing';
import type { FakeServerOptions } from './codex-server-testing';
import { ANALYSIS_SYSTEM } from './prompt';
import { neckAdviceReply, analysisReply, context, solutionRequest } from './testing';

const intro = '목둘레가 카라보다 깁니다. 카라는 9999mm입니다. 달림선을 확인하세요.';
const reply = { ...analysisReply, intro, evidence: [] };
const checked = '목둘레가 카라보다 깁니다. 달림선을 확인하세요.';
const viaExec = emitting(...successEvents({ ...analysisReply, intro: '한 번에 온 답변입니다.' }));

const setUp = async (options: FakeServerOptions, cli: Partial<CliOptions> = {}, readAttachment?: ReadAttachment) => {
  const fake = await createFakeServer({ exec: viaExec, ...options });
  const drafts: string[] = [];
  const advisor = createCliAdvisor({
    executable: fake.executable, workingDirectory: fake.directory, env: {}, ...cli,
    readAttachment: readAttachment ?? (async () => err({ message: '없는 첨부입니다.' })),
  });
  const commands = async () => (await fake.calls()).map(({ argv }) => argv[0]);
  return { ...fake, advisor, drafts, commands, onDraft: (text: string) => { drafts.push(text); } };
};

it('shows each checked sentence before the answer is complete', async () => {
  const { advisor, drafts, onDraft, commands } = await setUp({ events: answering(JSON.stringify(reply)) });
  expect(await advisor.analyze(context, undefined, onDraft)).toMatchObject({ ok: true, value: { intro: checked } });
  expect(drafts).toEqual(['목둘레가 카라보다 깁니다.', checked]);
  expect(await commands()).not.toContain('exec');
});

it('streams the summary of the solutions', async () => {
  const { advisor, drafts, onDraft } = await setUp({ events: answering(JSON.stringify(neckAdviceReply)) });
  expect(await advisor.propose(solutionRequest, undefined, onDraft)).toEqual(ok(neckAdviceReply));
  expect(drafts).toEqual([neckAdviceReply.summary]);
});

it('accepts a number that the model read in an image as soon as its note has arrived', async () => {
  const withImage = { evidence: [{ attachmentId: 'photo', note: '품 9999mm' }], heading: '품', conversationTitle: '품', intro: '사진의 품은 9999mm입니다. 확인하세요.', symptoms: [] };
  const { advisor, drafts, onDraft, calls } = await setUp({ events: answering(JSON.stringify(withImage)) }, {},
    async () => ok({ kind: 'image', name: '사진.png', mediaType: 'image/png', data: new Uint8Array([1]) }));
  await advisor.analyze({ ...context, attachmentIds: ['photo'] }, undefined, onDraft);
  expect(drafts[0]).toBe('사진의 품은 9999mm입니다.');
  const turn = (await calls()).at(-1)!.received.find(({ method }) => method === 'turn/start')!;
  expect(turn.params.input).toEqual([{ type: 'text', text: expect.any(String) }, { type: 'localImage', path: expect.stringContaining('image-1.png') }]);
});

it('switches off every tool server and tool before it asks', async () => {
  const { advisor, onDraft, calls } = await setUp({ servers: ['rea', '21st'], events: answering(JSON.stringify(reply)) });
  await advisor.analyze(context, undefined, onDraft);
  const { argv, received } = (await calls()).at(-1)!;
  expect(argv).toEqual(expect.arrayContaining([
    'app-server', 'mcp_servers.rea.enabled=false', 'mcp_servers.21st.enabled=false', 'web_search="disabled"', 'notify=[]', 'shell_tool', 'plugins',
  ]));
  expect(received.map(({ method }) => method)).toEqual(['initialize', 'initialized', 'thread/start', 'mcpServerStatus/list', 'turn/start']);
  expect(received[2]!.params).toMatchObject({ model: 'gpt-6.2-sol', ephemeral: true, sandbox: 'read-only', approvalPolicy: 'never' });
  expect(received[4]!.params).toMatchObject({ threadId: 't', effort: 'high', outputSchema: { type: 'object' } });
  expect(JSON.stringify(received[4]!.params.input)).toContain(JSON.stringify(ANALYSIS_SYSTEM).slice(1, 60));
});

it.each<[string, FakeServerOptions]>([
  ['a tool is left', { left: [{ name: 'rea', tools: { open: {} } }] }],
  ['a server has a name that cannot be switched off', { servers: ['a.b'] }],
  ['the sandbox is not read-only', { sandbox: 'dangerFullAccess' }],
])('never sends the question to the app server when %s', async (_name, options) => {
  const { advisor, onDraft, calls, commands } = await setUp(options);
  expect(await advisor.analyze(context, undefined, onDraft)).toMatchObject({ ok: true, value: { intro: '한 번에 온 답변입니다.' } });
  expect((await calls()).flatMap(({ received }) => received).map(({ method }) => method)).not.toContain('turn/start');
  expect((await commands()).at(-1)).toBe('exec');
});

it('stops and starts over without streaming when a tool is used after all', async () => {
  const tool = { method: 'item/started', params: { item: { type: 'mcpToolCall', id: 'x' } } };
  const { advisor, drafts, onDraft } = await setUp({ events: [...answering(JSON.stringify(reply)).slice(0, -2), tool] });
  expect(await advisor.analyze(context, undefined, onDraft)).toMatchObject({ ok: true, value: { intro: '한 번에 온 답변입니다.' } });
  expect(drafts.at(-1)).toBe('');
});

it('uses codex exec when the app server does not respond in time', async () => {
  const { advisor, onDraft, commands } = await setUp({ isSilent: true }, { setupTimeoutMs: 700 });
  expect((await advisor.analyze(context, undefined, onDraft)).ok).toBe(true);
  expect((await commands()).at(-1)).toBe('exec');
});

it('explains a failed turn and does not ask a second time', async () => {
  const failed = { method: 'turn/completed', params: { turn: { status: 'failed', error: { message: 'You have hit your usage limit' } } } };
  const { advisor, onDraft, commands } = await setUp({ events: [failed] });
  expect(await advisor.analyze(context, undefined, onDraft)).toMatchObject({ ok: false, error: { code: 'rate-limited' } });
  expect(await commands()).not.toContain('exec');
});

it('does not show progress notes of the model', async () => {
  const note = [
    { method: 'item/started', params: { item: { type: 'agentMessage', id: 'c', phase: 'commentary' } } },
    { method: 'item/agentMessage/delta', params: { itemId: 'c', delta: '{"intro":"살펴보는 중입니다. 곧' } },
  ];
  const { advisor, drafts, onDraft } = await setUp({ events: [...note, ...answering(JSON.stringify(reply))] });
  await advisor.analyze(context, undefined, onDraft);
  expect(drafts[0]).toBe('목둘레가 카라보다 깁니다.');
});

it('cancels while the answer is being written and leaves no process', async () => {
  const { advisor, onDraft, drafts, calls, commands } = await setUp({ events: answering(JSON.stringify(reply)).slice(0, -2) });
  const controller = new AbortController();
  const pending = advisor.analyze(context, controller.signal, onDraft);
  await waitUntil(() => drafts.length > 0);
  controller.abort();
  expect(await pending).toMatchObject({ ok: false, error: { code: 'cancelled' } });
  const { pid } = (await calls()).at(-1)!;
  await waitUntil(() => !isRunning(pid));
  expect(await commands()).not.toContain('exec');
});

it('keeps order markers in the draft and final answer, without admitting invented evidence', async () => {
  const intro = '**3. 어깨 확인**\n**⑨ 암홀 점검**\n| 방법 | 조정 |\n|---|---|\n| ⑤ 소매 확인 | 9999mm |\n\n가봉에서 확인하세요.';
  const checkedIntro = intro.replace('9999mm', '수치 미확인');
  const evidence = [{ attachmentId: 'imaginary', note: '품 9999mm' }];
  const { advisor, drafts, onDraft } = await setUp({ events: answering(JSON.stringify({ ...analysisReply, intro, evidence })) });
  expect(await advisor.analyze(context, undefined, onDraft)).toMatchObject({ ok: true, value: { intro: checkedIntro, evidence: [] } });
  expect(drafts.at(-1)).toBe(checkedIntro);
  expect(drafts.every((draft) => !draft.includes('9999mm'))).toBe(true);
});
